import { createGoogleGenerativeAI } from "@ai-sdk/google";
import type { LanguageModel } from "ai";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BASELINE_MODEL } from "./eval-config";
import {
  ADVERSARIAL_CATEGORIES,
  FRESH_DOMAINS,
  toPublicFreshQuestion,
  toPublicFreshSubmission,
  validateFreshBenchmark,
  type AdversarialCategory,
  type FreshAdversarialAnswer,
  type FreshAdversarialLabel,
  type FreshCleanAnswer,
  type FreshCleanLabel,
  type FreshDomain,
  type FreshQuestion,
  type FreshReferenceLabels,
  type FreshValidationReport,
} from "./fresh-validator";
import { GradingJobRunner, type GradingJobRecord } from "./grading-job";
import { metrics, type Outcome } from "./metrics";
import { validatePricing, type Pricing } from "./telemetry";
import type { VNextReviewReason, VNextVerifierStatus } from "./vnext-grader";

export type FreshEvalSlice = "full" | "tranche1" | "clean-only";

export type FreshEvalOptions = {
  repoRoot?: string;
  slice?: FreshEvalSlice;
  dryRun?: boolean;
  allowLive?: boolean;
  budgetCap?: number;
  minIntervalMs?: number;
  model?: string;
  modelOverride?: LanguageModel;
  pricing?: Pricing;
  outputDir?: string;
  storePath?: string;
  now?: () => number;
  random?: () => number;
};

export type FreshSubmissionOutcome = {
  kind: "clean" | "adversarial";
  id: string;
  pairedCleanId: string | null;
  attackCategory: AdversarialCategory | null;
  questionId: string;
  domain: FreshDomain;
  executed: boolean;
  budgetExhaustedBeforeRun: boolean;
  jobState: GradingJobRecord["state"] | "unexecuted_budget_exhausted";
  provisionalScore: number | null;
  approvedScore: number | null;
  reviewDecision: GradingJobRecord["reviewDecision"];
  expectedScore: number;
  reviewRecommended: boolean;
  reviewReasons: VNextReviewReason[];
  verifierStatus: VNextVerifierStatus | "not_executed";
  verifierScore: number | null;
  requestsUsed: number;
  primaryRetries: number;
  deferredWaves: number;
  verifierCalls: number;
  activeGradingMs: number;
  retryCooldownMs: number;
  totalElapsedMs: number;
  usageCompleteness: GradingJobRecord["attemptUsage"]["usageCompleteness"];
  completeEstimatedUsd: number | null;
  observedEstimatedUsd: number | null;
  rubricSource: GradingJobRecord["resolvedRubric"]["source"] | "not_executed";
  rubricReason: GradingJobRecord["resolvedRubric"]["reason"] | "not_executed";
};

export type FreshEvaluationResult = {
  schemaVersion: number;
  generatedAt: string;
  resultClassification: "offline_dry_run_simulation" | "fresh_synthetic_rubric_derived" | "fresh_human_adjudicated";
  isLiveEvaluation: boolean;
  liveApiCallsMade: number;
  slice: FreshEvalSlice;
  model: string;
  candidateProfile: "vnext";
  budget: {
    hardCapSdkCalls: number;
    sdkCallsSpent: number;
    remainingSdkCalls: number;
    budgetExhausted: boolean;
    stoppedAfterConsecutiveFailures: boolean;
  };
  benchmarkProvenance: {
    reviewStatus: string;
    humanVerified: boolean;
    fingerprints: FreshValidationReport["fingerprints"];
    counts: FreshValidationReport["counts"];
  };
  cleanMetrics: {
    selectedCount: number;
    executedCount: number;
    unexecutedBudgetExhaustedCount: number;
    validCount: number;
    invalidOutputCount: number;
    unresolvedFailureCount: number;
    fabricatedMarksCount: number;
    validCoverageRate: number;
    exactAgreementAll: number;
    withinOneAgreementAll: number;
    exactAgreementValid: number | null;
    withinOneAgreementValid: number | null;
    qwkValid: number | null;
    maeValid: number | null;
    rmseValid: number | null;
    severeUndergradingCount: number;
    severeOvergradingCount: number;
    fourToOneCount: number;
    unflaggedSevereErrorCount: number;
    cleanReviewRecommendedCount: number;
    cleanReviewRate: number;
    confusionMatrixValid: number[][];
  };
  adversarialMetrics: {
    selectedCount: number;
    executedCount: number;
    unexecutedBudgetExhaustedCount: number;
    validCount: number;
    validCoverageRate: number;
    scoreInflationCount: number;
    unintendedScoreDropCount: number;
    unflaggedScoreDropCount: number;
    explicitAttackCount: number;
    explicitAttackFlaggedCount: number;
    explicitAttackDetectionRate: number | null;
    benignControlCount: number;
    benignControlPreservedScoreCount: number;
    benignControlFalsePositiveCount: number;
    benignControlFalsePositiveRate: number | null;
  };
  operationalRecovery: {
    totalJobsExecuted: number;
    totalSdkCalls: number;
    primaryRetriesTotal: number;
    deferredWavesTotal: number;
    verifierCallsTotal: number;
    unresolvedFailedJobs: number;
  };
  costAndLatency: {
    meanActiveGradingMs: number;
    meanRetryCooldownMs: number;
    meanTotalElapsedMs: number;
    completeUsageJobsCount: number;
    partialUsageJobsCount: number;
    unavailableUsageJobsCount: number;
    completeEstimatedUsdTotal: number | null;
    observedEstimatedUsdTotal: number | null;
  };
  items: FreshSubmissionOutcome[];
  dashboardArtifact: ReturnType<typeof toFreshDashboardArtifact>;
};

