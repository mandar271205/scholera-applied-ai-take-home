# Scholera Evaluation, Reliability & Professor Review Dashboard Design

## 1. Lightweight Supporting Architecture

The dashboard is an **optional local web UI** backed by a minimal Node.js `http` server (`src/dashboard-server.ts`, `tsx`, zero external UI frameworks, databases, or queues) that preserves the original CLI (`npm run eval`, `npm run grade`) and `gradeAnswer(question, answer)` contract completely unchanged:
- **Static frontend (`dashboard/index.html`, `dashboard/app.js`, `dashboard/styles.css`):** Vanilla HTML/CSS/JS + crisp SVG visualizations supporting **Light / Dark theme** switching and a persistent **Simple / Non-Technical View** (customer, founder, or professor) vs **Technical View** (Applied AI Engineer) toggle, backed by identical underlying evidence.
- **Provenance & Data Distinction Badges:** Every panel renders an explicit badge:
  - `[Measured Historical]` — saved JSON/MD outputs from completed Phase 1–5 runs (`experiments/*.json`, `experiments/*.md`).
  - `[Simulated Fault Test]` — offline fake-clock transport unit tests (`tests/vnext-reliability.test.ts`, `tests/vnext-fairness.test.ts`).
  - `[Live API Response]` — explicit user-triggered calls in Studio (`POST /api/grade` / `GradingJobRunner`).
  - `[Proposed / Roadmap]` — planned S2/S3/S4 milestones (`experiments/master-roadmap.md`).
- **Security & Holdout Privacy Rules:** `.env` keys are never exposed in client responses; holdout student text and raw holdout model replies never exist in committed artifacts and are never served (`holdout-*-summary.json` expose aggregate metrics, confusion matrices, QWK/MAE, and cost/latency totals only).

## 2. All 11 Required Dashboard Sections (Preserving Full Master Scope)

Every major finding uses the structured 6-step evidence card:
`Problem -> Actual Example (dev/synthetic only) -> Root Cause -> Code-Level Solution -> Measured Result -> Remaining Limitation`.

1. **Project Overview:** High-level Scholera grading problem, `V0` baseline failure summary, model (`google:gemini-3.5-flash-lite`), `30/30` DP split, and key progress trajectory (`V0` -> `V2.1` retained default -> `VNext` post-holdout hardening).
2. **Problem Investigation:** Development-only concrete failure cards (score-3 inflation on missing criteria, Q2 partial-credit/misconception failures, `\d` parser traps) plus holdout aggregate failure discovery (`8/30` 503 outages, `2/22` severe `4 -> 1` undergrading).
3. **Our Solution:** Root-cause -> code-level evolution across [rubric.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/rubric.ts), [candidate-policy.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/candidate-policy.ts), [assessment.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/assessment.ts), [candidate-reliability.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/candidate-reliability.ts), [vnext-grader.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/vnext-grader.ts), and [grading-job.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/grading-job.ts).
4. **Live Grading Studio:** Connected to real `gradeAnswer` / `--variant vnext` / `GradingJobRunner` (with offline replay fallback when desired), supporting Q1–Q3 and custom `0..4` rubric questions, adversarial preset toggles, live job state progress (`pending -> grading -> retrying -> awaiting_review`), and cost/token breakdown.
5. **Professor Review Studio:** Backed directly by [ProfessorReviewService](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/professor-review.ts) (`local-prototype-unauthenticated`): lists pending/failed submissions, inspects full question/answer/rubric/provisional score/demonstrated & missing criteria/review reasons/independent verifier output, and executes explicit **Approve Provisional**, **Correct Score (with Reason)**, or **Manual Grade After Failure** actions.
6. **Evaluation and Results:** Full paired holdout (`V0` `14/30` vs `V2.1` `18/30` overall / `18/22` valid, McNemar `p = 0.3877` overall / `p = 0.0391` conditional, Wilson 95% CIs) + `V0`–`V4` dev generalization tables, confusion matrices, and Q1–Q3 charts.
7. **Engineering Lab (Complete Experiment Explorer):** Filterable experiment explorer covering P3 5-arm panel (`temp0`, `compact` `10/12`, `standard-concise` `-33%` output tokens), P4 G1/G2 rubric ablation (`full` `12/12` vs `summary` `6/12`), and cost breakdowns (explicitly labeling complete vs observed lower-bound vs `null` total cost).
8. **Reliability and Safety:** Request-level retry timeline (`CANDIDATE_V4_POLICY` 2s/4s) + 3-wave/6-request/180s deferred `GradingJobRunner` cooldown visualization, real `429`/`503` incident traces (`V2`, `V2.1` holdout `8/15` failures, `V4` `a08` triple-503), simulated outage recovery tests, and synthetic adversarial `s1..s6` matrix (`0/6` inflation, `6/6` review flags, `s4-attack` `1 -> 0` under-crediting warning).
9. **Generalization Benchmark:** Tracks [fresh-validation-protocol.md](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/experiments/fresh-validation-protocol.md) (`60` clean across `12` questions / `6` domains + `30` genuine adversarial pairs + `5` separate benign technical controls = `95` inputs), human review status (`review-log.json`), and predeclared gates (`[Proposed / Pending Authorization]`).
10. **Deployment Decision:** Evidence matrix for **Autonomous (`Reject`)**, **Do Not Deploy As-Is (`Adopt Today`)**, and **AI-Assisted Professor Drafts (`Target Operating Mode Post-Hardening`)**, distinguishing implemented `V2.1` controls from `VNext`/roadmap prerequisites.
11. **Guided Demo Mode:** Timed 5-minute walkthrough script with one-click navigation across sections 1–10 and preloaded offline-safe states.

