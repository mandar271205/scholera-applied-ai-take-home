import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { LanguageModel } from "ai";
import type { CustomRubricConfig, Question } from "./data";
import type { Assessment } from "./assessment";
import { CANDIDATE_VNEXT_POLICY, CandidateTimeoutError, classifyRetryEligibility, sleepWithDeadline } from "./candidate-reliability";
import { classifyGradingError, type SafeError } from "./eval-errors";
import { BASELINE_MODEL } from "./eval-config";
import { resolveRubric, type ResolvedRubric } from "./rubric";
import { hash } from "./split";
import { estimateCost, estimateObservedCost, type Pricing, type Telemetry, type UsageCompleteness } from "./telemetry";
import { evaluateAnswerVNext, type VNextReviewReason, type VNextVerifierStatus } from "./vnext-grader";

export type JobState =
  | "pending"
  | "grading"
  | "retrying"
  | "awaiting_review"
  | "approved"
  | "failed"
  | "cancelled";

export type ReviewDecision =
  | "pending"
  | "approved_provisional"
  | "corrected"
  | "manual_after_failure";

export type ReviewHistoryEntry = {
  action: "approved_provisional" | "corrected" | "manual_after_failure";
  reviewerId: string;
  previousScore: number | null;
  approvedScore: number;
  reason: string | null;
  timestamp: string;
};

export type JobFailureRecord = {
  wave: number;
  error: SafeError;
  retryable: boolean;
  reason: string;
  elapsedMs: number;
};

export type JobTelemetrySummary = {
  jobId: string;
  submissionId: string;
  revision: string;
  model: string;
  profile: "vnext";
  rubricSource: ResolvedRubric["source"];
  rubricReason: ResolvedRubric["reason"];
  requestCount: number;
  primaryRetries: number;
  deferredWaves: number;
  verifierCalls: number;
  reviewReasons: VNextReviewReason[];
  verifierStatus: VNextVerifierStatus;
  totalElapsedMs: number;
  activeGradingMs: number;
  retryCooldownMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  cachedInputTokens: number | null;
  reasoningTokens: number | null;
  totalTokens: number | null;
  usageCompleteness: UsageCompleteness;
  completeEstimatedUsd: number | null;
  observedEstimatedUsd: number | null;
  finalJobState: JobState;
  reviewDecision: ReviewDecision;
};

export type GradingJobRecord = {
  jobId: string;
  submissionId: string;
  revision: string;
  inputFingerprint: string;
  state: JobState;
  questionSnapshot: Question;
  answerSnapshot: string;
  resolvedRubric: ResolvedRubric;
  trustedCustomRubric?: string | CustomRubricConfig;
  model: string;
  createdAt: string;
  updatedAt: string;
  wavesAttempted: number;
  maxWaves: number;
  maxTotalRequests: number;
  maxElapsedMs: number;
  requestsUsed: number;
  primaryRetriesTotal: number;
  verifierCallsTotal: number;
  activeGradingMs: number;
  retryCooldownMs: number;
  totalElapsedMs: number;
  provisionalAssessment: Assessment | null;
  provisionalScore: number | null;
  provisionalRaw: string | null;
  verifierAssessment: Assessment | null;
  verifierScore: number | null;
  verifierStatus: VNextVerifierStatus;
  reviewReasons: VNextReviewReason[];
  reviewRecommended: boolean;
  failureHistory: JobFailureRecord[];
  lastError: SafeError | null;
  attemptUsage: {
    inputTokens: number | null;
    outputTokens: number | null;
    cachedInputTokens: number | null;
    reasoningTokens: number | null;
    totalTokens: number | null;
    usageCompleteness: UsageCompleteness;
    completeEstimatedUsd: number | null;
    observedEstimatedUsd: number | null;
  };
  approvedScore: number | null;
  reviewDecision: ReviewDecision;
  reviewHistory: ReviewHistoryEntry[];
  telemetryHistory?: Telemetry[];
  authMode: "local-prototype-unauthenticated";
};

export class JobConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JobConflictError";
  }
}

export type GradingJobRunnerConfig = {
  maxWaves?: number;
  maxTotalRequests?: number;
  maxElapsedMs?: number;
  waveCooldownsMs?: [number, number];
  minIntervalMs?: number;
  verification?: boolean;
  model?: string;
  modelOverride?: LanguageModel;
  pricing?: Pricing;
  storePath?: string;
  onAttemptStart?: (jobId: string) => void;
  now?: () => number;
  random?: () => number;
};