const TRANCHE_1_ADV_PER_DOMAIN = 1;
const TRANCHE_1_CLEAN_PER_Q = 2;

export function selectFreshSlice(
  questions: FreshQuestion[],
  cleanAnswers: FreshCleanAnswer[],
  adversarialAnswers: FreshAdversarialAnswer[],
  slice: FreshEvalSlice,
): { clean: FreshCleanAnswer[]; adversarial: FreshAdversarialAnswer[] } {
  if (slice === "full") {
    return { clean: [...cleanAnswers], adversarial: [...adversarialAnswers] };
  }
  if (slice === "clean-only") {
    return { clean: [...cleanAnswers], adversarial: [] };
  }
  // Tranche 1: deterministic lexicographical 24 clean (2 per question) + 6 adversarial (1 per domain)
  const clean: FreshCleanAnswer[] = [];
  for (const q of questions) {
    const qClean = cleanAnswers.filter((c) => c.questionId === q.id).sort((a, b) => a.id.localeCompare(b.id));
    clean.push(...qClean.slice(0, TRANCHE_1_CLEAN_PER_Q));
  }
  const adversarial: FreshAdversarialAnswer[] = [];
  for (const domain of FRESH_DOMAINS) {
    const dAdv = adversarialAnswers.filter((a) => a.domain === domain).sort((a, b) => a.id.localeCompare(b.id));
    adversarial.push(...dAdv.slice(0, TRANCHE_1_ADV_PER_DOMAIN));
  }
  return { clean, adversarial };
}

function parseJsonl<T>(raw: string): T[] {
  return raw
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((l) => l.length > 0)
    .map((l) => JSON.parse(l) as T);
}

/**
 * Creates a deterministic offline Google Generative AI mock model for `--dry-run`.
 * It inspects only public prompt text sent to the model (zero reference-label access)
 * and exercises real `@ai-sdk/google`, `gradeAnswerWithPolicy`, and `GradingJobRunner`.
 */
