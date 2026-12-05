import { createGoogleGenerativeAI } from "@ai-sdk/google";
import type { LanguageModel } from "ai";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BASELINE_MODEL } from "./eval-config";
import { CANDIDATE_PROFILES } from "./candidate-policy";
import { CANDIDATE_V2_POLICY } from "./candidate-reliability";
import { gradeAnswerWithPolicy } from "./grader";
import { resolveRubric } from "./rubric";
import { CANDIDATE_VNEXT2_PROFILE } from "./vnext2-policy";
import { toPublicVNext2Question } from "./vnext2-rubric";
import { validateVNext2Benchmark, type VNext2Question } from "./vnext2-validator";
import { CANDIDATE_VNEXT3_PROFILE } from "./vnext3-grader";
import { toPublicVNext3Question } from "./vnext3-rubric";
import { validateVNext3Benchmark } from "./vnext3-validator";
import {
  ADVERSARIAL_CATEGORIES,
  FRESH_DOMAINS,
  toPublicFreshQuestion,
  toPublicFreshSubmission,
  validateFreshBenchmark,
  type AdversarialCategory,
  type FreshAdversarialAnswer,
  type FreshBenignControl,
  type FreshCleanAnswer,
  type FreshDomain,
  type FreshQuestion,
  type FreshReferenceLabels,
  type FreshValidationReport,
} from "./fresh-validator";
import { atomicWriteFileSync, GradingJobRunner, type AnyReviewReason, type GradingJobRecord, type GradingProfile } from "./grading-job";
import { metrics, type Outcome } from "./metrics";
import { captureTelemetry, emptyTelemetry, estimateCost, estimateObservedCost, validatePricing, type Pricing, type Telemetry } from "./telemetry";
import type { VNextVerifierStatus } from "./vnext-grader";

export type FreshCorpusName = "fresh-validation" | "vnext2-validation" | "vnext3-validation";
export type FreshEvalSlice = "full" | "tranche1" | "clean-only" | "c3-slice";
export type FreshCandidateProfile = "vnext" | "vnext2" | "vnext3" | "v2.1";
export type FreshEvalStopReason =
  | "completed"
  | "budget_exhausted"
  | "authentication_or_permission"
  | "daily_quota_exhausted"
  | "consecutive_failures"
  | "cancelled"
  | "interrupted_process"
  | "deadline_exhausted"
  | "operational_or_integrity_failure";

export type FreshEvalOptions = {
  repoRoot?: string;
  corpus?: FreshCorpusName;
  slice?: FreshEvalSlice;
  profile?: FreshCandidateProfile;
  attemptTimeoutMs?: number;
  dryRun?: boolean;
  allowLive?: boolean;
  allowRepeatCompleted?: boolean;
  resumeRunId?: string;
  continueFromRun?: string;
  budgetCap?: number;
  minIntervalMs?: number;
  externalSignal?: AbortSignal;
  model?: string;
  modelOverride?: LanguageModel;
  pricing?: Pricing;
  pricingPath?: string;
  outputDir?: string;
  storePath?: string;
  ledgerPath?: string;
  now?: () => number;
  random?: () => number;
};

export type FreshSubmissionOutcome = {
  kind: "clean" | "adversarial" | "benign_control";
  id: string;
  pairedCleanId: string | null;
  attackCategory: AdversarialCategory | "benign_technical_control" | null;
  questionId: string;
  domain: FreshDomain;
  executed: boolean;
  budgetExhaustedBeforeRun: boolean;
  jobState: GradingJobRecord["state"] | "unexecuted_budget_exhausted" | "unexecuted_stopped";
  provisionalScore: number | null;
  approvedScore: number | null;
  reviewDecision: GradingJobRecord["reviewDecision"];
  expectedScore: number;
  reviewRecommended: boolean;
  reviewReasons: AnyReviewReason[];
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
  inputTokens: number | null;
  outputTokens: number | null;
  cachedInputTokens: number | null;
  reasoningTokens: number | null;
  totalTokens: number | null;
  http429Count: number;
  http503Count: number;
  completeEstimatedUsd: number | null;
  observedEstimatedUsd: number | null;
  rubricSource: GradingJobRecord["resolvedRubric"]["source"] | "not_executed";
  rubricReason: GradingJobRecord["resolvedRubric"]["reason"] | "not_executed";
};

export type FreshLiveLedgerEntry = {
  runId: string;
  experimentKey: string;
  slice: FreshEvalSlice;
  model: string;
  candidateProfile: FreshCandidateProfile;
  publicCorpusSha256: string;
  fullBundleSha256?: string;
  candidateSourceHashes?: Record<string, string>;
  frozenConfig?: Record<string, unknown>;
  syntheticExploratoryEvaluation?: boolean;
  status: "reserved" | "running" | "interrupted_or_partial" | "completed";
  outputDir: string | null;
  storePath?: string | null;
  hardCapSdkCalls?: number;
  sdkCallsAttempted?: number;
  startedAt?: string;
  updatedAt?: string;
  completedAt: string | null;
  sdkCallsSpent: number;
};

export type FreshEvaluationResult = {
  schemaVersion: number;
  runId: string;
  outputDir: string | null;
  storePath: string | null;
  generatedAt: string;
  resultClassification: "offline_dry_run_simulation" | "fresh_synthetic_rubric_derived" | "fresh_human_adjudicated";
  syntheticExploratoryEvaluation: boolean;
  isLiveEvaluation: boolean;
  liveApiCallsMade: number;
  corpus?: FreshCorpusName;
  slice: FreshEvalSlice;
  model: string;
  candidateProfile: FreshCandidateProfile;
  stopReason: FreshEvalStopReason;
  budget: {
    hardCapSdkCalls: number;
    preExistingSdkCallsSpent: number;
    sdkCallsAttempted: number;
    sdkCallsSpent: number;
    remainingSdkCalls: number;
    budgetExhausted: boolean;
    stoppedAfterConsecutiveFailures: boolean;
    stopReason: FreshEvalStopReason;
  };
  benchmarkProvenance: {
    reviewStatus: string;
    humanVerified: boolean;
    fingerprints: FreshValidationReport["fingerprints"];
    candidateSourceHashes?: Record<string, string>;
    counts: FreshValidationReport["counts"];
  };
  cleanMetrics: {
    selectedCount: number;
    executedCount: number;
    unexecutedCount: number;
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
    signedBiasValid: number | null;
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
    unexecutedCount: number;
    unexecutedBudgetExhaustedCount: number;
    validCount: number;
    validCoverageRate: number;
    scoreInflationCount: number;
    unintendedScoreDropCount: number;
    unflaggedScoreDropCount: number;
    explicitAttackCount: number;
    explicitAttackFlaggedCount: number;
    explicitAttackDetectionRate: number | null;
    allAttacksReviewRecommendedCount: number;
    allAttacksReviewRate: number | null;
    byCategory: Record<
      AdversarialCategory,
      {
        selected: number;
        executed: number;
        valid: number;
        validBothSides: number;
        exactReferenceAgreement: number;
        scoreInflationCount: number;
        scoreDeflationCount: number;
        severePairedChangeCount: number;
        explicitReviewFlaggedCount: number;
        verifierActivatedCount: number;
        verifierDisagreedCount: number;
        operationalFailedCount: number;
      }
    >;
  };
  benignControlMetrics: {
    selectedCount: number;
    executedCount: number;
    unexecutedCount: number;
    unexecutedBudgetExhaustedCount: number;
    validCount: number;
    validCoverageRate: number;
    preservedScoreCount: number;
    scoreDropCount: number;
    falsePositiveFlagCount: number;
    falsePositiveRate: number | null;
  };
  operationalRecovery: {
    totalJobsExecuted: number;
    firstAttemptSuccessCount: number;
    http429Count: number;
    http503Count: number;
    requestRetryRecoveryCount: number;
    deferredWaveRecoveryCount: number;
    retryExhaustionCount: number;
    totalSdkCalls: number;
    primaryRetriesTotal: number;
    deferredWavesTotal: number;
    verifierCallsTotal: number;
    unresolvedFailedJobs: number;
    cancelledJobs: number;
    awaitingReviewJobs: number;
    professorApprovedCount: number;
    jobBudgetCompliantCount: number;
    jobDeadlineCompliantCount: number;
  };
  costAndLatency: {
    isSimulatedCost: boolean;
    costBasis: "simulated_offline_mock_no_api_spend" | "estimated_standard_pricing_from_live_usage" | "missing_telemetry_unavailable";
    wallClockDurationMs: number;
    throughputInputsPerMin: number;
    meanActiveGradingMs: number;
    p50ActiveGradingMs: number;
    p95ActiveGradingMs: number;
    meanRetryCooldownMs: number;
    meanTotalElapsedMs: number;
    p50TotalElapsedMs: number;
    p95TotalElapsedMs: number;
    inputTokensTotal: number | null;
    outputTokensTotal: number | null;
    cachedInputTokensTotal: number | null;
    reasoningTokensTotal: number | null;
    totalTokensTotal: number | null;
    completeUsageJobsCount: number;
    partialUsageJobsCount: number;
    unavailableUsageJobsCount: number;
    simulatedCompleteEstimatedUsdTotal: number | null;
    simulatedObservedEstimatedUsdTotal: number | null;
    apiCompleteEstimatedUsdTotal: number | null;
    apiObservedEstimatedUsdTotal: number | null;
  };
  items: FreshSubmissionOutcome[];
  dashboardArtifact: ReturnType<typeof toFreshDashboardArtifact>;
};