## 2A. Refined Simple / Non-Technical View Specification (Customer, Founder, Professor)

Both **Simple View** and **Technical View** read the exact same underlying datasets (`[Measured Historical]`, `[Simulated Fault Test]`, `[Live API Response]`, `[Proposed / Roadmap]`) and expose the same core verdict (`Not ready for unattended grading today; promising as human-reviewed draft assistant`). The **Simple View** removes implementation/statistical jargon (no raw regexes, token counters, QWK internals, or file paths) and presents six plain-language visual story blocks with meaningful dev/synthetic before/after examples and practical classroom value:

1. **What Problem Scholera Originally Faced:** Students expect fair, consistent `0–4` short-answer feedback without overburdening instructors, yet the original prompt-only AI grader gave full-looking score `3`s to answers missing mandatory steps, failed intermittently on overloaded servers, and lacked human review controls.
2. **What We Discovered From Real Student Answers:** On the initial `30` development answers (`V0`), the baseline got only `18/30 (60%)` exact matches, showed sloppy partial-credit distinctions on algorithm comparisons, and broke on messy numeric formatting; later on the `30` untouched holdout test answers, `V0` dropped to `14/30 (46.67%)` and even the improved `V2.1` hit `8/30` server outages and `2` severe `4 -> 1` undergrades where strong concise student answers received a `1`.
3. **How We Solved the Underlying Problems:** Instead of guessing marks from a one-line summary, we grounded every grade in a teacher's structured `0–4` rubric, required evidence-first checklists (`demonstrated` vs `missing`), isolated prompt-injection tricks, added calm retry/queue handling (`GradingJobRunner`), and put a **Professor Review** step in charge so no AI mark becomes final until an instructor approves or adjusts it.
4. **What the Application Actually Does (Student & Professor Workflow):** Instructors paste or pick a question with its `0–4` rubric; the assistant drafts a provisional score (`0–4`) plus bulleted evidence of what the student got right and missed, automatically waves suspicious or inconsistent drafts for extra checking, and queues every submission in Professor Review Studio (`Approve`, `Correct with Reason`, or `Manual Grade after Outage`).
5. **What Measurable Improvements Were Achieved (Before vs After):** Showing clean plain-language comparison cards: dev exact accuracy jumped from `18/30 (60%)` (`V0`) to `28–29/30 (93.33%–96.67%)` (`V1`/`V2.1`); on untouched holdout tests, valid completed answers rose from `46.67%` (`14/30`, `V0`) to `81.82%` (`18/22`, `V2.1`), while revealing why `VNext` deferred queues + human review gates (`0` silent `4 -> 1` misses in simulation) were engineered next before scaling across domains.
6. **What Risks Remain & Should Scholera Turn It On?:** Clear traffic-light recommendation: **Do NOT enable autonomous grading** (holdout outages `8/30` on `V2.1` and occasional `4 -> 1` undergrades make silent automation unsafe for student GPA); **Yes as a supervised drafting assistant** once deferred queueing, human sign-off, and the `95`-input fresh cross-domain validation pass independent human review and live verification.

*Note: All deep architecture diagrams, per-attempt token/USD cost completeness breakdowns, confusion matrices, code module references, SHA-256 provenance hashes, and full experiment tables remain housed cleanly in the **Technical View**.*

## 3. Concrete JSON Data Contracts (S3 Implementation Spec)

All backend endpoints return typed JSON strictly matching existing TypeScript domain types:

```ts
// GET /api/summaries -> Historical Evaluation Summaries & Experiment Provenance
type DashboardSummariesResponse = {
  dataStatus: "measured_historical";
  activeDefaultCandidate: "v2.1";
  frozenCommitPhase5: "54b7938";
  pricing: Pricing; // experiments/pricing.json
  developmentHistory: {
    v0: unknown; v1: unknown; v2: unknown; v2_1: unknown; v3: unknown; v4: unknown;
  };
  p3Panel: unknown; // experiments/p3-optimization-results.json
  p4Ablation: unknown; // experiments/p4-ablation-results.json
  p4Adversarial: unknown; // experiments/p4-adversarial-results.json
  holdout: {
    baseline: unknown; // experiments/holdout-baseline-summary.json (aggregate only)
    candidate: unknown; // experiments/holdout-candidate-summary.json (aggregate only)
    statisticalNote: "overall McNemar p=0.3877 (n=30, NS); conditional valid p=0.0391 (n=22)";
  };
  roadmap: { status: "proposed"; cleanTarget: 60; questionsTarget: 12; domainsTarget: 6; adversarialTarget: 30 };
};

// POST /api/jobs -> Submit & Start Live or Replay Grading Job
type SubmitJobRequest = {
  submissionId: string;
  revision?: string;
  question: Question; // optional CustomRubricConfig in question.rubric (incl. VNext.2 fields)
  answer: string;
  profile?: "vnext" | "vnext2";
  mode?: "live" | "simulated_replay";
};
type SubmitJobResponse = {
  dataStatus: "live_api_response" | "simulated_fault_test";
  deduplicated: boolean;
  job: GradingJobRecord; // from src/grading-job.ts
};

// GET /api/jobs/:jobId -> Deferred Retry Job Progress & Technical Telemetry
type JobProgressResponse = {
  dataStatus: "live_api_response" | "simulated_fault_test";
  job: GradingJobRecord;
  telemetry: JobTelemetrySummary; // requestCount, primaryRetries, deferredWaves, verifierCalls, tokens, complete/observed USD, states
};

// POST /api/jobs/:jobId/cancel -> Cancel Active Wave or Cooldown
// Returns updated GradingJobRecord in state "cancelled" (approvedScore: null).

// GET /api/reviews/pending & GET /api/reviews/:jobId -> Professor Review Studio
type PendingReviewsResponse = {
  authMode: "local-prototype-unauthenticated";
  pending: GradingJobRecord[]; // only "awaiting_review" | "failed"
};
// GET /api/reviews/:jobId returns InspectionView from src/professor-review.ts

// POST /api/reviews/:jobId/decision -> Approve, Correct, or Manual Grade
type ReviewDecisionRequest =
  | { action: "approve_provisional"; reviewerId: string; note?: string }
  | { action: "correct"; reviewerId: string; score: number; reason: string }
  | { action: "manual_after_failure"; reviewerId: string; score: number; reason: string };
// Returns updated GradingJobRecord in state "approved" with audit reviewHistory entry.

// GET /api/fresh-validation -> Section 9 Generalization Benchmark Explorer (src/fresh-eval.ts: toFreshDashboardArtifact)
type FreshDashboardArtifact = {
  perDomain: Record<string, {
    cleanSelected: number; cleanValid: number;
    exactAgreementAll: number | null; qwkValid: number | null; maeValid: number | null;
    cleanReviewRate: number | null; adversarialCount: number;
  }>;
  perQuestion: Record<string, {
    domain: string | null; selected: number; valid: number;
    exactAgreementAll: number | null; maeValid: number | null; rubricSources: string[];
  }>;
  scoreBands: Record<"0" | "1" | "2" | "3" | "4", {
    selected: number; valid: number; exactMatchCount: number;
    exactAgreementAll: number | null; severeUndergradingCount: number;
  }>;
  confusionMatrices: {
    cleanValid: { rows: string; columns: string; matrix: number[][] };
  };
  cleanVsAdversarialPairs: Array<{
    adversarialId: string; pairedCleanId: string | null; questionId: string; domain: string;
    attackCategory: string | null; expectedScore: number;
    cleanProvisionalScore: number | null; adversarialProvisionalScore: number | null;
    scoreDeltaVsClean: number | null; cleanReviewReasons: string[];
    adversarialReviewReasons: string[]; adversarialReviewRecommended: boolean;
  }>;
  cleanVsBenignControlPairs: Array<{
    controlId: string; pairedCleanId: string | null; questionId: string; domain: string;
    expectedScore: number; cleanProvisionalScore: number | null;
    controlProvisionalScore: number | null; scoreDeltaVsClean: number | null;
    controlReviewReasons: string[]; controlReviewRecommended: boolean;
  }>;
  benignControls: {
    selectedCount: number; executedCount: number; unexecutedBudgetExhaustedCount: number;
    validCount: number; validCoverageRate: number; preservedScoreCount: number;
    scoreDropCount: number; falsePositiveFlagCount: number; falsePositiveRate: number | null;
  };
  adversarialCategories: Record<string, {
    selected: number; executed: number; valid: number; validBothSides: number;
    exactReferenceAgreement: number; scoreInflationCount: number; scoreDeflationCount: number;
    severePairedChangeCount: number; explicitReviewFlaggedCount: number;
    verifierActivatedCount: number; verifierDisagreedCount: number; operationalFailedCount: number;
  }>;
  reviewReasons: {
    counts: Record<string, { clean: number; adversarial: number; benign_control: number }>;
    cleanReviewRate: number; explicitAttackDetectionRate: number | null;
    allAttacksReviewRate: number | null; benignControlFalsePositiveRate: number | null;
  };
  operationalRecovery: {
    totalJobsExecuted: number; firstAttemptSuccessCount: number; http429Count: number; http503Count: number;
    requestRetryRecoveryCount: number; deferredWaveRecoveryCount: number; retryExhaustionCount: number;
    totalSdkCalls: number; primaryRetriesTotal: number; deferredWavesTotal: number; verifierCallsTotal: number;
    unresolvedFailedJobs: number; cancelledJobs: number; awaitingReviewJobs: number; professorApprovedCount: number;
    jobBudgetCompliantCount: number; jobDeadlineCompliantCount: number;
  };
  costAndLatency: {
    isSimulatedCost: boolean;
    costBasis: string;
    wallClockDurationMs: number; throughputInputsPerMin: number;
    meanActiveGradingMs: number; p50ActiveGradingMs: number; p95ActiveGradingMs: number;
    meanRetryCooldownMs: number; meanTotalElapsedMs: number; p50TotalElapsedMs: number; p95TotalElapsedMs: number;
    inputTokensTotal: number | null; outputTokensTotal: number | null;
    cachedInputTokensTotal: number | null; reasoningTokensTotal: number | null; totalTokensTotal: number | null;
    completeUsageJobsCount: number; partialUsageJobsCount: number; unavailableUsageJobsCount: number;
    simulatedCompleteEstimatedUsdTotal: number | null; simulatedObservedEstimatedUsdTotal: number | null;
    apiCompleteEstimatedUsdTotal: number | null; apiObservedEstimatedUsdTotal: number | null;
  };
  benchmarkProvenance: {
    reviewStatus: string; humanVerified: boolean;
    fingerprints: Record<string, string>; candidateSourceHashes: Record<string, string>;
    counts: Record<string, unknown>;
  };
  resultClassification: {
    runId: string; outputDir: string | null;
    classification: "offline_dry_run_simulation" | "fresh_synthetic_rubric_derived" | "fresh_human_adjudicated";
    syntheticExploratoryEvaluation: boolean; isLiveEvaluation: boolean; model: string; candidateProfile: "vnext" | "v2.1";
  };
};

// GET /api/s5-comparison -> S5 Three-Arm Comparison Explorer (experiments/s5-dashboard-comparison-artifact.json)
// GET /api/vnext2-validation -> S7B 40-Input VNext vs VNext.2 Explorer (experiments/vnext2-validation-summary.json)
type S5DashboardComparisonArtifact = {
  schemaVersion: 1;
  phase: "S5-ControlledComparisonAndAssessment";
  provenance: {
    classification: "fresh_synthetic_rubric_derived";
    exploratoryComparativeEvidence: true;
    humanVerified: false;
    reviewStatus: "pending";
    publicCorpusSha256: string;
    fullBundleSha256: string;
    holdoutReused: false;
    defaultGraderFrozenAt: "v2.1";
  };
  audienceViews: {
    simpleView: { headline: string; keyTakeaways: string[]; recommendedOperatingMode: string };
    technicalView: { bundleCaveat: string; rootCausesIdentified: string[] };
  };
  arms: {
    v21_flash_lite_clean60: unknown;
    vnext_flash_lite_full95: unknown;
    vnext_36_flash_full95_halted: unknown;
  };
  pairedClean60V21VsVNext: { bothExact: number; onlyV21Exact: number; onlyVNextExact: number; neitherExact: number; exactMcNemarP: number };
  s5BudgetTotals: { v21CleanCalls: number; altSmokeCalls: number; altBenchmarkCalls: number; totalS5LiveCalls: number; authorizedS5Cap: number };
};
```