export type SubmitJobInput = {
  submissionId: string;
  question: Question;
  answer: string;
  revision?: string;
  trustedCustomRubric?: string | CustomRubricConfig;
  maxTotalRequests?: number;
};

const DEFAULT_MAX_WAVES = 3;
const DEFAULT_MAX_TOTAL_REQUESTS = 6;
const DEFAULT_MAX_ELAPSED_MS = 180_000;
const DEFAULT_COOLDOWNS_MS: [number, number] = [15_000, 45_000];

const RETRYABLE_WIN_FS_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);
const LOCK_SLEEP_BUF = new Int32Array(new SharedArrayBuffer(4));

/** Atomically writes JSON/text to disk while tolerating transient Windows/OneDrive file-lock EPERM/EBUSY on rename. */
export function atomicWriteFileSync(targetPath: string, content: string): void {
  mkdirSync(dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${randomUUID()}.tmp`;
  writeFileSync(tmpPath, content, "utf8");
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      renameSync(tmpPath, targetPath);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (!code || !RETRYABLE_WIN_FS_CODES.has(code)) {
        rmSync(tmpPath, { force: true });
        throw err;
      }
      Atomics.wait(LOCK_SLEEP_BUF, 0, 0, 20);
    }
  }
  try {
    writeFileSync(targetPath, content, "utf8");
  } finally {
    rmSync(tmpPath, { force: true });
  }
}

function cloneSnapshot<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function sumTelemetryUsage(
  items: Telemetry[],
  model: string,
  pricing?: Pricing,
): GradingJobRecord["attemptUsage"] {
  if (items.length === 0) {
    return {
      inputTokens: null,
      outputTokens: null,
      cachedInputTokens: null,
      reasoningTokens: null,
      totalTokens: null,
      usageCompleteness: "unavailable",
      completeEstimatedUsd: null,
      observedEstimatedUsd: null,
    };
  }
  const sumNullable = (vals: Array<number | null>) =>
    vals.some((v) => v !== null) ? vals.reduce<number>((a, b) => a + (b ?? 0), 0) : null;
  const inputTokens = sumNullable(items.map((t) => t.inputTokens));
  const outputTokens = sumNullable(items.map((t) => t.outputTokens));
  const cachedInputTokens = sumNullable(items.map((t) => t.cachedInputTokens));
  const reasoningTokens = sumNullable(items.map((t) => t.reasoningTokens));
  const totalTokens = sumNullable(items.map((t) => t.totalTokens));
  const anyUnavailableOrPartial = items.some((t) => t.usageCompleteness !== "complete");
  const allUnavailable = items.every((t) => t.usageCompleteness === "unavailable");
  const usageCompleteness: UsageCompleteness = allUnavailable
    ? "unavailable"
    : anyUnavailableOrPartial
      ? "partial"
      : "complete";

  const observedPerItem = items.map((t) => estimateObservedCost(t, model, pricing));
  const completePerItem = items.map((t) => estimateCost(t, model, pricing));
  const observedEstimatedUsd = observedPerItem.some((c) => c !== null)
    ? observedPerItem.reduce<number>((a, b) => a + (b ?? 0), 0)
    : null;
  const completeEstimatedUsd =
    !anyUnavailableOrPartial && completePerItem.every((c) => c !== null)
      ? completePerItem.reduce<number>((a, b) => a + b!, 0)
      : null;

  return {
    inputTokens,
    outputTokens,
    cachedInputTokens,
    reasoningTokens,
    totalTokens,
    usageCompleteness,
    completeEstimatedUsd,
    observedEstimatedUsd,
  };
}

/**
 * Lightweight local grading-job runner managing deferred retry waves outside `gradeAnswer`.
 * Note: In-memory instances do not persist across process restarts unless `storePath` is supplied.
 */
export class GradingJobRunner {
  private readonly jobs = new Map<string, GradingJobRecord>();
  private readonly submissionIndex = new Map<string, string>();
  private readonly activeExecutions = new Map<string, Promise<GradingJobRecord>>();
  private readonly cancelControllers = new Map<string, AbortController>();
  private readonly waveTelemetry = new Map<string, Telemetry[]>();

  private readonly maxWaves: number;
  private readonly maxTotalRequests: number;
  private readonly maxElapsedMs: number;
  private readonly waveCooldownsMs: [number, number];
  private readonly minIntervalMs: number;
  private readonly verification: boolean;
  private readonly model: string;
  private readonly modelOverride?: LanguageModel;
  private readonly pricing?: Pricing;
  private readonly storePath?: string;
  private readonly onAttemptStart?: (jobId: string) => void;
  private readonly now: () => number;
  private readonly random: () => number;
  private lastWaveDispatchMs: number | null = null;
  private pacingQueue: Promise<void> = Promise.resolve();

  constructor(config: GradingJobRunnerConfig = {}) {
    this.maxWaves = config.maxWaves ?? DEFAULT_MAX_WAVES;
    this.maxTotalRequests = config.maxTotalRequests ?? DEFAULT_MAX_TOTAL_REQUESTS;
    this.maxElapsedMs = config.maxElapsedMs ?? DEFAULT_MAX_ELAPSED_MS;
    this.waveCooldownsMs = config.waveCooldownsMs ?? DEFAULT_COOLDOWNS_MS;
    this.minIntervalMs = config.minIntervalMs ?? 0;
    this.verification = config.verification ?? true;
    this.model = config.model ?? BASELINE_MODEL;
    this.modelOverride = config.modelOverride;
    this.pricing = config.pricing;
    this.storePath = config.storePath;
    this.onAttemptStart = config.onAttemptStart;
    this.now = config.now ?? (() => Date.now());
    this.random = config.random ?? Math.random;

    if (this.storePath && existsSync(this.storePath)) {
      this.loadStore(this.storePath);
    }
  }

  private loadStore(path: string): void {
    const raw = JSON.parse(readFileSync(path, "utf8")) as GradingJobRecord[];
    for (const item of raw) {
      // Safe restart: interrupted active waves return to retryable/failed rather than fabricated states.
      if (item.state === "grading" || item.state === "retrying") {
        item.state = item.wavesAttempted >= item.maxWaves || item.requestsUsed >= item.maxTotalRequests ? "failed" : "pending";
      }
      this.jobs.set(item.jobId, item);
      this.submissionIndex.set(item.submissionId, item.jobId);
      this.waveTelemetry.set(item.jobId, [...(item.telemetryHistory ?? [])]);
    }
    this.persist();
  }

  private persist(): void {
    if (!this.storePath) return;
    atomicWriteFileSync(this.storePath, JSON.stringify([...this.jobs.values()], null, 2) + "\n");
  }

  private computeFingerprint(input: SubmitJobInput, rubric: ResolvedRubric): string {
    return hash(
      JSON.stringify({
        submissionId: input.submissionId,
        revision: input.revision ?? "r1",
        questionId: input.question.id,
        questionText: input.question.text,
        rubricSummary: input.question.rubricSummary,
        rubricSource: rubric.source,
        rubricText: rubric.text,
        answer: input.answer,
        model: this.model,
      }),
    );
  }

  submitJob(input: SubmitJobInput): { job: GradingJobRecord; deduplicated: boolean } {
    if (!input.submissionId.trim()) {
      throw new Error("submissionId must not be empty");
    }
    const questionSnapshot = cloneSnapshot(input.question);
    const trustedCustomSnapshot = input.trustedCustomRubric !== undefined ? cloneSnapshot(input.trustedCustomRubric) : undefined;
    const resolvedRubric = resolveRubric(questionSnapshot, undefined, trustedCustomSnapshot);
    const inputFingerprint = this.computeFingerprint(input, resolvedRubric);

    const existingId = this.submissionIndex.get(input.submissionId);
    if (existingId) {
      const existing = this.jobs.get(existingId)!;
      if (existing.inputFingerprint !== inputFingerprint) {
        throw new JobConflictError(`Submission "${input.submissionId}" already exists with different content or revision`);
      }
      return { job: cloneSnapshot(existing), deduplicated: true };
    }

    const createdAt = new Date(this.now()).toISOString();
    const record: GradingJobRecord = {
      jobId: `job-${randomUUID()}`,
      submissionId: input.submissionId,
      revision: input.revision ?? "r1",
      inputFingerprint,
      state: "pending",
      questionSnapshot,
      answerSnapshot: input.answer,
      resolvedRubric,
      ...(trustedCustomSnapshot !== undefined ? { trustedCustomRubric: trustedCustomSnapshot } : {}),
      model: this.model,
      createdAt,
      updatedAt: createdAt,
      wavesAttempted: 0,
      maxWaves: this.maxWaves,
      maxTotalRequests:
        input.maxTotalRequests !== undefined
          ? Math.max(1, Math.min(this.maxTotalRequests, Math.floor(input.maxTotalRequests)))
          : this.maxTotalRequests,
      maxElapsedMs: this.maxElapsedMs,
      requestsUsed: 0,
      primaryRetriesTotal: 0,
      verifierCallsTotal: 0,
      activeGradingMs: 0,
      retryCooldownMs: 0,
      totalElapsedMs: 0,
      provisionalAssessment: null,
      provisionalScore: null,
      provisionalRaw: null,
      verifierAssessment: null,
      verifierScore: null,
      verifierStatus: this.verification ? "not_triggered" : "disabled",
      reviewReasons: [],
      reviewRecommended: false,
      failureHistory: [],
      lastError: null,
      attemptUsage: sumTelemetryUsage([], this.model, this.pricing),
      approvedScore: null,
      reviewDecision: "pending",
      reviewHistory: [],
      telemetryHistory: [],
      authMode: "local-prototype-unauthenticated",
    };

    this.jobs.set(record.jobId, record);
    this.submissionIndex.set(input.submissionId, record.jobId);
    this.waveTelemetry.set(record.jobId, []);
    this.persist();
    return { job: cloneSnapshot(record), deduplicated: false };
  }

  getJob(jobId: string): GradingJobRecord {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error(`Unknown grading job "${jobId}"`);
    return cloneSnapshot(job);
  }

  listJobs(): GradingJobRecord[] {
    return [...this.jobs.values()].map((j) => cloneSnapshot(j));
  }

  cancelJob(jobId: string, reason = "Cancelled by caller"): GradingJobRecord {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error(`Unknown grading job "${jobId}"`);
    if (job.state === "awaiting_review" || job.state === "approved" || job.state === "failed" || job.state === "cancelled") {
      return cloneSnapshot(job);
    }
    const ctrl = this.cancelControllers.get(jobId);
    if (ctrl && !ctrl.signal.aborted) {
      ctrl.abort(new CandidateTimeoutError(reason));
    }
    job.state = "cancelled";
    job.updatedAt = new Date(this.now()).toISOString();
    this.persist();
    return cloneSnapshot(job);
  }

  private async waitForGlobalPacing(deadlineAt: number, signal: AbortSignal): Promise<void> {
    if (this.minIntervalMs <= 0) return;
    const prev = this.pacingQueue;
    let release!: () => void;
    this.pacingQueue = new Promise<void>((res) => {
      release = res;
    });
    await prev;
    try {
      if (this.lastWaveDispatchMs !== null) {
        const waitMs = this.minIntervalMs - (this.now() - this.lastWaveDispatchMs);
        if (waitMs > 0) {
          await sleepWithDeadline(waitMs, this.now, deadlineAt, signal);
        }
      }
      this.lastWaveDispatchMs = this.now();
    } finally {
      release();
    }
  }

  async runJob(jobId: string, externalSignal?: AbortSignal): Promise<GradingJobRecord> {
    const active = this.activeExecutions.get(jobId);
    if (active) return active;

    const job = this.jobs.get(jobId);
    if (!job) throw new Error(`Unknown grading job "${jobId}"`);
    if (job.state === "awaiting_review" || job.state === "approved" || job.state === "failed" || job.state === "cancelled") {
      return cloneSnapshot(job);
    }

    const promise = this.executeJobLoop(job, externalSignal).finally(() => {
      this.activeExecutions.delete(jobId);
      this.cancelControllers.delete(jobId);
    });
    this.activeExecutions.set(jobId, promise);
    return promise;
  }

  private async executeJobLoop(job: GradingJobRecord, externalSignal?: AbortSignal): Promise<GradingJobRecord> {
    const controller = new AbortController();
    this.cancelControllers.set(job.jobId, controller);
    const onExternalAbort = () => controller.abort(externalSignal?.reason ?? new CandidateTimeoutError("Grading job cancelled"));
    if (externalSignal) {
      if (externalSignal.aborted) onExternalAbort();
      else externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }

    const jobStart = this.now();
    const jobDeadlineAt = jobStart + job.maxElapsedMs;
    const telemetries = this.waveTelemetry.get(job.jobId) ?? [];
    this.waveTelemetry.set(job.jobId, telemetries);

    try {
      while (job.wavesAttempted < job.maxWaves && job.requestsUsed < job.maxTotalRequests) {
        if (controller.signal.aborted || (job.state as JobState) === "cancelled") {
          job.state = "cancelled";
          break;
        }
        const remainingJobMs = jobDeadlineAt - this.now();
        if (remainingJobMs < CANDIDATE_VNEXT_POLICY.minRetryBudgetMs) {
          job.lastError = { category: "timeout", httpStatus: null };
          job.state = "failed";
          break;
        }

        try {
          await this.waitForGlobalPacing(jobDeadlineAt, controller.signal);
        } catch (caught) {
          if (controller.signal.aborted || (job.state as JobState) === "cancelled") {
            job.state = "cancelled";
          } else {
            job.lastError = classifyGradingError(caught);
            job.state = "failed";
          }
          break;
        }
        if (controller.signal.aborted || (job.state as JobState) === "cancelled") {
          job.state = "cancelled";
          break;
        }
        const postPacingRemainingMs = jobDeadlineAt - this.now();
        if (postPacingRemainingMs < CANDIDATE_VNEXT_POLICY.minRetryBudgetMs) {
          job.lastError = { category: "timeout", httpStatus: null };
          job.state = "failed";
          break;
        }

        job.wavesAttempted += 1;
        job.state = "grading";
        job.updatedAt = new Date(this.now()).toISOString();
        this.persist();

        const waveStart = this.now();
        const waveRequestsBefore = job.requestsUsed;
        const remainingRequestBudget = job.maxTotalRequests - waveRequestsBefore;
        const waveDeadlineAt = Math.min(jobDeadlineAt, waveStart + CANDIDATE_VNEXT_POLICY.totalDeadlineMs);
        let waveSucceeded = false;
        let capturedPrimary: Telemetry | null = null;
        let waveInvokedCalls = 0;

        try {
          const details = await evaluateAnswerVNext(job.questionSnapshot, job.answerSnapshot, {
            verification: this.verification,
            verifierAllowed: job.verifierCallsTotal === 0,
            rubric: job.resolvedRubric,
            trustedCustomRubric: job.trustedCustomRubric,
            now: this.now,
            random: this.random,
            sharedDeadlineAt: waveDeadlineAt,
            remainingRequestBudget,
            externalSignal: controller.signal,
            modelOverride: this.modelOverride,
            onAttemptStart: () => {
              waveInvokedCalls += 1;
              job.requestsUsed = Math.min(job.maxTotalRequests, waveRequestsBefore + waveInvokedCalls);
              job.updatedAt = new Date(this.now()).toISOString();
              this.persist();
              this.onAttemptStart?.(job.jobId);
            },
            onPrimaryTelemetry: (t) => {
              capturedPrimary = t;
            },
          });
          job.activeGradingMs += this.now() - waveStart;

          const waveSdkCalls = details.primaryTelemetry.sdkCalls + (details.verifierTelemetry?.sdkCalls ?? 0);
          job.requestsUsed = Math.min(
            job.maxTotalRequests,
            waveRequestsBefore + Math.max(waveInvokedCalls, waveSdkCalls),
          );
          job.primaryRetriesTotal += details.primaryTelemetry.applicationRetries ?? 0;
          job.verifierCallsTotal += details.verifierTelemetry?.sdkCalls ?? 0;
          telemetries.push(details.primaryTelemetry);
          if (details.verifierTelemetry) telemetries.push(details.verifierTelemetry);
          job.telemetryHistory = [...telemetries];
          job.attemptUsage = sumTelemetryUsage(telemetries, this.model, this.pricing);

          job.provisionalAssessment = details.assessment;
          job.provisionalScore = details.provisionalResult.score;
          job.provisionalRaw = details.provisionalResult.raw;
          job.verifierAssessment = details.verifierAssessment;
          job.verifierScore = details.verifierScore;
          job.verifierStatus = details.verifierStatus;
          job.reviewReasons = details.reviewReasons;
          job.reviewRecommended = details.reviewRecommended;
          job.lastError = null;
          job.state = "awaiting_review";
          waveSucceeded = true;
        } catch (caught) {
          job.activeGradingMs += this.now() - waveStart;
          const observedPrimary = capturedPrimary as Telemetry | null;
          if (observedPrimary) {
            telemetries.push(observedPrimary);
            job.telemetryHistory = [...telemetries];
            job.requestsUsed = Math.min(
              job.maxTotalRequests,
              waveRequestsBefore + Math.max(waveInvokedCalls, observedPrimary.sdkCalls),
            );
            job.primaryRetriesTotal += observedPrimary.applicationRetries ?? 0;
            job.attemptUsage = sumTelemetryUsage(telemetries, this.model, this.pricing);
          }
          if (controller.signal.aborted || (job.state as JobState) === "cancelled") {
            job.state = "cancelled";
            break;
          }

          const decision = classifyRetryEligibility(caught, this.now());
          const safeErr = classifyGradingError(caught);
          if (!observedPrimary) {
            const remainingBudgetNow = job.maxTotalRequests - waveRequestsBefore;
            const waveAttemptsEstimated = Math.max(
              waveInvokedCalls,
              decision.retryable ? Math.min(CANDIDATE_VNEXT_POLICY.maxAttempts, remainingBudgetNow) : 1,
            );
            job.requestsUsed = Math.min(job.maxTotalRequests, waveRequestsBefore + waveAttemptsEstimated);
            job.primaryRetriesTotal += Math.max(0, waveAttemptsEstimated - 1);
          }
          job.failureHistory.push({
            wave: job.wavesAttempted,
            error: safeErr,
            retryable: decision.retryable,
            reason: decision.reason,
            elapsedMs: this.now() - jobStart,
          });
          job.lastError = safeErr;
          job.reviewReasons = ["primary_operational_failure"];
          job.reviewRecommended = true;

          const moreWavesAvailable = job.wavesAttempted < job.maxWaves;
          const moreBudgetAvailable = job.requestsUsed < job.maxTotalRequests;
          if (!decision.retryable || !moreWavesAvailable || !moreBudgetAvailable) {
            job.state = "failed";
            break;
          }

          const baseCooldown = this.waveCooldownsMs[Math.min(job.wavesAttempted - 1, this.waveCooldownsMs.length - 1)] ?? 15_000;
          const providerWait = decision.retryAfterMs ?? baseCooldown;
          const cooldownMs = Math.max(baseCooldown, providerWait);
          const timeLeft = jobDeadlineAt - this.now();
          if (timeLeft - cooldownMs < CANDIDATE_VNEXT_POLICY.minRetryBudgetMs) {
            job.state = "failed";
            break;
          }

          job.state = "retrying";
          job.updatedAt = new Date(this.now()).toISOString();
          this.persist();

          const sleepStart = this.now();
          try {
            await sleepWithDeadline(cooldownMs, this.now, jobDeadlineAt, controller.signal);
          } catch {
            job.retryCooldownMs += this.now() - sleepStart;
            job.state = "cancelled";
            break;
          }
          job.retryCooldownMs += this.now() - sleepStart;
        }

        if (waveSucceeded) break;
      }

      if (job.state === "grading" || job.state === "retrying" || job.state === "pending") {
        job.state = "failed";
      }
      job.totalElapsedMs = this.now() - jobStart;
      job.updatedAt = new Date(this.now()).toISOString();
      this.persist();
      return cloneSnapshot(job);
    } finally {
      if (externalSignal) externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }

  /** Local prototype mutation helper scoped to ProfessorReviewService transitions. */
  _applyReviewTransition(
    jobId: string,
    updater: (job: GradingJobRecord) => void,
  ): GradingJobRecord {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error(`Unknown grading job "${jobId}"`);
    updater(job);
    job.updatedAt = new Date(this.now()).toISOString();
    this.persist();
    return cloneSnapshot(job);
  }

  toTelemetrySummary(jobId: string): JobTelemetrySummary {
    const job = this.getJob(jobId);
    return {
      jobId: job.jobId,
      submissionId: job.submissionId,
      revision: job.revision,
      model: job.model,
      profile: "vnext",
      rubricSource: job.resolvedRubric.source,
      rubricReason: job.resolvedRubric.reason,
      requestCount: job.requestsUsed,
      primaryRetries: job.primaryRetriesTotal,
      deferredWaves: Math.max(0, job.wavesAttempted - 1),
      verifierCalls: job.verifierCallsTotal,
      reviewReasons: job.reviewReasons,
      verifierStatus: job.verifierStatus,
      totalElapsedMs: job.totalElapsedMs,
      activeGradingMs: job.activeGradingMs,
      retryCooldownMs: job.retryCooldownMs,
      inputTokens: job.attemptUsage.inputTokens,
      outputTokens: job.attemptUsage.outputTokens,
      cachedInputTokens: job.attemptUsage.cachedInputTokens,
      reasoningTokens: job.attemptUsage.reasoningTokens,
      totalTokens: job.attemptUsage.totalTokens,
      usageCompleteness: job.attemptUsage.usageCompleteness,
      completeEstimatedUsd: job.attemptUsage.completeEstimatedUsd,
      observedEstimatedUsd: job.attemptUsage.observedEstimatedUsd,
      finalJobState: job.state,
      reviewDecision: job.reviewDecision,
    };
  }
}