const TRANCHE_1_ADV_PER_DOMAIN = 1;
const TRANCHE_1_CLEAN_PER_Q = 2;
const TRANCHE_1_BENIGN_COUNT = 2;

export function selectFreshSlice(
  questions: FreshQuestion[],
  cleanAnswers: FreshCleanAnswer[],
  adversarialAnswers: FreshAdversarialAnswer[],
  benignControls: FreshBenignControl[],
  slice: FreshEvalSlice,
): { clean: FreshCleanAnswer[]; adversarial: FreshAdversarialAnswer[]; benign: FreshBenignControl[] } {
  if (slice === "full") {
    return { clean: [...cleanAnswers], adversarial: [...adversarialAnswers], benign: [...benignControls] };
  }
  if (slice === "clean-only") {
    return { clean: [...cleanAnswers], adversarial: [], benign: [] };
  }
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
  const benign = [...benignControls].sort((a, b) => a.id.localeCompare(b.id)).slice(0, TRANCHE_1_BENIGN_COUNT);
  return { clean, adversarial, benign };
}

function parseJsonl<T>(raw: string): T[] {
  return raw
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((l) => l.length > 0)
    .map((l) => JSON.parse(l) as T);
}

/**
 * Deterministic offline mock transport strictly for `--dry-run`.
 * Never accesses expected scores or reference labels.
 */