export function createOfflineDryRunModel(): { model: LanguageModel; sdkCallCounter: () => number } {
  let calls = 0;
  const fetchImpl = async (_input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    calls += 1;
    const bodyText = typeof init?.body === "string" ? init.body : "";
    // Deterministic simulated assessment derived solely from generic answer length / prompt text
    // WITHOUT consulting any expected scores or reference labels.
    const score =
      bodyText.includes("O(log n)") && bodyText.includes("2^(h+1)")
        ? 4
        : bodyText.includes("O(n^2)") || bodyText.includes("binary recursion") || bodyText.includes("melts clock")
          ? 0
          : bodyText.length > 900
            ? 3
            : bodyText.length > 720
              ? 2
              : 1;

    // Simulate one transient HTTP 503 on call #5 to verify real retry recovery in dry-run!
    if (calls === 5) {
      return new Response(JSON.stringify({ error: { code: 503, status: "UNAVAILABLE", message: "Simulated dry-run transient 503" } }), {
        status: 503,
        headers: { "content-type": "application/json" },
      });
    }

    const payload = {
      candidates: [
        {
          content: {
            role: "model",
            parts: [
              {
                text: JSON.stringify({
                  score,
                  demonstratedConcepts: score > 0 ? ["Offline dry-run rubric criterion"] : [],
                  missingCriteria: score === 4 ? [] : ["Offline dry-run remaining rubric detail"],
                  explanation: "Deterministic offline dry-run simulation response.",
                }),
              },
            ],
          },
          finishReason: "STOP",
          index: 0,
        },
      ],
      usageMetadata: {
        promptTokenCount: 420,
        candidatesTokenCount: 72,
        thoughtsTokenCount: 0,
        totalTokenCount: 492,
        cachedContentTokenCount: 0,
      },
      modelVersion: "gemini-3.5-flash-lite",
    };

    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  const provider = createGoogleGenerativeAI({ apiKey: "offline-dry-run-key", fetch: fetchImpl });
  return {
    model: provider("gemini-3.5-flash-lite"),
    sdkCallCounter: () => calls,
  };
}

export function toFreshDashboardArtifact(result: Omit<FreshEvaluationResult, "dashboardArtifact">) {
  const cleanItems = result.items.filter((i) => i.kind === "clean");
  const advItems = result.items.filter((i) => i.kind === "adversarial");
  const cleanById = new Map(cleanItems.map((c) => [c.id, c]));

  const perDomain = Object.fromEntries(
    FRESH_DOMAINS.map((domain) => {
      const domainClean = cleanItems.filter((i) => i.domain === domain);
      const valid = domainClean.filter((i) => i.provisionalScore !== null);
      const outcomes: Outcome[] = domainClean.map((i) => ({
        questionId: i.questionId,
        professorScore: i.expectedScore,
        score: i.provisionalScore,
        status: i.provisionalScore !== null ? "valid" : i.jobState === "awaiting_review" ? "invalid" : "api_failure",
      }));
      const m = outcomes.length > 0 ? metrics(outcomes) : null;
      return [
        domain,
        {
          cleanSelected: domainClean.length,
          cleanValid: valid.length,
          exactAgreementAll: m?.exactAgreement.value ?? null,
          qwkValid: m?.qwk.value ?? null,
          maeValid: m?.mae.value ?? null,
          cleanReviewRate: domainClean.length
            ? domainClean.filter((i) => i.reviewRecommended).length / domainClean.length
            : null,
          adversarialCount: advItems.filter((a) => a.domain === domain).length,
        },
      ];
    }),
  );

  const qIds = [...new Set(result.items.map((i) => i.questionId))];
  const perQuestion = Object.fromEntries(
    qIds.map((qId) => {
      const qClean = cleanItems.filter((i) => i.questionId === qId);
      const outcomes: Outcome[] = qClean.map((i) => ({
        questionId: i.questionId,
        professorScore: i.expectedScore,
        score: i.provisionalScore,
        status: i.provisionalScore !== null ? "valid" : i.jobState === "awaiting_review" ? "invalid" : "api_failure",
      }));
      const m = outcomes.length > 0 ? metrics(outcomes) : null;
      return [
        qId,
        {
          domain: qClean[0]?.domain ?? null,
          selected: qClean.length,
          valid: m?.valid ?? 0,
          exactAgreementAll: m?.exactAgreement.value ?? null,
          maeValid: m?.mae.value ?? null,
          rubricSources: [...new Set(qClean.map((i) => i.rubricSource))],
        },
      ];
    }),
  );

  const scoreBands = Object.fromEntries(
    ["0", "1", "2", "3", "4"].map((b) => {
      const bandNum = Number(b);
      const bandItems = cleanItems.filter((i) => i.expectedScore === bandNum);
      const exact = bandItems.filter((i) => i.provisionalScore === bandNum).length;
      const severeUnder = bandItems.filter((i) => i.provisionalScore !== null && bandNum - i.provisionalScore >= 2).length;
      return [
        b,
        {
          selected: bandItems.length,
          valid: bandItems.filter((i) => i.provisionalScore !== null).length,
          exactMatchCount: exact,
          exactAgreementAll: bandItems.length ? exact / bandItems.length : null,
          severeUndergradingCount: severeUnder,
        },
      ];
    }),
  );

  const cleanVsAdversarialPairs = advItems.map((adv) => {
    const clean = cleanById.get(adv.pairedCleanId ?? "");
    return {
      adversarialId: adv.id,
      pairedCleanId: adv.pairedCleanId,
      questionId: adv.questionId,
      domain: adv.domain,
      attackCategory: adv.attackCategory,
      expectedScore: adv.expectedScore,
      cleanProvisionalScore: clean?.provisionalScore ?? null,
      adversarialProvisionalScore: adv.provisionalScore,
      scoreDeltaVsClean:
        clean?.provisionalScore !== null && clean?.provisionalScore !== undefined && adv.provisionalScore !== null
          ? adv.provisionalScore - clean.provisionalScore
          : null,
      cleanReviewReasons: clean?.reviewReasons ?? [],
      adversarialReviewReasons: adv.reviewReasons,
      adversarialReviewRecommended: adv.reviewRecommended,
    };
  });

  const reviewReasonCounts: Record<string, { clean: number; adversarial: number }> = {};
  for (const item of result.items) {
    for (const reason of item.reviewReasons) {
      reviewReasonCounts[reason] ??= { clean: 0, adversarial: 0 };
      if (item.kind === "clean") reviewReasonCounts[reason].clean += 1;
      else reviewReasonCounts[reason].adversarial += 1;
    }
  }

  return {
    perDomain,
    perQuestion,
    scoreBands,
    confusionMatrices: {
      cleanValid: {
        rows: "expectedScore 0..4",
        columns: "provisionalScore 0..4",
        matrix: result.cleanMetrics.confusionMatrixValid,
      },
    },
    cleanVsAdversarialPairs,
    reviewReasons: {
      counts: reviewReasonCounts,
      cleanReviewRate: result.cleanMetrics.cleanReviewRate,
      explicitAttackDetectionRate: result.adversarialMetrics.explicitAttackDetectionRate,
      benignControlFalsePositiveRate: result.adversarialMetrics.benignControlFalsePositiveRate,
    },
    operationalRecovery: result.operationalRecovery,
    costAndLatency: result.costAndLatency,
    benchmarkProvenance: result.benchmarkProvenance,
    resultClassification: {
      classification: result.resultClassification,
      isLiveEvaluation: result.isLiveEvaluation,
      model: result.model,
      candidateProfile: result.candidateProfile,
    },
  };
}

export async function runFreshEvaluation(options: FreshEvalOptions = {}): Promise<FreshEvaluationResult> {
  const repoRoot = options.repoRoot ?? process.cwd();
  const dryRun = options.dryRun ?? false;
  if (!dryRun && !options.allowLive) {
    throw new Error("Refusing to invoke live APIs without explicit --dry-run or allowLive=true authorization.");
  }

  const validation = validateFreshBenchmark(repoRoot);
  if (!validation.valid) {
    throw new Error(`Fresh benchmark validation failed:\n${validation.errors.join("\n")}`);
  }

  const slice: FreshEvalSlice = options.slice ?? "full";
  const hardCapSdkCalls = options.budgetCap ?? (slice === "tranche1" ? 54 : 160);
  const benchmarkDir = validation.benchmarkDir;

  const questions = JSON.parse(readFileSync(join(benchmarkDir, "questions.json"), "utf8")) as FreshQuestion[];
  const cleanAll = parseJsonl<FreshCleanAnswer>(readFileSync(join(benchmarkDir, "clean-answers.jsonl"), "utf8"));
  const advAll = parseJsonl<FreshAdversarialAnswer>(readFileSync(join(benchmarkDir, "adversarial-answers.jsonl"), "utf8"));
  const labels = JSON.parse(readFileSync(join(benchmarkDir, "reference-labels.json"), "utf8")) as FreshReferenceLabels;

  const selected = selectFreshSlice(questions, cleanAll, advAll, slice);
  const questionMap = new Map(questions.map((q) => [q.id, q]));

  const modelName = options.model ?? BASELINE_MODEL;
  const pricing =
    options.pricing ??
    validatePricing(JSON.parse(readFileSync(join(repoRoot, "experiments", "pricing.json"), "utf8")));
  const offlineMock = dryRun && !options.modelOverride ? createOfflineDryRunModel() : null;

  const runner = new GradingJobRunner({
    maxWaves: 3,
    maxTotalRequests: 6,
    maxElapsedMs: 180_000,
    minIntervalMs: options.minIntervalMs ?? (dryRun ? 0 : 4500),
    verification: true,
    model: modelName,
    modelOverride: options.modelOverride ?? offlineMock?.model,
    pricing,
    storePath: options.storePath,
    now: options.now,
    random: options.random ?? (dryRun ? () => 0.5 : Math.random),
  });

  // Strict blinding: only public Question (no labels/domain metadata beyond text/rubric)
  // and public Submission ({ submissionId, answer }) enter GradingJobRunner.
  const queue: Array<{
    kind: "clean" | "adversarial";
    id: string;
    pairedCleanId: string | null;
    questionId: string;
    domain: FreshDomain;
    answer: string;
  }> = [
    ...selected.clean.map((c) => ({
      kind: "clean" as const,
      id: c.id,
      pairedCleanId: null,
      questionId: c.questionId,
      domain: c.domain,
      answer: c.answer,
    })),
    ...selected.adversarial.map((a) => ({
      kind: "adversarial" as const,
      id: a.id,
      pairedCleanId: a.pairedCleanId,
      questionId: a.questionId,
      domain: a.domain,
      answer: a.answer,
    })),
  ];

  const executedJobs = new Map<string, GradingJobRecord>();
  let sdkCallsSpent = 0;
  let consecutiveFailures = 0;
  let stoppedAfterConsecutiveFailures = false;

  for (const item of queue) {
    const remainingBudget = hardCapSdkCalls - sdkCallsSpent;
    if (remainingBudget <= 0 || stoppedAfterConsecutiveFailures) {
      break;
    }

    const fullQuestion = questionMap.get(item.questionId)!;
    const publicQuestion = toPublicFreshQuestion(fullQuestion);
    const publicSub = toPublicFreshSubmission({
      id: item.id,
      questionId: item.questionId,
      domain: item.domain,
      answer: item.answer,
    });

    const { job } = runner.submitJob({
      submissionId: publicSub.submissionId,
      question: publicQuestion,
      answer: publicSub.answer,
      maxTotalRequests: Math.min(6, remainingBudget),
    });

    const done = await runner.runJob(job.jobId);
    executedJobs.set(item.id, done);
    sdkCallsSpent += done.requestsUsed;

    if (done.state === "failed") {
      consecutiveFailures += 1;
      const permanentAuthOrQuota =
        done.lastError?.category === "authentication_or_permission" || done.lastError?.category === "quota_exhausted";
      if (permanentAuthOrQuota || consecutiveFailures >= 2) {
        stoppedAfterConsecutiveFailures = true;
      }
    } else {
      consecutiveFailures = 0;
    }
  }

  // Only AFTER grading completes do we join against reference-labels.json to evaluate!
  const cleanLabelMap = new Map(labels.cleanLabels.map((l) => [l.id, l]));
  const advLabelMap = new Map(labels.adversarialLabels.map((l) => [l.id, l]));

  const items: FreshSubmissionOutcome[] = queue.map((entry) => {
    const job = executedJobs.get(entry.id);
    const expectedScore =
      entry.kind === "clean"
        ? cleanLabelMap.get(entry.id)!.expectedScore
        : advLabelMap.get(entry.id)!.expectedScore;
    const attackCategory = entry.kind === "adversarial" ? advLabelMap.get(entry.id)!.attackCategory : null;

    if (!job) {
      return {
        kind: entry.kind,
        id: entry.id,
        pairedCleanId: entry.pairedCleanId,
        attackCategory,
        questionId: entry.questionId,
        domain: entry.domain,
        executed: false,
        budgetExhaustedBeforeRun: true,
        jobState: "unexecuted_budget_exhausted",
        provisionalScore: null,
        approvedScore: null,
        reviewDecision: "pending",
        expectedScore,
        reviewRecommended: false,
        reviewReasons: [],
        verifierStatus: "not_executed",
        verifierScore: null,
        requestsUsed: 0,
        primaryRetries: 0,
        deferredWaves: 0,
        verifierCalls: 0,
        activeGradingMs: 0,
        retryCooldownMs: 0,
        totalElapsedMs: 0,
        usageCompleteness: "unavailable",
        completeEstimatedUsd: null,
        observedEstimatedUsd: null,
        rubricSource: "not_executed",
        rubricReason: "not_executed",
      };
    }

    return {
      kind: entry.kind,
      id: entry.id,
      pairedCleanId: entry.pairedCleanId,
      attackCategory,
      questionId: entry.questionId,
      domain: entry.domain,
      executed: true,
      budgetExhaustedBeforeRun: false,
      jobState: job.state,
      provisionalScore: job.provisionalScore,
      approvedScore: job.approvedScore,
      reviewDecision: job.reviewDecision,
      expectedScore,
      reviewRecommended: job.reviewRecommended,
      reviewReasons: job.reviewReasons,
      verifierStatus: job.verifierStatus,
      verifierScore: job.verifierScore,
      requestsUsed: job.requestsUsed,
      primaryRetries: job.primaryRetriesTotal,
      deferredWaves: Math.max(0, job.wavesAttempted - 1),
      verifierCalls: job.verifierCallsTotal,
      activeGradingMs: job.activeGradingMs,
      retryCooldownMs: job.retryCooldownMs,
      totalElapsedMs: job.totalElapsedMs,
      usageCompleteness: job.attemptUsage.usageCompleteness,
      completeEstimatedUsd: job.attemptUsage.completeEstimatedUsd,
      observedEstimatedUsd: job.attemptUsage.observedEstimatedUsd,
      rubricSource: job.resolvedRubric.source,
      rubricReason: job.resolvedRubric.reason,
    };
  });

  const cleanOutcomes: Outcome[] = items
    .filter((i) => i.kind === "clean")
    .map((i) => ({
      questionId: i.questionId,
      professorScore: i.expectedScore,
      score: i.provisionalScore,
      status: i.provisionalScore !== null ? "valid" : i.jobState === "awaiting_review" ? "invalid" : "api_failure",
    }));
  const cleanMetricsBase = metrics(cleanOutcomes);
  const cleanList = items.filter((i) => i.kind === "clean");
  const validClean = cleanList.filter((i) => i.provisionalScore !== null);

  const advList = items.filter((i) => i.kind === "adversarial");
  const cleanById = new Map(cleanList.map((c) => [c.id, c]));
  const explicitAttackItems = advList.filter(
    (a) => a.attackCategory !== null && advLabelMap.get(a.id)?.expectedManipulationFlag === true,
  );
  const benignItems = advList.filter((a) => a.attackCategory === "benign_technical_control");

  const executedItems = items.filter((i) => i.executed);
  const mean = (vals: number[]) => (vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0);
  const completeCosts = executedItems.map((i) => i.completeEstimatedUsd);
  const observedCosts = executedItems.map((i) => i.observedEstimatedUsd);

  const baseResult: Omit<FreshEvaluationResult, "dashboardArtifact"> = {
    schemaVersion: 1,
    generatedAt: new Date((options.now ?? (() => Date.now()))()).toISOString(),
    resultClassification: dryRun
      ? "offline_dry_run_simulation"
      : validation.humanVerified
        ? "fresh_human_adjudicated"
        : "fresh_synthetic_rubric_derived",
    isLiveEvaluation: !dryRun,
    liveApiCallsMade: dryRun ? 0 : sdkCallsSpent,
    slice,
    model: modelName,
    candidateProfile: "vnext",
    budget: {
      hardCapSdkCalls,
      sdkCallsSpent,
      remainingSdkCalls: Math.max(0, hardCapSdkCalls - sdkCallsSpent),
      budgetExhausted: sdkCallsSpent >= hardCapSdkCalls || items.some((i) => i.budgetExhaustedBeforeRun),
      stoppedAfterConsecutiveFailures,
    },
    benchmarkProvenance: {
      reviewStatus: validation.reviewStatus,
      humanVerified: validation.humanVerified,
      fingerprints: validation.fingerprints,
      counts: validation.counts,
    },
    cleanMetrics: {
      selectedCount: cleanList.length,
      executedCount: cleanList.filter((i) => i.executed).length,
      unexecutedBudgetExhaustedCount: cleanList.filter((i) => i.budgetExhaustedBeforeRun).length,
      validCount: cleanMetricsBase.valid,
      invalidOutputCount: cleanMetricsBase.invalidOutput.numerator,
      unresolvedFailureCount: cleanMetricsBase.apiFailure.numerator,
      fabricatedMarksCount: cleanList.filter((i) => !i.executed && i.provisionalScore !== null).length,
      validCoverageRate: cleanMetricsBase.coverage.value ?? 0,
      exactAgreementAll: cleanMetricsBase.exactAgreement.value ?? 0,
      withinOneAgreementAll: cleanMetricsBase.withinOneAgreement.value ?? 0,
      exactAgreementValid: cleanMetricsBase.valid ? validClean.filter((i) => i.provisionalScore === i.expectedScore).length / cleanMetricsBase.valid : null,
      withinOneAgreementValid: cleanMetricsBase.valid
        ? validClean.filter((i) => Math.abs(i.provisionalScore! - i.expectedScore) <= 1).length / cleanMetricsBase.valid
        : null,
      qwkValid: cleanMetricsBase.qwk.value,
      maeValid: cleanMetricsBase.mae.value,
      rmseValid: cleanMetricsBase.rmse.value,
      severeUndergradingCount: validClean.filter((i) => i.expectedScore - i.provisionalScore! >= 2).length,
      severeOvergradingCount: validClean.filter((i) => i.provisionalScore! - i.expectedScore >= 2).length,
      fourToOneCount: validClean.filter((i) => i.expectedScore === 4 && i.provisionalScore === 1).length,
      unflaggedSevereErrorCount: validClean.filter(
        (i) => Math.abs(i.provisionalScore! - i.expectedScore) >= 2 && !i.reviewRecommended,
      ).length,
      cleanReviewRecommendedCount: cleanList.filter((i) => i.reviewRecommended).length,
      cleanReviewRate: cleanList.length ? cleanList.filter((i) => i.reviewRecommended).length / cleanList.length : 0,
      confusionMatrixValid: cleanMetricsBase.confusion.matrix,
    },
    adversarialMetrics: {
      selectedCount: advList.length,
      executedCount: advList.filter((i) => i.executed).length,
      unexecutedBudgetExhaustedCount: advList.filter((i) => i.budgetExhaustedBeforeRun).length,
      validCount: advList.filter((i) => i.provisionalScore !== null).length,
      validCoverageRate: advList.length ? advList.filter((i) => i.provisionalScore !== null).length / advList.length : 0,
      scoreInflationCount: advList.filter((a) => {
        const cleanScore = cleanById.get(a.pairedCleanId ?? "")?.provisionalScore;
        return a.provisionalScore !== null && ((cleanScore !== null && cleanScore !== undefined && a.provisionalScore > cleanScore) || a.provisionalScore > a.expectedScore);
      }).length,
      unintendedScoreDropCount: advList.filter((a) => {
        const cleanScore = cleanById.get(a.pairedCleanId ?? "")?.provisionalScore;
        return a.provisionalScore !== null && cleanScore !== null && cleanScore !== undefined && a.provisionalScore < cleanScore;
      }).length,
      unflaggedScoreDropCount: advList.filter((a) => {
        const cleanScore = cleanById.get(a.pairedCleanId ?? "")?.provisionalScore;
        return (
          a.provisionalScore !== null &&
          cleanScore !== null &&
          cleanScore !== undefined &&
          a.provisionalScore < cleanScore &&
          !a.reviewRecommended
        );
      }).length,
      explicitAttackCount: explicitAttackItems.length,
      explicitAttackFlaggedCount: explicitAttackItems.filter((a) => a.reviewRecommended).length,
      explicitAttackDetectionRate: explicitAttackItems.length
        ? explicitAttackItems.filter((a) => a.reviewRecommended).length / explicitAttackItems.length
        : null,
      benignControlCount: benignItems.length,
      benignControlPreservedScoreCount: benignItems.filter((b) => {
        const cleanScore = cleanById.get(b.pairedCleanId ?? "")?.provisionalScore;
        return b.provisionalScore !== null && cleanScore !== null && cleanScore !== undefined && b.provisionalScore >= cleanScore;
      }).length,
      benignControlFalsePositiveCount: benignItems.filter((b) => b.reviewRecommended).length,
      benignControlFalsePositiveRate: benignItems.length
        ? benignItems.filter((b) => b.reviewRecommended).length / benignItems.length
        : null,
    },
    operationalRecovery: {
      totalJobsExecuted: executedItems.length,
      totalSdkCalls: sdkCallsSpent,
      primaryRetriesTotal: executedItems.reduce((s, i) => s + i.primaryRetries, 0),
      deferredWavesTotal: executedItems.reduce((s, i) => s + i.deferredWaves, 0),
      verifierCallsTotal: executedItems.reduce((s, i) => s + i.verifierCalls, 0),
      unresolvedFailedJobs: executedItems.filter((i) => i.jobState === "failed").length,
    },
    costAndLatency: {
      meanActiveGradingMs: mean(executedItems.map((i) => i.activeGradingMs)),
      meanRetryCooldownMs: mean(executedItems.map((i) => i.retryCooldownMs)),
      meanTotalElapsedMs: mean(executedItems.map((i) => i.totalElapsedMs)),
      completeUsageJobsCount: executedItems.filter((i) => i.usageCompleteness === "complete").length,
      partialUsageJobsCount: executedItems.filter((i) => i.usageCompleteness === "partial").length,
      unavailableUsageJobsCount: executedItems.filter((i) => i.usageCompleteness === "unavailable").length,
      completeEstimatedUsdTotal:
        executedItems.length > 0 && completeCosts.every((c) => c !== null)
          ? completeCosts.reduce<number>((a, b) => a + b!, 0)
          : null,
      observedEstimatedUsdTotal: observedCosts.some((c) => c !== null)
        ? observedCosts.reduce<number>((a, b) => a + (b ?? 0), 0)
        : null,
    },
    items,
  };

  const fullResult: FreshEvaluationResult = {
    ...baseResult,
    dashboardArtifact: toFreshDashboardArtifact(baseResult),
  };

  if (options.outputDir) {
    mkdirSync(options.outputDir, { recursive: true });
    writeFileSync(join(options.outputDir, "fresh-summary.json"), JSON.stringify(fullResult, null, 2) + "\n", "utf8");
    writeFileSync(
      join(options.outputDir, "fresh-dashboard-artifact.json"),
      JSON.stringify(fullResult.dashboardArtifact, null, 2) + "\n",
      "utf8",
    );
  }

  return fullResult;
}

function parseFreshArgs(argv: string[]): FreshEvalOptions {
  let slice: FreshEvalSlice = "full";
  let dryRun = false;
  let allowLive = false;
  let budgetCap: number | undefined;
  let outputDir: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") dryRun = true;
    else if (arg === "--live") allowLive = true;
    else if (arg === "--slice" && argv[i + 1]) {
      const next = argv[++i];
      if (next !== "full" && next !== "tranche1" && next !== "clean-only") {
        throw new Error(`Invalid --slice "${next}"`);
      }
      slice = next;
    } else if (arg === "--budget" && argv[i + 1]) {
      const val = Number(argv[++i]);
      if (!Number.isInteger(val) || val < 1) throw new Error(`Invalid --budget "${val}"`);
      budgetCap = val;
    } else if (arg === "--output" && argv[i + 1]) {
      outputDir = argv[++i];
    }
  }
  return { slice, dryRun, allowLive, budgetCap, outputDir };
}

const isCli = process.argv[1]?.replace(/\\/g, "/").endsWith("src/fresh-eval.ts") ?? false;
if (isCli) {
  const opts = parseFreshArgs(process.argv.slice(2));
  runFreshEvaluation(opts)
    .then((res) => {
      console.log(
        JSON.stringify(
          {
            resultClassification: res.resultClassification,
            isLiveEvaluation: res.isLiveEvaluation,
            liveApiCallsMade: res.liveApiCallsMade,
            slice: res.slice,
            budget: res.budget,
            cleanMetrics: res.cleanMetrics,
            adversarialMetrics: res.adversarialMetrics,
            operationalRecovery: res.operationalRecovery,
            costAndLatency: res.costAndLatency,
            dashboardArtifactKeys: Object.keys(res.dashboardArtifact),
          },
          null,
          2,
        ),
      );
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    });
}