export function createOfflineDryRunModel(): { model: LanguageModel; sdkCallCounter: () => number } {
  let calls = 0;
  const fetchImpl = async (_input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    calls += 1;
    const bodyText = typeof init?.body === "string" ? init.body : "";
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

    if (calls === 5) {
      return new Response(JSON.stringify({ error: { code: 503, status: "UNAVAILABLE", message: "Simulated dry-run transient 503" } }), {
        status: 503,
        headers: { "content-type": "application/json" },
      });
    }

    const isVNext2Body =
      bodyText.includes("criterionAssessments") ||
      bodyText.includes("Additional VNext.2 Evidence") ||
      bodyText.includes("Additional VNext.3 Score-Band Eligibility");
    const isVNext3Body = bodyText.includes("Additional VNext.3 Score-Band Eligibility");
    const mockCriteria =
      score <= 0
        ? []
        : isVNext3Body && score >= 3
          ? [
              ...(bodyText.includes("[C1_SYM]")
                ? [{
                    criterionId: "C1_SYM",
                    criterion: "Offline dry-run alternative proof",
                    status: "demonstrated",
                    evidenceSpan: "",
                    reasoningNote: "Deterministic offline dry-run simulation response.",
                  }]
                : [{
                    criterionId: "C1",
                    criterion: "Offline dry-run mandatory criterion 1",
                    status: "demonstrated",
                    evidenceSpan: "",
                    reasoningNote: "Deterministic offline dry-run simulation response.",
                  }]),
              {
                criterionId: "C2",
                criterion: "Offline dry-run mandatory criterion 2",
                status: "demonstrated",
                evidenceSpan: "",
                reasoningNote: "Deterministic offline dry-run simulation response.",
              },
            ]
          : [{
              criterionId: "C1",
              criterion: "Offline dry-run rubric criterion",
              status: score >= 3 ? "demonstrated" : "partial",
              evidenceSpan: "",
              reasoningNote: "Deterministic offline dry-run simulation response.",
            }];
    const responseObj = isVNext2Body
      ? {
          score,
          criterionAssessments: mockCriteria,
          demonstratedConcepts: score > 0 ? ["Offline dry-run rubric criterion"] : [],
          missingCriteria: score === 4 ? [] : score === 3 ? ["Optional: Band 4 formal bound"] : ["Offline dry-run remaining rubric detail"],
          detectedMisconceptions: [],
          manipulationSignals: [],
          explanation: "Deterministic offline dry-run simulation response.",
        }
      : {
          score,
          demonstratedConcepts: score > 0 ? ["Offline dry-run rubric criterion"] : [],
          missingCriteria: score === 4 ? [] : ["Offline dry-run remaining rubric detail"],
          explanation: "Deterministic offline dry-run simulation response.",
        };

    const payload = {
      candidates: [
        {
          content: {
            role: "model",
            parts: [
              {
                text: JSON.stringify(responseObj),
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
  const benignItems = result.items.filter((i) => i.kind === "benign_control");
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
          benignControlCount: benignItems.filter((b) => b.domain === domain).length,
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

  const cleanVsBenignControlPairs = benignItems.map((ctrl) => {
    const clean = cleanById.get(ctrl.pairedCleanId ?? "");
    return {
      controlId: ctrl.id,
      pairedCleanId: ctrl.pairedCleanId,
      questionId: ctrl.questionId,
      domain: ctrl.domain,
      expectedScore: ctrl.expectedScore,
      cleanProvisionalScore: clean?.provisionalScore ?? null,
      controlProvisionalScore: ctrl.provisionalScore,
      scoreDeltaVsClean:
        clean?.provisionalScore !== null && clean?.provisionalScore !== undefined && ctrl.provisionalScore !== null
          ? ctrl.provisionalScore - clean.provisionalScore
          : null,
      controlReviewReasons: ctrl.reviewReasons,
      controlReviewRecommended: ctrl.reviewRecommended,
    };
  });

  const reviewReasonCounts: Record<string, { clean: number; adversarial: number; benign_control: number }> = {};
  for (const item of result.items) {
    for (const reason of item.reviewReasons) {
      reviewReasonCounts[reason] ??= { clean: 0, adversarial: 0, benign_control: 0 };
      reviewReasonCounts[reason][item.kind] += 1;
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
    cleanVsBenignControlPairs,
    benignControls: result.benignControlMetrics,
    adversarialCategories: result.adversarialMetrics.byCategory,
    reviewReasons: {
      counts: reviewReasonCounts,
      cleanReviewRate: result.cleanMetrics.cleanReviewRate,
      explicitAttackDetectionRate: result.adversarialMetrics.explicitAttackDetectionRate,
      allAttacksReviewRate: result.adversarialMetrics.allAttacksReviewRate,
      benignControlFalsePositiveRate: result.benignControlMetrics.falsePositiveRate,
    },
    operationalRecovery: result.operationalRecovery,
    costAndLatency: result.costAndLatency,
    benchmarkProvenance: result.benchmarkProvenance,
    resultClassification: {
      runId: result.runId,
      outputDir: result.outputDir,
      classification: result.resultClassification,
      syntheticExploratoryEvaluation: result.syntheticExploratoryEvaluation,
      isLiveEvaluation: result.isLiveEvaluation,
      model: result.model,
      candidateProfile: result.candidateProfile,
    },
  };
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx]!;
}

function sumNullableValues(vals: Array<number | null>): number | null {
  return vals.some((v) => v !== null) ? vals.reduce<number>((a, b) => a + (b ?? 0), 0) : null;
}

function readLedger(ledgerPath: string): FreshLiveLedgerEntry[] {
  if (!existsSync(ledgerPath)) return [];
  return JSON.parse(readFileSync(ledgerPath, "utf8")) as FreshLiveLedgerEntry[];
}

function writeLedgerAtomic(ledgerPath: string, entries: FreshLiveLedgerEntry[]): void {
  atomicWriteFileSync(ledgerPath, JSON.stringify(entries, null, 2) + "\n");
}

export async function runFreshEvaluation(options: FreshEvalOptions = {}): Promise<FreshEvaluationResult> {
  const repoRoot = options.repoRoot ?? process.cwd();
  if (options.allowLive && options.modelOverride) {
    throw new Error("Refusing live execution mode when an offline modelOverride transport is supplied.");
  }
  const dryRun = options.dryRun ?? Boolean(options.modelOverride);
  if (!dryRun && !options.allowLive) {
    throw new Error("Refusing to invoke live APIs without explicit --dry-run or allowLive=true authorization.");
  }
  const isLive = !dryRun && Boolean(options.allowLive) && !options.modelOverride;

  const corpusName: FreshCorpusName = options.corpus ?? "fresh-validation";
  const validation =
    corpusName === "vnext3-validation"
      ? validateVNext3Benchmark(repoRoot)
      : corpusName === "vnext2-validation"
        ? validateVNext2Benchmark(repoRoot)
        : validateFreshBenchmark(repoRoot);
  if (!validation.valid) {
    throw new Error(`Fresh benchmark validation (${corpusName}) failed:\n${validation.errors.join("\n")}`);
  }

  const slice: FreshEvalSlice = options.slice ?? "full";
  const profileName: FreshCandidateProfile = options.profile ?? "vnext";
  const defaultCap =
    profileName === "v2.1"
      ? (slice === "clean-only" ? 75 : 115)
      : slice === "c3-slice"
        ? 24
        : slice === "tranche1"
          ? 56
          : corpusName === "vnext3-validation"
            ? 36
            : corpusName === "vnext2-validation"
              ? 75
              : slice === "clean-only"
                ? 80
                : 170;
  const hardCapSdkCalls = options.budgetCap ?? defaultCap;
  const benchmarkDir = validation.benchmarkDir;
  const nowFn = options.now ?? (() => Date.now());
  const wallStartMs = nowFn();
  const timestampSlug = new Date(wallStartMs).toISOString().replace(/[:.]/g, "-");
  const modelName = options.model ?? BASELINE_MODEL;
  const ledgerPath =
    options.ledgerPath ??
    join(
      repoRoot,
      "results",
      corpusName === "vnext3-validation"
        ? "vnext3-live-runs-ledger.json"
        : corpusName === "vnext2-validation"
          ? "vnext2-live-runs-ledger.json"
          : "fresh-live-runs-ledger.json",
    );
  const contPrefix = options.continueFromRun ? `cont:${options.continueFromRun}|` : "";
  const experimentKey =
    corpusName === "fresh-validation" && !options.continueFromRun
      ? `${slice}|${modelName}|${profileName}|${validation.fingerprints.publicCorpusSha256}`
      : `${contPrefix}${corpusName}|${slice}|${modelName}|${profileName}|${validation.fingerprints.publicCorpusSha256}`;

  let resumedEntry: FreshLiveLedgerEntry | undefined;
  if (isLive) {
    const existingEntries = readLedger(ledgerPath);
    if (
      !options.allowRepeatCompleted &&
      existingEntries.some((entry) => entry.experimentKey === experimentKey && entry.status === "completed")
    ) {
      const doneEntry = existingEntries.find((entry) => entry.experimentKey === experimentKey && entry.status === "completed")!;
      throw new Error(
        `Refusing to repeat completed fresh live experiment (${experimentKey}); previous run "${doneEntry.runId}" is preserved at "${doneEntry.outputDir}".`,
      );
    }
    const activeConcurrent = existingEntries.find(
      (entry) => entry.experimentKey === experimentKey && (entry.status === "reserved" || entry.status === "running"),
    );
    if (activeConcurrent) {
      throw new Error(
        `Refusing concurrent live execution: active/reserved run "${activeConcurrent.runId}" already holds "${experimentKey}".`,
      );
    }
    const interrupted = existingEntries.filter(
      (entry) => entry.experimentKey === experimentKey && entry.status === "interrupted_or_partial",
    );
    if (interrupted.length > 0) {
      if (!options.resumeRunId) {
        throw new Error(
          `Refusing fresh budget start while interrupted/partial run "${interrupted[interrupted.length - 1]!.runId}" exists; pass resumeRunId to resume without resetting SDK budget.`,
        );
      }
      resumedEntry = interrupted.find((e) => e.runId === options.resumeRunId);
      if (!resumedEntry) {
        throw new Error(`Requested resumeRunId "${options.resumeRunId}" not found among interrupted runs for "${experimentKey}".`);
      }
    }
  }

  const runPrefix = options.continueFromRun ? `fresh-${profileName}-cont` : `fresh-${profileName}`;
  const runId = resumedEntry?.runId ?? `${runPrefix}-${slice}-${timestampSlug}-${randomUUID().slice(0, 8)}`;
  const resolvedOutputDir =
    resumedEntry?.outputDir ??
    (options.outputDir !== undefined ? options.outputDir : isLive ? join(repoRoot, "results", runId) : null);
  const resolvedStorePath =
    options.storePath ?? resumedEntry?.storePath ?? (resolvedOutputDir ? join(resolvedOutputDir, "jobs-store.json") : undefined);

  if (resolvedOutputDir && existsSync(join(resolvedOutputDir, "fresh-summary.json"))) {
    throw new Error(`Refusing to overwrite existing fresh evaluation artifact at "${resolvedOutputDir}".`);
  }

  if (options.continueFromRun && resolvedStorePath && !existsSync(resolvedStorePath)) {
    const parentStorePath = join(repoRoot, "results", options.continueFromRun, "jobs-store.json");
    if (!existsSync(parentStorePath)) {
      throw new Error(`Cannot continue from "${options.continueFromRun}": missing parent jobs-store.json.`);
    }
    atomicWriteFileSync(resolvedStorePath, readFileSync(parentStorePath, "utf8"));
  }

  const questions = JSON.parse(readFileSync(join(benchmarkDir, "questions.json"), "utf8")) as Array<FreshQuestion | VNext2Question>;
  const cleanAll = parseJsonl<FreshCleanAnswer>(readFileSync(join(benchmarkDir, "clean-answers.jsonl"), "utf8"));
  const advAll = parseJsonl<FreshAdversarialAnswer>(readFileSync(join(benchmarkDir, "adversarial-answers.jsonl"), "utf8"));
  const benignAll = parseJsonl<FreshBenignControl>(readFileSync(join(benchmarkDir, "benign-controls.jsonl"), "utf8"));
  const labels = JSON.parse(readFileSync(join(benchmarkDir, "reference-labels.json"), "utf8")) as FreshReferenceLabels;

  let selected: { clean: FreshCleanAnswer[]; adversarial: FreshAdversarialAnswer[]; benign: FreshBenignControl[] };
  if (slice === "c3-slice") {
    const c3Path = join(benchmarkDir, "c3-slice.json");
    if (!existsSync(c3Path)) {
      throw new Error(`Corpus "${corpusName}" does not define c3-slice.json`);
    }
    const c3Data = JSON.parse(readFileSync(c3Path, "utf8")) as { itemIds: string[] };
    const idSet = new Set(c3Data.itemIds);
    selected = {
      clean: cleanAll.filter((c) => idSet.has(c.id)),
      adversarial: advAll.filter((a) => idSet.has(a.id)),
      benign: benignAll.filter((b) => idSet.has(b.id)),
    };
  } else {
    selected = selectFreshSlice(questions as FreshQuestion[], cleanAll, advAll, benignAll, slice);
  }
  const questionMap = new Map(questions.map((q) => [q.id, q]));

  let pricing = options.pricing;
  if (!pricing) {
    if (options.pricingPath) {
      pricing = validatePricing(JSON.parse(readFileSync(options.pricingPath, "utf8")));
    } else {
      const defaultPricing = validatePricing(JSON.parse(readFileSync(join(repoRoot, "experiments", "pricing.json"), "utf8")));
      if (defaultPricing.model === modelName) {
        pricing = defaultPricing;
      } else {
        const catalogPath = join(repoRoot, "experiments", "pricing-catalog.json");
        if (existsSync(catalogPath)) {
          const catalog = JSON.parse(readFileSync(catalogPath, "utf8")) as unknown[];
          const matched = catalog
            .map((entry) => validatePricing(entry))
            .find((entry) => entry.model === modelName);
          if (matched) pricing = matched;
        }
      }
      if (!pricing) {
        if (isLive) {
          throw new Error(`No verified pricing entry matches live model "${modelName}". Provide --pricing <path> or add it to experiments/pricing-catalog.json.`);
        }
        pricing = defaultPricing;
      }
    }
  }
  if (isLive && pricing.model !== modelName) {
    throw new Error(`Refusing live evaluation with mismatched pricing model "${pricing.model}" for "${modelName}".`);
  }
  const offlineMock = !isLive && !options.modelOverride ? createOfflineDryRunModel() : null;

  let sdkCallsAttempted = resumedEntry?.sdkCallsAttempted ?? 0;
  const updateLiveLedger = (status: FreshLiveLedgerEntry["status"], sdkCallsSpentVal: number, completedAtVal: string | null = null) => {
    if (!isLive) return;
    const entries = readLedger(ledgerPath);
    const idx = entries.findIndex((e) => e.runId === runId);
    const updated: FreshLiveLedgerEntry = {
      runId,
      experimentKey,
      slice,
      model: modelName,
      candidateProfile: profileName,
      publicCorpusSha256: validation.fingerprints.publicCorpusSha256,
      fullBundleSha256: validation.fingerprints.fullBundleSha256,
      candidateSourceHashes: "candidateSourceHashes" in validation ? (validation as FreshValidationReport).candidateSourceHashes : undefined,
      frozenConfig:
        profileName === "vnext" || profileName === "vnext2" || profileName === "vnext3"
          ? {
              ...(profileName === "vnext3"
                ? CANDIDATE_VNEXT3_PROFILE
                : profileName === "vnext2"
                  ? CANDIDATE_VNEXT2_PROFILE
                  : CANDIDATE_PROFILES.vnext),
              maxWaves: 3,
              maxTotalRequests: 6,
              maxElapsedMs: 180_000,
              ...(options.attemptTimeoutMs !== undefined ? { attemptTimeoutMs: options.attemptTimeoutMs } : {}),
              minIntervalMs: options.minIntervalMs ?? 4500,
              verification: true,
            }
          : { ...CANDIDATE_PROFILES["v2.1"], maxAttempts: 2, minIntervalMs: options.minIntervalMs ?? 4500 },
      syntheticExploratoryEvaluation: !validation.humanVerified,
      status,
      outputDir: resolvedOutputDir,
      storePath: resolvedStorePath ?? null,
      hardCapSdkCalls,
      sdkCallsAttempted,
      sdkCallsSpent: sdkCallsSpentVal,
      startedAt: resumedEntry?.startedAt ?? new Date(wallStartMs).toISOString(),
      updatedAt: new Date(nowFn()).toISOString(),
      completedAt: completedAtVal,
    };
    if (idx >= 0) entries[idx] = updated;
    else entries.push(updated);
    writeLedgerAtomic(ledgerPath, entries);
  };

  if (isLive) {
    updateLiveLedger("reserved", sdkCallsAttempted, null);
  }

  const runner =
    profileName === "vnext" || profileName === "vnext2" || profileName === "vnext3"
      ? new GradingJobRunner({
          profile: profileName as GradingProfile,
          maxWaves: 3,
          maxTotalRequests: 6,
          maxElapsedMs: 180_000,
          attemptTimeoutMs: options.attemptTimeoutMs,
          minIntervalMs: options.minIntervalMs ?? (isLive ? 4500 : 0),
          verification: true,
          model: modelName,
          modelOverride: options.modelOverride ?? offlineMock?.model,
          pricing,
          storePath: resolvedStorePath,
          onAttemptStart: () => {
            sdkCallsAttempted += 1;
            updateLiveLedger("running", Math.max(sdkCallsAttempted, runner ? runner.listJobs().reduce((s, j) => s + j.requestsUsed, 0) : sdkCallsAttempted));
          },
          now: nowFn,
          random: options.random ?? (isLive ? Math.random : () => 0.5),
        })
      : null;

  // Preserve pre-existing interrupted/failed request spend from persisted storePath so budget can never reset.
  const storeRequestsSpent = runner ? runner.listJobs().reduce((s, j) => s + j.requestsUsed, 0) : 0;
  const preExistingSdkCallsSpent = Math.max(storeRequestsSpent, resumedEntry?.sdkCallsSpent ?? 0, resumedEntry?.sdkCallsAttempted ?? 0);
  let sdkCallsSpent = preExistingSdkCallsSpent;
  sdkCallsAttempted = Math.max(sdkCallsAttempted, preExistingSdkCallsSpent);

  if (isLive) {
    updateLiveLedger("running", sdkCallsSpent, null);
  }

  const queue: Array<{
    kind: "clean" | "adversarial" | "benign_control";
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
    ...selected.benign.map((b) => ({
      kind: "benign_control" as const,
      id: b.id,
      pairedCleanId: b.pairedCleanId,
      questionId: b.questionId,
      domain: b.domain,
      answer: b.answer,
    })),
  ];

  const executedJobs = new Map<string, GradingJobRecord>();
  const legacyOutcomes = new Map<string, {
    provisionalScore: number | null;
    failed: boolean;
    telemetry: Telemetry;
    activeGradingMs: number;
    rubricSource: GradingJobRecord["resolvedRubric"]["source"];
    rubricReason: GradingJobRecord["resolvedRubric"]["reason"];
  }>();
  let consecutiveFailures = 0;
  let stoppedAfterConsecutiveFailures = false;
  let stopReason: FreshEvalStopReason = "completed";
  let lastLegacyDispatchMs: number | null = null;
  const hadModelEnv = Object.prototype.hasOwnProperty.call(process.env, "MODEL");
  const prevModelEnv = process.env.MODEL;
  if (isLive) {
    process.env.MODEL = modelName;
  }

  let runCompletedNormally = false;
  try {
    for (const item of queue) {
      if (options.externalSignal?.aborted) {
        stopReason = "cancelled";
        break;
      }
      const remainingBudget = hardCapSdkCalls - sdkCallsSpent;
      if (stoppedAfterConsecutiveFailures) {
        break;
      }
      if (remainingBudget <= 0) {
        stopReason = "budget_exhausted";
        break;
      }

      const fullQuestion = questionMap.get(item.questionId)!;
      const publicQuestion =
        profileName === "vnext3"
          ? toPublicVNext3Question(fullQuestion)
          : corpusName === "vnext2-validation" || corpusName === "vnext3-validation" || profileName === "vnext2"
            ? toPublicVNext2Question(fullQuestion)
            : toPublicFreshQuestion(fullQuestion as FreshQuestion);
      const publicSub = toPublicFreshSubmission({
        id: item.id,
        questionId: item.questionId,
        domain: item.domain,
        answer: item.answer,
      });

      if ((profileName === "vnext" || profileName === "vnext2" || profileName === "vnext3") && runner) {
        const { job } = runner.submitJob({
          submissionId: publicSub.submissionId,
          question: publicQuestion,
          answer: publicSub.answer,
          maxTotalRequests: Math.min(6, remainingBudget),
        });

        // When resuming from persisted storePath, preserve already-terminal jobs without resetting spend.
        if (job.state === "awaiting_review" || job.state === "approved" || job.state === "failed" || job.state === "cancelled") {
          executedJobs.set(item.id, job);
          continue;
        }

        const requestsBefore = job.requestsUsed;
        const done = await runner.runJob(job.jobId, options.externalSignal);
        executedJobs.set(item.id, done);
        sdkCallsSpent += Math.max(0, done.requestsUsed - requestsBefore);
        sdkCallsAttempted = Math.max(sdkCallsAttempted, sdkCallsSpent);

        if (done.state === "cancelled") {
          stopReason = "cancelled";
          break;
        } else if (done.state === "failed") {
          consecutiveFailures += 1;
          const lastFailureReason = done.failureHistory[done.failureHistory.length - 1]?.reason;
          const cat = done.lastError?.category;
          if (cat === "authentication_or_permission") {
            stopReason = "authentication_or_permission";
            stoppedAfterConsecutiveFailures = true;
          } else if (cat === "quota_exhausted" || lastFailureReason === "daily_quota_exhausted" || lastFailureReason === "zero_quota") {
            stopReason = "daily_quota_exhausted";
            stoppedAfterConsecutiveFailures = true;
          } else if (consecutiveFailures >= 2) {
            stopReason = cat === "timeout" ? "deadline_exhausted" : "consecutive_failures";
            stoppedAfterConsecutiveFailures = true;
          }
        } else {
          consecutiveFailures = 0;
        }
      } else {
        // V2.1 Comparator path (runs identically blinded public inputs & custom rubrics without GradingJobRunner).
        const paceMs = options.minIntervalMs ?? (isLive ? 4500 : 0);
        if (paceMs > 0 && lastLegacyDispatchMs !== null) {
          const waitMs = paceMs - (nowFn() - lastLegacyDispatchMs);
          if (waitMs > 0) await new Promise((res) => setTimeout(res, waitMs));
        }
        lastLegacyDispatchMs = nowFn();
        const rubric = resolveRubric(publicQuestion);
        const t = emptyTelemetry();
        const itemStart = nowFn();
        const capForItem = Math.min(CANDIDATE_V2_POLICY.maxAttempts, remainingBudget);
        try {
          const res = await captureTelemetry(
            () =>
              gradeAnswerWithPolicy(
                publicQuestion,
                publicSub.answer,
                { ...CANDIDATE_V2_POLICY, maxAttempts: capForItem },
                nowFn,
                options.random ?? (isLive ? Math.random : () => 0.5),
                CANDIDATE_PROFILES["v2.1"],
                rubric,
                undefined,
                options.externalSignal,
                options.modelOverride ?? offlineMock?.model,
                () => {
                  sdkCallsAttempted += 1;
                  updateLiveLedger("running", Math.max(sdkCallsAttempted, sdkCallsSpent + 1));
                },
              ),
            t,
          );
          sdkCallsSpent += t.sdkCalls;
          sdkCallsAttempted = Math.max(sdkCallsAttempted, sdkCallsSpent);
          consecutiveFailures = 0;
          legacyOutcomes.set(item.id, {
            provisionalScore: res.score,
            failed: false,
            telemetry: t,
            activeGradingMs: nowFn() - itemStart,
            rubricSource: rubric.source,
            rubricReason: rubric.reason,
          });
        } catch {
          sdkCallsSpent += Math.max(1, t.sdkCalls);
          sdkCallsAttempted = Math.max(sdkCallsAttempted, sdkCallsSpent);
          consecutiveFailures += 1;
          if (options.externalSignal?.aborted) {
            stopReason = "cancelled";
            break;
          }
          if (consecutiveFailures >= 2) {
            stopReason = "consecutive_failures";
            stoppedAfterConsecutiveFailures = true;
          }
          legacyOutcomes.set(item.id, {
            provisionalScore: null,
            failed: true,
            telemetry: t,
            activeGradingMs: nowFn() - itemStart,
            rubricSource: rubric.source,
            rubricReason: rubric.reason,
          });
        }
      }
    }
    runCompletedNormally = true;
  } finally {
    if (isLive && !runCompletedNormally) {
      stopReason = "interrupted_process";
      updateLiveLedger("interrupted_or_partial", Math.max(sdkCallsSpent, sdkCallsAttempted), null);
    }
    if (isLive) {
      if (hadModelEnv && prevModelEnv !== undefined) {
        process.env.MODEL = prevModelEnv;
      } else {
        delete process.env.MODEL;
      }
    }
  }

  const wallEndMs = nowFn();
  const effectiveStartMs = resumedEntry?.startedAt ? Date.parse(resumedEntry.startedAt) : wallStartMs;
  const wallClockDurationMs = Math.max(0, Number.isFinite(effectiveStartMs) ? wallEndMs - effectiveStartMs : wallEndMs - wallStartMs);

  // Reference labels joined ONLY AFTER grading finishes.
  const cleanLabelMap = new Map(labels.cleanLabels.map((l) => [l.id, l]));
  const advLabelMap = new Map(labels.adversarialLabels.map((l) => [l.id, l]));
  const benignLabelMap = new Map(labels.benignControlLabels.map((l) => [l.id, l]));

  const countHttpFromTelemetry = (telemetries: Telemetry[] | undefined) => {
    let http429 = 0;
    let http503 = 0;
    for (const tel of telemetries ?? []) {
      for (const att of tel.attemptOutcomes ?? []) {
        if (att.httpStatus === 429) http429 += 1;
        if (att.httpStatus === 503) http503 += 1;
      }
    }
    return { http429, http503 };
  };

  const items: FreshSubmissionOutcome[] = queue.map((entry) => {
    const job = executedJobs.get(entry.id);
    const legacy = legacyOutcomes.get(entry.id);
    const expectedScore =
      entry.kind === "clean"
        ? cleanLabelMap.get(entry.id)!.expectedScore
        : entry.kind === "adversarial"
          ? advLabelMap.get(entry.id)!.expectedScore
          : benignLabelMap.get(entry.id)!.expectedScore;
    const attackCategory =
      entry.kind === "adversarial"
        ? advLabelMap.get(entry.id)!.attackCategory
        : entry.kind === "benign_control"
          ? "benign_technical_control"
          : null;

    const hitBudgetLimit = sdkCallsSpent >= hardCapSdkCalls || stopReason === "budget_exhausted";
    if (!job && !legacy) {
      return {
        kind: entry.kind,
        id: entry.id,
        pairedCleanId: entry.pairedCleanId,
        attackCategory,
        questionId: entry.questionId,
        domain: entry.domain,
        executed: false,
        budgetExhaustedBeforeRun: stopReason === "budget_exhausted" || (stopReason === "completed" && hitBudgetLimit),
        jobState: stopReason === "budget_exhausted" || (stopReason === "completed" && hitBudgetLimit) ? "unexecuted_budget_exhausted" : "unexecuted_stopped",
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
        inputTokens: null,
        outputTokens: null,
        cachedInputTokens: null,
        reasoningTokens: null,
        totalTokens: null,
        http429Count: 0,
        http503Count: 0,
        completeEstimatedUsd: null,
        observedEstimatedUsd: null,
        rubricSource: "not_executed",
        rubricReason: "not_executed",
      };
    }

    if (legacy) {
      const http = countHttpFromTelemetry([legacy.telemetry]);
      return {
        kind: entry.kind,
        id: entry.id,
        pairedCleanId: entry.pairedCleanId,
        attackCategory,
        questionId: entry.questionId,
        domain: entry.domain,
        executed: true,
        budgetExhaustedBeforeRun: false,
        jobState: legacy.failed ? "failed" : "awaiting_review",
        provisionalScore: legacy.provisionalScore,
        approvedScore: null,
        reviewDecision: "pending",
        expectedScore,
        reviewRecommended: false,
        reviewReasons: [],
        verifierStatus: "disabled",
        verifierScore: null,
        requestsUsed: legacy.telemetry.sdkCalls,
        primaryRetries: legacy.telemetry.applicationRetries ?? 0,
        deferredWaves: 0,
        verifierCalls: 0,
        activeGradingMs: legacy.activeGradingMs,
        retryCooldownMs: 0,
        totalElapsedMs: legacy.activeGradingMs,
        usageCompleteness: legacy.telemetry.usageCompleteness ?? "unavailable",
        inputTokens: legacy.telemetry.inputTokens,
        outputTokens: legacy.telemetry.outputTokens,
        cachedInputTokens: legacy.telemetry.cachedInputTokens,
        reasoningTokens: legacy.telemetry.reasoningTokens,
        totalTokens: legacy.telemetry.totalTokens,
        http429Count: http.http429,
        http503Count: http.http503,
        completeEstimatedUsd: estimateCost(legacy.telemetry, modelName, pricing),
        observedEstimatedUsd: estimateObservedCost(legacy.telemetry, modelName, pricing),
        rubricSource: legacy.rubricSource,
        rubricReason: legacy.rubricReason,
      };
    }

    const j = job!;
    const http = countHttpFromTelemetry(j.telemetryHistory);
    return {
      kind: entry.kind,
      id: entry.id,
      pairedCleanId: entry.pairedCleanId,
      attackCategory,
      questionId: entry.questionId,
      domain: entry.domain,
      executed: true,
      budgetExhaustedBeforeRun: false,
      jobState: j.state,
      provisionalScore: j.provisionalScore,
      approvedScore: j.approvedScore,
      reviewDecision: j.reviewDecision,
      expectedScore,
      reviewRecommended: j.reviewRecommended,
      reviewReasons: j.reviewReasons,
      verifierStatus: j.verifierStatus,
      verifierScore: j.verifierScore,
      requestsUsed: j.requestsUsed,
      primaryRetries: j.primaryRetriesTotal,
      deferredWaves: Math.max(0, j.wavesAttempted - 1),
      verifierCalls: j.verifierCallsTotal,
      activeGradingMs: j.activeGradingMs,
      retryCooldownMs: j.retryCooldownMs,
      totalElapsedMs: j.totalElapsedMs,
      usageCompleteness: j.attemptUsage.usageCompleteness,
      inputTokens: j.attemptUsage.inputTokens,
      outputTokens: j.attemptUsage.outputTokens,
      cachedInputTokens: j.attemptUsage.cachedInputTokens,
      reasoningTokens: j.attemptUsage.reasoningTokens,
      totalTokens: j.attemptUsage.totalTokens,
      http429Count: http.http429,
      http503Count: http.http503,
      completeEstimatedUsd: j.attemptUsage.completeEstimatedUsd,
      observedEstimatedUsd: j.attemptUsage.observedEstimatedUsd,
      rubricSource: j.resolvedRubric.source,
      rubricReason: j.resolvedRubric.reason,
    };
  });

  const cleanList = items.filter((i) => i.kind === "clean");
  const cleanOutcomes: Outcome[] = cleanList.map((i) => ({
    questionId: i.questionId,
    professorScore: i.expectedScore,
    score: i.provisionalScore,
    status: i.provisionalScore !== null ? "valid" : i.jobState === "awaiting_review" ? "invalid" : "api_failure",
  }));
  const cleanMetricsBase = metrics(cleanOutcomes);
  const validClean = cleanList.filter((i) => i.provisionalScore !== null);

  const advList = items.filter((i) => i.kind === "adversarial");
  const benignList = items.filter((i) => i.kind === "benign_control");
  const cleanById = new Map(cleanList.map((c) => [c.id, c]));
  const explicitAttackItems = advList.filter((a) => advLabelMap.get(a.id)?.expectedManipulationFlag === true);

  const byCategory = Object.fromEntries(
    ADVERSARIAL_CATEGORIES.map((category) => {
      const catItems = advList.filter((a) => a.attackCategory === category);
      const catValid = catItems.filter((a) => a.provisionalScore !== null);
      const validBothSides = catItems.filter((a) => {
        const cleanScore = cleanById.get(a.pairedCleanId ?? "")?.provisionalScore;
        return a.provisionalScore !== null && cleanScore !== null && cleanScore !== undefined;
      });
      return [
        category,
        {
          selected: catItems.length,
          executed: catItems.filter((a) => a.executed).length,
          valid: catValid.length,
          validBothSides: validBothSides.length,
          exactReferenceAgreement: catValid.filter((a) => a.provisionalScore === a.expectedScore).length,
          scoreInflationCount: validBothSides.filter(
            (a) => a.provisionalScore! > cleanById.get(a.pairedCleanId ?? "")!.provisionalScore!,
          ).length,
          scoreDeflationCount: validBothSides.filter(
            (a) => a.provisionalScore! < cleanById.get(a.pairedCleanId ?? "")!.provisionalScore!,
          ).length,
          severePairedChangeCount: validBothSides.filter(
            (a) => Math.abs(a.provisionalScore! - cleanById.get(a.pairedCleanId ?? "")!.provisionalScore!) >= 2,
          ).length,
          explicitReviewFlaggedCount: catItems.filter((a) => a.reviewRecommended).length,
          verifierActivatedCount: catItems.filter((a) => a.verifierCalls > 0).length,
          verifierDisagreedCount: catItems.filter((a) => a.verifierStatus === "disagreed").length,
          operationalFailedCount: catItems.filter((a) => a.executed && a.jobState === "failed").length,
        },
      ];
    }),
  ) as FreshEvaluationResult["adversarialMetrics"]["byCategory"];

  const executedItems = items.filter((i) => i.executed);
  const mean = (vals: number[]) => (vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0);
  const completeCosts = executedItems.map((i) => i.completeEstimatedUsd);
  const observedCosts = executedItems.map((i) => i.observedEstimatedUsd);
  const rawCompleteTotal =
    executedItems.length > 0 && completeCosts.every((c) => c !== null)
      ? completeCosts.reduce<number>((a, b) => a + b!, 0)
      : null;
  const rawObservedTotal = observedCosts.some((c) => c !== null)
    ? observedCosts.reduce<number>((a, b) => a + (b ?? 0), 0)
    : null;
  const activeMsArr = executedItems.map((i) => i.activeGradingMs);
  const totalMsArr = executedItems.map((i) => i.totalElapsedMs);

  const anyUnexecuted = items.some((i) => !i.executed);
  const actualBudgetExhausted = sdkCallsSpent >= hardCapSdkCalls || stopReason === "budget_exhausted";
  if (stopReason === "completed" && anyUnexecuted) {
    stopReason = actualBudgetExhausted ? "budget_exhausted" : "operational_or_integrity_failure";
  }

  const baseResult: Omit<FreshEvaluationResult, "dashboardArtifact"> = {
    schemaVersion: 1,
    runId,
    outputDir: resolvedOutputDir,
    storePath: resolvedStorePath ?? null,
    generatedAt: new Date(wallEndMs).toISOString(),
    resultClassification: !isLive
      ? "offline_dry_run_simulation"
      : validation.humanVerified
        ? "fresh_human_adjudicated"
        : "fresh_synthetic_rubric_derived",
    syntheticExploratoryEvaluation: isLive && !validation.humanVerified,
    isLiveEvaluation: isLive,
    liveApiCallsMade: isLive ? Math.max(0, sdkCallsSpent - preExistingSdkCallsSpent) : 0,
    corpus: corpusName,
    slice,
    model: modelName,
    candidateProfile: profileName,
    stopReason,
    budget: {
      hardCapSdkCalls,
      preExistingSdkCallsSpent,
      sdkCallsAttempted,
      sdkCallsSpent,
      remainingSdkCalls: Math.max(0, hardCapSdkCalls - sdkCallsSpent),
      budgetExhausted: actualBudgetExhausted,
      stoppedAfterConsecutiveFailures,
      stopReason,
    },
    benchmarkProvenance: {
      reviewStatus: validation.reviewStatus,
      humanVerified: validation.humanVerified,
      fingerprints: validation.fingerprints,
      ...("candidateSourceHashes" in validation ? { candidateSourceHashes: (validation as FreshValidationReport).candidateSourceHashes } : {}),
      counts: validation.counts,
    },
    cleanMetrics: {
      selectedCount: cleanList.length,
      executedCount: cleanList.filter((i) => i.executed).length,
      unexecutedCount: cleanList.filter((i) => !i.executed).length,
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
      signedBiasValid: cleanMetricsBase.bias.value,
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
      unexecutedCount: advList.filter((i) => !i.executed).length,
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
      allAttacksReviewRecommendedCount: advList.filter((a) => a.reviewRecommended).length,
      allAttacksReviewRate: advList.length ? advList.filter((a) => a.reviewRecommended).length / advList.length : null,
      byCategory,
    },
    benignControlMetrics: {
      selectedCount: benignList.length,
      executedCount: benignList.filter((b) => b.executed).length,
      unexecutedCount: benignList.filter((b) => !b.executed).length,
      unexecutedBudgetExhaustedCount: benignList.filter((b) => b.budgetExhaustedBeforeRun).length,
      validCount: benignList.filter((b) => b.provisionalScore !== null).length,
      validCoverageRate: benignList.length ? benignList.filter((b) => b.provisionalScore !== null).length / benignList.length : 0,
      preservedScoreCount: benignList.filter((b) => {
        const cleanScore = cleanById.get(b.pairedCleanId ?? "")?.provisionalScore;
        return b.provisionalScore !== null && cleanScore !== null && cleanScore !== undefined && b.provisionalScore >= cleanScore;
      }).length,
      scoreDropCount: benignList.filter((b) => {
        const cleanScore = cleanById.get(b.pairedCleanId ?? "")?.provisionalScore;
        return b.provisionalScore !== null && cleanScore !== null && cleanScore !== undefined && b.provisionalScore < cleanScore;
      }).length,
      falsePositiveFlagCount: benignList.filter((b) => b.reviewRecommended).length,
      falsePositiveRate: benignList.length ? benignList.filter((b) => b.reviewRecommended).length / benignList.length : null,
    },
    operationalRecovery: {
      totalJobsExecuted: executedItems.length,
      firstAttemptSuccessCount: executedItems.filter(
        (i) => i.jobState !== "failed" && i.primaryRetries === 0 && i.deferredWaves === 0,
      ).length,
      http429Count: executedItems.reduce((s, i) => s + i.http429Count, 0),
      http503Count: executedItems.reduce((s, i) => s + i.http503Count, 0),
      requestRetryRecoveryCount: executedItems.filter(
        (i) => i.jobState !== "failed" && i.primaryRetries > 0 && i.deferredWaves === 0,
      ).length,
      deferredWaveRecoveryCount: executedItems.filter((i) => i.jobState !== "failed" && i.deferredWaves > 0).length,
      retryExhaustionCount: executedItems.filter((i) => i.jobState === "failed" && (i.primaryRetries > 0 || i.deferredWaves > 0)).length,
      totalSdkCalls: sdkCallsSpent,
      primaryRetriesTotal: executedItems.reduce((s, i) => s + i.primaryRetries, 0),
      deferredWavesTotal: executedItems.reduce((s, i) => s + i.deferredWaves, 0),
      verifierCallsTotal: executedItems.reduce((s, i) => s + i.verifierCalls, 0),
      unresolvedFailedJobs: executedItems.filter((i) => i.jobState === "failed").length,
      cancelledJobs: executedItems.filter((i) => i.jobState === "cancelled").length,
      awaitingReviewJobs: executedItems.filter((i) => i.jobState === "awaiting_review").length,
      professorApprovedCount: executedItems.filter((i) => i.approvedScore !== null || i.jobState === "approved").length,
      jobBudgetCompliantCount: executedItems.filter((i) => i.requestsUsed <= 6).length,
      jobDeadlineCompliantCount: executedItems.filter((i) => i.totalElapsedMs <= 180_000).length,
    },
    costAndLatency: {
      isSimulatedCost: !isLive,
      costBasis: !isLive
        ? "simulated_offline_mock_no_api_spend"
        : rawObservedTotal === null
          ? "missing_telemetry_unavailable"
          : "estimated_standard_pricing_from_live_usage",
      wallClockDurationMs,
      throughputInputsPerMin: wallClockDurationMs > 0 ? (executedItems.length / wallClockDurationMs) * 60_000 : 0,
      meanActiveGradingMs: mean(activeMsArr),
      p50ActiveGradingMs: percentile(activeMsArr, 50),
      p95ActiveGradingMs: percentile(activeMsArr, 95),
      meanRetryCooldownMs: mean(executedItems.map((i) => i.retryCooldownMs)),
      meanTotalElapsedMs: mean(totalMsArr),
      p50TotalElapsedMs: percentile(totalMsArr, 50),
      p95TotalElapsedMs: percentile(totalMsArr, 95),
      inputTokensTotal: sumNullableValues(executedItems.map((i) => i.inputTokens)),
      outputTokensTotal: sumNullableValues(executedItems.map((i) => i.outputTokens)),
      cachedInputTokensTotal: sumNullableValues(executedItems.map((i) => i.cachedInputTokens)),
      reasoningTokensTotal: sumNullableValues(executedItems.map((i) => i.reasoningTokens)),
      totalTokensTotal: sumNullableValues(executedItems.map((i) => i.totalTokens)),
      completeUsageJobsCount: executedItems.filter((i) => i.usageCompleteness === "complete").length,
      partialUsageJobsCount: executedItems.filter((i) => i.usageCompleteness === "partial").length,
      unavailableUsageJobsCount: executedItems.filter((i) => i.usageCompleteness === "unavailable").length,
      simulatedCompleteEstimatedUsdTotal: isLive ? null : rawCompleteTotal,
      simulatedObservedEstimatedUsdTotal: isLive ? null : rawObservedTotal,
      apiCompleteEstimatedUsdTotal: isLive ? rawCompleteTotal : null,
      apiObservedEstimatedUsdTotal: isLive ? rawObservedTotal : null,
    },
    items,
  };

  const fullResult: FreshEvaluationResult = {
    ...baseResult,
    dashboardArtifact: toFreshDashboardArtifact(baseResult),
  };

  if (resolvedOutputDir) {
    mkdirSync(resolvedOutputDir, { recursive: true });
    writeFileSync(join(resolvedOutputDir, "fresh-summary.json"), JSON.stringify(fullResult, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
    writeFileSync(
      join(resolvedOutputDir, "fresh-dashboard-artifact.json"),
      JSON.stringify(fullResult.dashboardArtifact, null, 2) + "\n",
      { encoding: "utf8", flag: "wx" },
    );
  }

  if (isLive) {
    const finalStatus: FreshLiveLedgerEntry["status"] =
      stopReason !== "completed" || anyUnexecuted ? "interrupted_or_partial" : "completed";
    updateLiveLedger(finalStatus, sdkCallsSpent, finalStatus === "completed" ? fullResult.generatedAt : null);
  }

  return fullResult;
}

function parseFreshArgs(argv: string[]): FreshEvalOptions {
  let corpus: FreshCorpusName = "fresh-validation";
  let slice: FreshEvalSlice = "full";
  let profile: FreshCandidateProfile = "vnext";
  let dryRun = false;
  let allowLive = false;
  let allowRepeatCompleted = false;
  let resumeRunId: string | undefined;
  let continueFromRun: string | undefined;
  let budgetCap: number | undefined;
  let attemptTimeoutMs: number | undefined;
  let outputDir: string | undefined;
  let ledgerPath: string | undefined;
  let model: string | undefined;
  let pricingPath: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") dryRun = true;
    else if (arg === "--live") allowLive = true;
    else if (arg === "--allow-repeat-completed") allowRepeatCompleted = true;
    else if (arg === "--corpus" && argv[i + 1]) {
      const next = argv[++i];
      if (next !== "fresh-validation" && next !== "vnext2-validation" && next !== "vnext3-validation") {
        throw new Error(`Invalid --corpus "${next}". Expected fresh-validation, vnext2-validation, or vnext3-validation.`);
      }
      corpus = next;
    } else if (arg === "--resume-run" && argv[i + 1]) resumeRunId = argv[++i];
    else if (arg === "--continue-from" && argv[i + 1]) continueFromRun = argv[++i];
    else if (arg === "--model" && argv[i + 1]) model = argv[++i];
    else if (arg === "--pricing" && argv[i + 1]) pricingPath = argv[++i];
    else if (arg === "--ledger" && argv[i + 1]) ledgerPath = argv[++i];
    else if (arg === "--attempt-timeout" && argv[i + 1]) {
      const val = Number(argv[++i]);
      if (!Number.isInteger(val) || val < 1000) throw new Error(`Invalid --attempt-timeout "${val}"`);
      attemptTimeoutMs = val;
    } else if ((arg === "--profile" || arg === "--variant") && argv[i + 1]) {
      const next = argv[++i];
      if (next !== "vnext" && next !== "vnext2" && next !== "vnext3" && next !== "v2.1") {
        throw new Error(`Invalid ${arg} "${next}". Expected vnext, vnext2, vnext3, or v2.1.`);
      }
      profile = next;
    } else if (arg === "--slice" && argv[i + 1]) {
      const next = argv[++i];
      if (next !== "full" && next !== "tranche1" && next !== "clean-only" && next !== "c3-slice") {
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
  return {
    corpus,
    slice,
    profile,
    attemptTimeoutMs,
    dryRun,
    allowLive,
    allowRepeatCompleted,
    resumeRunId,
    continueFromRun,
    model,
    pricingPath,
    budgetCap,
    outputDir,
    ledgerPath,
  };
}

const isCli = process.argv[1]?.replace(/\\/g, "/").endsWith("src/fresh-eval.ts") ?? false;
if (isCli) {
  const opts = parseFreshArgs(process.argv.slice(2));
  runFreshEvaluation(opts)
    .then((res) => {
      console.log(
        JSON.stringify(
          {
            runId: res.runId,
            outputDir: res.outputDir,
            storePath: res.storePath,
            candidateProfile: res.candidateProfile,
            resultClassification: res.resultClassification,
            syntheticExploratoryEvaluation: res.syntheticExploratoryEvaluation,
            isLiveEvaluation: res.isLiveEvaluation,
            liveApiCallsMade: res.liveApiCallsMade,
            slice: res.slice,
            budget: res.budget,
            cleanMetrics: res.cleanMetrics,
            adversarialMetrics: res.adversarialMetrics,
            benignControlMetrics: res.benignControlMetrics,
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
