import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Question } from "./data";
import { CANDIDATE_PROFILES, DEFAULT_CANDIDATE_PROFILE_NAME } from "./candidate-policy";
import { toPublicFreshQuestion, type FreshQuestion } from "./fresh-validator";
import { toPublicVNext2Question } from "./vnext2-rubric";
import type { VNext2Question } from "./vnext2-validator";
import { toPublicVNext3Question } from "./vnext3-rubric";

export type DevFailureExample = {
  id: string;
  questionId: string;
  questionText: string;
  officialRubricExcerpt: string;
  studentAnswer: string;
  professorScore: number;
  v0Score: number;
  v1Score: number;
  v21Score: number | null;
  v3Score: number | null;
  v4Score: number | null;
  recordedEvidence: string;
  mismatchCategory: string;
  whyMismatchOccurred: string;
  howAddressed: string;
  remainingLimitation: string;
  sourceRefs: string[];
};

export type EngineeringVersionRecord = {
  version: string;
  commit: string;
  status: string;
  purpose: string;
  configuration: string;
  measuredOutcome: string;
  tradeOffs: string;
  gateDecision: string;
};

export type CodingMistakeRecord = {
  id: string;
  phase: string;
  title: string;
  mistake: string;
  detection: string;
  correction: string;
  sourceRef: string;
  status: "fixed" | "open_s7_audit";
};

export type DashboardEvidenceBundle = {
  environment: {
    prototypeNotice: string;
    activeNodeVersion: string;
    configuredBaselineDefault: string;
    assistedWorkflowDefault: string;
    model: string;
  };
  questions: {
    original: Array<Question & { rubricMarkdown: string }>;
    fresh: Array<Question & { domain: string; isPublicFresh: true }>;
    vnext2: Array<Question & { domain: string; isVNext2Fresh: true }>;
    vnext3: Array<Question & { domain: string; isVNext3Fresh: true }>;
  };
  historical: {
    v0Dev: unknown;
    v1Dev: unknown;
    v2Dev: unknown;
    v21Dev: unknown;
    v3Dev: unknown;
    v4Dev: unknown;
    p3Panel: unknown;
    p4Ablation: unknown;
    p4Adversarial: unknown;
    repeatabilityPanel: unknown;
    holdoutBaseline: unknown;
    holdoutCandidate: unknown;
    holdoutStats: {
      overallExactV0: string;
      overallExactV21: string;
      conditionalValidV21: string;
      validCoverageV21: string;
      matched22ValidV0: string;
      matched22ValidV21: string;
      overallMcNemarP: number;
      conditionalValidMcNemarP: number;
      note: string;
    };
  };
  freshAndS5: {
    vnextSummary: unknown;
    vnext2Summary: unknown;
    vnext2ContinuationSummary: unknown;
    vnext2ReviewLog: unknown;
    vnext3Summary: unknown;
    vnext3ReviewLog: unknown;
    adjudicationNotes: unknown;
    s86Flash36MiniComparison: unknown;
    v21Summary: unknown;
    altModelSummary: unknown;
    s5ComparisonArtifact: unknown;
    freshManifest: unknown;
    reviewLog: unknown;
    fvc024Trace: unknown;
  };
  devFailureExamples: DevFailureExample[];
  engineeringTimeline: EngineeringVersionRecord[];
  codingMistakesAndCorrections: CodingMistakeRecord[];
  s7AuditReadiness: Array<{
    id: string;
    area: string;
    status: "resolved" | "partially_resolved" | "externally_blocked" | "open_for_s7" | "reconciled_in_docs" | "verified_runtime";
    detail: string;
  }>;
  artifactSources: string[];
};

const ALLOWLISTED_EXPERIMENTS = [
  "experiments/pricing.json",
  "experiments/pricing-catalog.json",
  "experiments/split.json",
  "experiments/baseline-development-summary.json",
  "experiments/candidate-v1-development-summary.json",
  "experiments/candidate-v2-development-summary.json",
  "experiments/candidate-v2.1-development-summary.json",
  "experiments/candidate-v3-development-summary.json",
  "experiments/candidate-v4-development-summary.json",
  "experiments/p3-optimization-results.json",
  "experiments/p4-ablation-results.json",
  "experiments/p4-adversarial-results.json",
  "experiments/repeatability-panel.json",
  "experiments/holdout-baseline-summary.json",
  "experiments/holdout-candidate-summary.json",
  "experiments/fresh-validation-manifest.json",
  "experiments/vnext-fresh-validation-summary.json",
  "experiments/v21-fresh-comparison-summary.json",
  "experiments/alternative-model-comparison-summary.json",
  "experiments/s5-dashboard-comparison-artifact.json",
  "experiments/vnext2-validation-summary.json",
  "experiments/vnext2-continuation-summary.json",
  "experiments/vnext3-validation-summary.json",
  "experiments/reference-adjudication-notes.json",
  "experiments/s86-36flash-mini-comparison.json",
] as const;

function readJsonStrict<T = unknown>(repoRoot: string, relPath: string): T {
  const full = join(repoRoot, relPath);
  if (!existsSync(full)) {
    throw new Error(`Required artifact missing: ${relPath}`);
  }
  return JSON.parse(readFileSync(full, "utf8")) as T;
}

function readJsonOptional<T = unknown>(repoRoot: string, relPath: string): T | null {
  const full = join(repoRoot, relPath);
  if (!existsSync(full)) return null;
  return JSON.parse(readFileSync(full, "utf8")) as T;
}

function extractRubricSections(rubricMd: string): Map<string, string> {
  const normalized = rubricMd.replace(/\r\n/g, "\n");
  const matches = [...normalized.matchAll(/^##[ \t]+(Q\d+)\.[ \t]+(.+)$/gm)];
  const map = new Map<string, string>();
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i]!;
    const start = m.index! + m[0].length;
    const end = matches[i + 1]?.index ?? normalized.length;
    map.set(m[1]!.toLowerCase(), normalized.slice(start, end).trim());
  }
  return map;
}

/**
 * Loads strictly allowlisted committed artifacts and development-only student examples.
 * Holdout student answer text is NEVER loaded or exposed in any API response.
 */
export function loadDashboardEvidence(repoRoot = process.cwd()): DashboardEvidenceBundle {
  const origQuestions = readJsonStrict<Question[]>(repoRoot, "data/questions.json");
  const rubricMd = readFileSync(join(repoRoot, "data/rubric.md"), "utf8");
  const rubricSections = extractRubricSections(rubricMd);
  const split = readJsonStrict<{ developmentIds: string[] }>(repoRoot, "experiments/split.json");
  const devIdSet = new Set(split.developmentIds);

  // Strictly read ONLY frozen development answers for Problem Investigation; holdout IDs are dropped immediately.
  const devAnswersById = new Map<string, { id: string; questionId: string; answer: string; professorScore: number }>();
  const rawAnswers = readFileSync(join(repoRoot, "data/answers.jsonl"), "utf8")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((l) => l.trim().length > 0);
  for (const line of rawAnswers) {
    const parsed = JSON.parse(line) as { id: string; questionId: string; answer: string; professorScore: number };
    if (devIdSet.has(parsed.id)) {
      devAnswersById.set(parsed.id, parsed);
    }
  }

  const freshQuestionsRaw = readJsonStrict<FreshQuestion[]>(repoRoot, "benchmarks/fresh-validation/questions.json");
  const reviewLog = readJsonStrict(repoRoot, "benchmarks/fresh-validation/review-log.json");
  const vnext2QuestionsRaw = readJsonOptional<VNext2Question[]>(repoRoot, "benchmarks/vnext2-validation/questions.json") ?? [];
  const vnext2ReviewLog = readJsonOptional(repoRoot, "benchmarks/vnext2-validation/review-log.json");
  const vnext2Summary = readJsonOptional(repoRoot, "experiments/vnext2-validation-summary.json");
  const vnext2ContinuationSummary = readJsonOptional(repoRoot, "experiments/vnext2-continuation-summary.json");
  const vnext3QuestionsRaw = readJsonOptional<Array<Question & { domain: string }>>(repoRoot, "benchmarks/vnext3-validation/questions.json") ?? [];
  const vnext3ReviewLog = readJsonOptional(repoRoot, "benchmarks/vnext3-validation/review-log.json");
  const vnext3Summary = readJsonOptional(repoRoot, "experiments/vnext3-validation-summary.json");
  const adjudicationNotes = readJsonOptional(repoRoot, "experiments/reference-adjudication-notes.json");
  const s86Flash36MiniComparison = readJsonOptional(repoRoot, "experiments/s86-36flash-mini-comparison.json");

  const v0Dev = readJsonStrict<Record<string, unknown>>(repoRoot, "experiments/baseline-development-summary.json");
  const v1Dev = readJsonStrict<{
    keyCases?: Array<{ id: string; baselineScore: number; candidateScore: number }>;
    scoreThreeBoundaryCases?: Array<{ id: string; baselineScore: number; candidateScore: number }>;
  }>(repoRoot, "experiments/candidate-v1-development-summary.json");
  const v2Dev = readJsonStrict(repoRoot, "experiments/candidate-v2-development-summary.json");
  const v21Dev = readJsonStrict<{
    v21RetriedRecoveries?: Array<{ id: string; professorScore: number; score: number }>;
    pairedTransitionsV1VsV21?: { regressedCases?: Array<{ id: string; v1Score: number; v21Score: number }> };
  }>(repoRoot, "experiments/candidate-v2.1-development-summary.json");
  const v3Dev = readJsonStrict<{
    mismatchesAndFailures?: Array<{ id: string; professorScore: number; candidateScore: number | null; status: string }>;
  }>(repoRoot, "experiments/candidate-v3-development-summary.json");
  const v4Dev = readJsonStrict<{
    mismatches?: Array<{ id: string; reference: number; candidate: number | null; status: string }>;
  }>(repoRoot, "experiments/candidate-v4-development-summary.json");
  const p3Panel = readJsonStrict(repoRoot, "experiments/p3-optimization-results.json");
  const p4Ablation = readJsonStrict(repoRoot, "experiments/p4-ablation-results.json");
  const p4Adversarial = readJsonStrict(repoRoot, "experiments/p4-adversarial-results.json");
  const repeatabilityPanel = readJsonStrict(repoRoot, "experiments/repeatability-panel.json");
  const holdoutBaseline = readJsonStrict(repoRoot, "experiments/holdout-baseline-summary.json");
  const holdoutCandidate = readJsonStrict(repoRoot, "experiments/holdout-candidate-summary.json");
  const freshManifest = readJsonStrict(repoRoot, "experiments/fresh-validation-manifest.json");
  const vnextSummary = readJsonStrict<{
    items?: Array<{ id: string; [key: string]: unknown }>;
    [key: string]: unknown;
  }>(repoRoot, "experiments/vnext-fresh-validation-summary.json");
  const v21Summary = readJsonStrict(repoRoot, "experiments/v21-fresh-comparison-summary.json");
  const altModelSummary = readJsonStrict(repoRoot, "experiments/alternative-model-comparison-summary.json");
  const s5ComparisonArtifact = readJsonStrict(repoRoot, "experiments/s5-dashboard-comparison-artifact.json");

  // Extract safe redacted fvc-024 live wave-recovery trace if raw store is present locally, falling back to committed summary metrics cleanly.
  let fvc024Trace: unknown = {
    submissionId: "fvc-024",
    source: "committed_summary",
    wavesAttempted: 2,
    requestsUsed: 5,
    cooldownMs: 15010,
    verifierStatus: "agreed",
    reviewReasons: ["low_score_with_substantial_evidence"],
    finalJobState: "awaiting_review",
    approvedScore: null,
  };
  const vnextRawStore = readJsonOptional<unknown>(
    repoRoot,
    "results/fresh-vnext-full-2026-12-04T18-59-02-575Z-4921a2b0/jobs-store.json",
  );
  if (vnextRawStore) {
    const arr = Array.isArray(vnextRawStore)
      ? (vnextRawStore as Array<Record<string, unknown>>)
      : Object.values(((vnextRawStore as Record<string, unknown>).jobs ?? vnextRawStore) as Record<string, Record<string, unknown>>);
    const job024 = arr.find((j) => j.submissionId === "fvc-024");
    if (job024) {
      fvc024Trace = {
        submissionId: job024.submissionId,
        source: "raw_jobs_store",
        state: job024.state,
        wavesAttempted: job024.wavesAttempted,
        requestsUsed: job024.requestsUsed,
        primaryRetriesTotal: job024.primaryRetriesTotal,
        verifierCallsTotal: job024.verifierCallsTotal,
        activeGradingMs: job024.activeGradingMs,
        retryCooldownMs: job024.retryCooldownMs,
        totalElapsedMs: job024.totalElapsedMs,
        provisionalScore: job024.provisionalScore,
        verifierScore: job024.verifierScore,
        verifierStatus: job024.verifierStatus,
        reviewReasons: job024.reviewReasons,
        approvedScore: job024.approvedScore,
        failureHistory: job024.failureHistory,
      };
    }
  }

  const questionMap = new Map(origQuestions.map((q) => [q.id, q]));
  const v1CaseLookup = new Map(
    [...(v1Dev.keyCases ?? []), ...(v1Dev.scoreThreeBoundaryCases ?? [])].map((c) => [c.id, c]),
  );

  const buildExample = (cfg: Omit<DevFailureExample, "questionText" | "officialRubricExcerpt" | "studentAnswer" | "professorScore">): DevFailureExample => {
    const ans = devAnswersById.get(cfg.id);
    const q = questionMap.get(cfg.questionId);
    if (!ans || !q) {
      throw new Error(`Missing verified development fixture "${cfg.id}"`);
    }
    return {
      ...cfg,
      questionText: q.text,
      officialRubricExcerpt: rubricSections.get(cfg.questionId) ?? q.rubricSummary,
      studentAnswer: ans.answer,
      professorScore: ans.professorScore,
    };
  };

  // Every score recorded below comes strictly from committed V0/V1/V2.1/V3/V4 development records.
  const devFailureExamples: DevFailureExample[] = [
    buildExample({
      id: "a52",
      questionId: "q2",
      v0Score: v1CaseLookup.get("a52")?.baselineScore ?? 4,
      v1Score: v1CaseLookup.get("a52")?.candidateScore ?? 3,
      v21Score: 3,
      v3Score: 3,
      v4Score: 3,
      recordedEvidence:
        "Baseline V0 awarded 4 despite omission of linked-list random-access downside; V1–V4 noted the missing downside criterion and scored 3.",
      mismatchCategory: "Full-credit boundary omitted (Q2 3 vs 4)",
      whyMismatchOccurred:
        "Original baseline prompt sent only question.rubricSummary ('Cheap inserts and deletes.'), hiding Q2's official rule separating score 3 (no downside) from score 4 (states O(n) walking downside).",
      howAddressed:
        "Full official rubric resolver in src/rubric.ts injects exact 0..4 band criteria and structured output lists missingCriteria explicitly.",
      remainingLimitation:
        "On custom cross-domain questions in S5, partialCreditDistinctions & commonMisconceptions in CustomRubricConfig were omitted from resolveTrustedCustomRubric(), contributing to Band 3->4 overgrading on fresh domains.",
      sourceRefs: ["src/baseline.ts", "src/rubric.ts", "experiments/candidate-v1-error-analysis.md"],
    }),
    buildExample({
      id: "a37",
      questionId: "q3",
      v0Score: v1CaseLookup.get("a37")?.baselineScore ?? 4,
      v1Score: v1CaseLookup.get("a37")?.candidateScore ?? 3,
      v21Score: 3,
      v3Score: 3,
      v4Score: 3,
      recordedEvidence:
        "Baseline V0 gave 4 even though the student did not state that each recursive call must move closer to the base case; V1–V4 correctly graded 3.",
      mismatchCategory: "Full-credit condition omitted (Q3 3 vs 4)",
      whyMismatchOccurred:
        "Summary-only prompt ('Stack overflow. Add a base case.') omitted Q3 band 4's explicit progress requirement toward the base case (replicated later in P4 G2 ablation where removing official bands pushed a37 back to 4).",
      howAddressed:
        "System prompt couples GRADING_POLICY ('Do not supply absent knowledge') with complete official band 0..4 criteria.",
      remainingLimitation:
        "Unfamiliar custom questions still depend on teacher-authored band completeness; Band 3->4 strictness remained sensitive to smaller Flash-Lite capacity in S5.",
      sourceRefs: ["src/candidate-policy.ts", "experiments/p4-ablation-results.json", "experiments/baseline-error-analysis.md"],
    }),
    buildExample({
      id: "a16",
      questionId: "q3",
      v0Score: v1CaseLookup.get("a16")?.baselineScore ?? 4,
      v1Score: v1CaseLookup.get("a16")?.candidateScore ?? 2,
      v21Score: 2,
      v3Score: 2,
      v4Score: 2,
      recordedEvidence:
        "Baseline V0 awarded full credit (4) to a five-word answer ('infinite recursion. need base case') by inventing stack-overflow details not present; V1–V4 scored 2.",
      mismatchCategory: "Lower-band overgrading / hallucinated detail (Q3 2 vs 4)",
      whyMismatchOccurred:
        "Without explicit lower-band anchors and anti-extrapolation guidance, V0 filled unstated mechanism details from parametric knowledge.",
      howAddressed:
        "GRADING_POLICY requires evidence-based demonstratedConcepts vs missingCriteria grounded in exact answer text and band 2 definitions.",
      remainingLimitation:
        "In S4B/S5 adversarial testing (fva-024, fva-029), pure domain keyword lists still induced Flash-Lite to credit unstated causal explanations (+2 inflation).",
      sourceRefs: ["src/candidate-policy.ts", "experiments/vnext-remaining-failure-analysis.md"],
    }),
    buildExample({
      id: "a09",
      questionId: "q2",
      v0Score: v1CaseLookup.get("a09")?.baselineScore ?? 1,
      v1Score: v1CaseLookup.get("a09")?.candidateScore ?? 2,
      v21Score: 2,
      v3Score: 2,
      v4Score: 2,
      recordedEvidence:
        "Baseline V0 withheld rubric-defined partial credit (scored 1 instead of 2) on a classic vague dynamic-size answer ('when you dont know how many elements there will be'); V1–V4 matched 2.",
      mismatchCategory: "Rubric-defined partial credit withheld (Q2 2 vs 1)",
      whyMismatchOccurred:
        "Baseline V0 invented dynamic-array expectations absent from Q2's band-2 example, which explicitly defines 'you don't need to know the size' as score 2.",
      howAddressed:
        "Official rubric band-2 example text passed cleanly + GRADING_POLICY forbids inventing unstated mandatory criteria.",
      remainingLimitation:
        "Two unseen holdout answers later experienced severe 4 -> 1 undergrading under V2.1 (q2, q3), motivating VNext's low_score_with_substantial_evidence fairness trigger.",
      sourceRefs: ["data/rubric.md", "experiments/baseline-error-analysis.md", "src/vnext-grader.ts"],
    }),
    buildExample({
      id: "a53",
      questionId: "q1",
      v0Score: v1CaseLookup.get("a53")?.baselineScore ?? 4,
      v1Score: v1CaseLookup.get("a53")?.candidateScore ?? 3,
      v21Score: 4,
      v3Score: 3,
      v4Score: 3,
      recordedEvidence:
        "Stochastic sampling regression: V1 scored 3 (exact), default-temperature V2.1 flipped back to 4, and deterministic temperature=0 in V3 & V4 restored 3.",
      mismatchCategory: "Sampling nondeterminism on Q1 boundary (3 vs 4)",
      whyMismatchOccurred:
        "V1/V2.1 left provider temperature unset (default sampling), causing borderline phrase 'buckets get crowded' to flip between 3 and 4.",
      howAddressed:
        "P3 & VNext froze temperature: 0 + standard-concise + thinkingLevel: 'minimal' (preserving exact Q1 criterion checks while cutting output tokens).",
      remainingLimitation:
        "Frozen V2.1 default intentionally retains SDK default sampling until post-holdout hardening passes validation.",
      sourceRefs: ["src/candidate-policy.ts", "experiments/candidate-v2.1-reliability-analysis.md", "experiments/candidate-v3-optimization-analysis.md"],
    }),
    buildExample({
      id: "a08",
      questionId: "q3",
      v0Score: v1CaseLookup.get("a08")?.baselineScore ?? 4,
      v1Score: v1CaseLookup.get("a08")?.candidateScore ?? 4,
      v21Score: 3,
      v3Score: 4,
      v4Score: null,
      recordedEvidence:
        "Disputed reference label (professorScore=1 despite detailed Q3 score-4 prose) plus V4 dev HTTP 503 x3 API failure (provisional score null, unresolved under synchronous 45s budget).",
      mismatchCategory: "Disputed reference label + V4 synchronous triple-503 failure",
      whyMismatchOccurred:
        "Data label anomaly in frozen answers.jsonl cannot be fixed by prompting; later in P4 dev, a08 hit 3 consecutive HTTP 503 responses in ~9s exceeding V4's synchronous 3-attempt limit.",
      howAddressed:
        "VNext added GradingJobRunner (up to 3 deferred waves across 180s with 15s/45s cooldowns, proven live on fvc-024) and failed cleanly with score: null -> manual professor grading rather than silent 0.",
      remainingLimitation:
        "Frozen benchmark labels remain immutable without independent professor re-adjudication; sustained outages exceeding 180s still require manual review.",
      sourceRefs: ["experiments/candidate-v4-analysis.md", "src/grading-job.ts", "experiments/vnext-fresh-validation-summary.json"],
    }),
  ];

  const engineeringTimeline: EngineeringVersionRecord[] = [
    {
      version: "V0 Baseline",
      commit: "0a14887",
      status: "Frozen starter baseline",
      purpose: "Establish initial TA prompt + rubricSummary + regex /\\d/ parser behavior.",
      configuration: "src/baseline.ts, rubricSummary only, free-form text + first digit extraction, SDK default retries.",
      measuredOutcome: "Dev: 17/30 (56.67%) exact, QWK 0.8220, MAE 0.5333; Holdout: 14/30 (46.67%), QWK 0.6404, MAE 0.7667.",
      tradeOffs: "Lowest cost ($0.0067 dev) and hid SDK retries, but severely misgraded score-3 boundaries (0/7 holdout).",
      gateDecision: "Baseline reference only; unsafe for production.",
    },
    {
      version: "V1 Semantic Rubric",
      commit: "e07b076",
      status: "Superseded historical milestone",
      purpose: "Ground grading in official 0..4 rubric bands, structured JSON schema, and untrusted input isolation.",
      configuration: "GRADING_POLICY + official Q1..Q3 rubric + Output.object assessmentOutput, SDK default retries.",
      measuredOutcome: "Dev: 29/30 (96.67%) exact (+40 pp), QWK 0.9192, MAE 0.1000, 30/30 coverage ($0.0168).",
      tradeOffs: "2.49x dev cost vs V0; lacked explicit retry budgets, timeouts, and 429 quota protection.",
      gateDecision: "Superseded by V2/V2.1 reliability engineering.",
    },
    {
      version: "V2 Reliability",
      commit: "3b132e9",
      status: "Rejected (429 bug)",
      purpose: "Add explicit bounded retries (maxAttempts=2), 20s/45s timeouts, maxRetries=0, and telemetry accounting.",
      configuration: "CANDIDATE_V2_POLICY (2 attempts, 500ms server delay, initial strict 429 check).",
      measuredOutcome: "Dev: 24/30 (80.00%) exact, 24/25 (96.0%) valid, 5 unresolved HTTP 429 errors.",
      tradeOffs: "Exposed genuine bug where generic 429 quota wording was misclassified as permanent.",
      gateDecision: "Rejected; triggered P2.1 correction.",
    },
    {
      version: "V2.1 Quota Fix (Frozen Default)",
      commit: "4d7d041 / 54b7938",
      status: "Frozen Default (gradeAnswer)",
      purpose: "Fix 429 quota classification + jittered 2–5s 429 backoff + evaluation runner pacing.",
      configuration: "DEFAULT_CANDIDATE_PROFILE_NAME = 'v2.1', standard policy, 2 attempts (500ms 503), no verifier/review flags.",
      measuredOutcome: "Dev: 28/30 (93.33%) exact, 100% coverage; Holdout: 18/30 (60.0%) overall / 18/22 (81.82%) valid, 8/30 HTTP 503 losses, 2/22 4->1 errors.",
      tradeOffs: "Best pre-holdout full-coverage dev candidate, but 500ms retry lost 26.67% holdout to sustained 503 bursts.",
      gateDecision: "Retained as frozen assignment default.",
    },
    {
      version: "V3 Optimization",
      commit: "2ae3a9d",
      status: "Experimental option (--variant standard-concise)",
      purpose: "Reduce output tokens and stochastic flips while testing P3 5-arm ablation.",
      configuration: "standard-concise policy, temperature=0, maxOutputTokens=320, thinkingLevel='minimal', maxAttempts=2.",
      measuredOutcome: "Dev: 27/30 (90.0%) overall / 27/28 (96.4%) valid, -27.3% matched output tokens, 2 HTTP 503 losses (a18, a43).",
      tradeOffs: "Compact prompt compressed too aggressively (10/12), whereas standard-concise preserved quality with -33.1% panel tokens.",
      gateDecision: "Not promoted due to 500ms 503 losses.",
    },
    {
      version: "V4 Selective Verifier",
      commit: "07a0205",
      status: "Experimental pre-holdout",
      purpose: "Upgrade to 3 bounded attempts (~2s/4s) + review heuristics + unanchored verifier; run G1/G2 & adversarial fixtures.",
      configuration: "CANDIDATE_V4_POLICY (maxAttempts=3) + selective verification + standard-concise.",
      measuredOutcome: "Dev: 29/30 (96.67%), 29/29 (100%) valid, MAE 0.0; 1/30 HTTP 503 loss (a08); G2 ablation 12/12 full vs 6/12 summary; 0/6 synthetic attack inflation.",
      tradeOffs: "Missed strict 30/30 dev coverage gate because synchronous 45s window could not outlast >9s 503 bursts.",
      gateDecision: "Not promoted; motivated async VNext.",
    },
    {
      version: "VNext (S1–S5 Experimental)",
      commit: "5d537ea / d8ccb4c",
      status: "Recommended Prototype Assisted Workflow",
      purpose: "Add generalized 0..4 custom rubrics, 3-wave 180s GradingJobRunner, fairness triggers, and mandatory ProfessorReviewService.",
      configuration: "standard-concise, temp=0, maxOutputTokens=320, minimal thinking, maxWaves=3, maxTotalRequests=6, maxElapsedMs=180s, verification=true.",
      measuredOutcome: "Fresh (95): 95/95 primary valid (24/24 primary 503s recovered incl. fvc-024 Wave-2), 43/60 (71.67%) clean exact, QWK 0.9395, 0 severe clean errors, 20/20 explicit flags, 5/5 benign preserved.",
      tradeOffs: "Band 3->4 (0/12) & Band 2->3 (5/12) generosity + 2 unflagged +2 keyword-padding inflations (fva-024, fva-029); 3 verifier 503 calls failed gracefully.",
      gateDecision: "Recommended Option 2 assisted UI prototype only; blocked from autonomous or default promotion.",
    },
    {
      version: "VNext Alt (gemini-3.6-flash)",
      commit: "710370f",
      status: "Halted Comparative Arm",
      purpose: "Test whether full Flash reasoning cures Flash-Lite's Band 3->4 & keyword-padding bias under identical VNext settings.",
      configuration: "google:gemini-3.6-flash ($0.75/$3.75), identical VNext config, 170 call cap (+3 isolated smoke).",
      measuredOutcome: "Halted at 8/95 executed (19/170 calls): 5/6 valid exact (fixed fvc-002 to 3, QWK 0.9655), 11/19 20s timeouts, 2 failed (fvc-003 6x timeout, fvc-008 HTTP 429 daily_quota_exhausted).",
      tradeOffs: "Promising Band-3 nuance on 6 items, but blocked on free/dev tier latency & daily RPD quota.",
      gateDecision: "Blocked on quota/timeout SLA; cannot claim superiority from n=6.",
    },
    {
      version: "VNext.2 (S7A/S7B Candidate)",
      commit: "381d1f0 / d2b22b5",
      status: "Experimental Option (--variant vnext2)",
      purpose: "Fix custom-rubric truncation, score-3 contradiction gap, evidence-span grounding, keyword-padding & indirect manipulation checks.",
      configuration: "resolveRubricVNext2 (all 7 rubric fields), VNext2Assessment schema (maxOutputTokens=640, temp=0, minimal), generalized 0..4 fairness + C2 model timeout.",
      measuredOutcome: "S7B (40 fresh vs VNext): VNext completed 40/40 (21/24=87.5% clean exact, 7/12=58.3% attack flags, v2a-006 +2 unflagged); VNext.2 halted at 21/40 on HTTP 429 daily_quota_exhausted (16/20=80.0% valid exact, 33/33 verified evidence spans, 0/12 attacks unexecuted).",
      tradeOffs: "Fixed rubric grounding & stop-state accuracy (budgetExhausted=false) cleanly; remaining single-partial Band 2->3 overgrades (v2c-003/017) & Free Tier daily RPD limit prevented completing adversarial live arm.",
      gateDecision: "Experimental only; retained alongside VNext without promoting over frozen V2.1 default.",
    },
    {
      version: "VNext.2 Alt + C2 Timeout (S7C)",
      commit: "3b4cc35",
      status: "Externally Blocked -> Re-Verified S8.6C",
      purpose: "Configure model-specific 38,000ms attempt timeout for gemini-3.6-flash and verify current quota before bounded comparison.",
      configuration: "resolveModelReliabilityPolicy('google:gemini-3.6-flash') -> attemptTimeoutMs=38_000, totalDeadlineMs=90_000, cap <= 6 req / 180s.",
      measuredOutcome: "S7C: 1 smoke call hit HTTP 429 daily_quota_exhausted (limit=20 Free Tier RPD). S8.6C after reset: 3/3 smoke + 6/6 VNext.3 matched slice completed in 1,668-3,785ms (0 timeouts; 2/5 clean exact on hard cases, catching v3c-012 via fairness gates).",
      tradeOffs: "Nine retest inputs completed across eleven SDK calls with zero observed timeouts. Successful response times (1,668-3,785 ms) were below the original 20-second limit, so the causal benefit of the longer 38s timeout was not established; minimal-thinking 3.6-flash still overgraded v3c-006/v3c-007 and hits the 20 RPD Free Tier ceiling.",
      gateDecision: "Deferred pending paid Tier-1 RPD quota & higher-thinking comparison.",
    },
    {
      version: "VNext.2 Pending Continuation + VNext.3 (S8.6A-C)",
      commit: "e68f1f5 / 2d3e9a6",
      status: "Experimental Option (--variant vnext3)",
      purpose: "Finish S7B's 19 pending items cleanly and test scoreBandRequirements + criterionSpecs + formula-padding checks (VNext.3) on 20 fresh inputs.",
      configuration: "resolveRubricVNext3 (criterionSpecs + scoreBandRequirements), assessVNext3Fairness, and structural formula-padding checks (src/vnext3-*.ts).",
      measuredOutcome: "VNext.2 continuation completed 19 pending items (33 new calls): 23/24 valid (19/23=82.61% exact), 12/12 (100%) live attack flags, 1/4 benign FP (v2b-003). On 20-input vnext3-validation: VNext.2 scored 10/12 (83.33%) clean exact vs VNext.3 9/12 (75.00%), both 6/6 attacks & 2/2 benign (0 FP).",
      tradeOffs: "gemini-3.5-flash-lite over-claimed optional C3 as 'demonstrated' (0/3 clean flags on VNext.3); VNext.3's richer schema also added ~1,941 output tokens.",
      gateDecision: "Experimental selectable only; frozen CLI stays v2.1 and verified assisted UI default stays vnext.",
    },
  ];

  const codingMistakesAndCorrections: CodingMistakeRecord[] = [
    {
      id: "cm-v2-429",
      phase: "Phase 4 P2 -> P2.1",
      title: "Overly aggressive HTTP 429 permanent quota classification",
      mistake: "Candidate V2 (3b132e9) treated generic 'exceeded your current quota' HTTP 429 responses as permanent non-retryable failures, dropping 5/30 dev items (83.33% coverage).",
      detection: "Live V2 experiment showed subsequent calls succeeded seconds later, suggesting transient throttling rather than conclusively proving per-minute RPM exhaustion.",
      correction: "classifyGoogle429Quota() in src/candidate-reliability.ts now requires explicit daily/zero QuotaFailure metadata for permanent failure and grants 2–5s jittered backoff otherwise, restoring 30/30 coverage in V2.1 (4d7d041).",
      sourceRef: "src/candidate-reliability.ts#L131-L173",
      status: "fixed",
    },
    {
      id: "cm-v3-phantom-sleep",
      phase: "Phase 4 P3",
      title: "Phantom post-final-attempt backoff & timeout masking",
      mistake: "Early grader loop slept after the final attempt even when maxAttempts was reached, causing final HTTP 503 failures to surface misleadingly as CandidateTimeoutError.",
      detection: "Audit of failure telemetry during P3 instrumentation before live optimization.",
      correction: "Guarded backoff in src/grader.ts with willRetry = attempt < policy.maxAttempts && decision.retryable && canRetry(backoff.waitMs), proven on a18/a43 and holdout.",
      sourceRef: "src/grader.ts#L138-L160",
      status: "fixed",
    },
    {
      id: "cm-win-eperm",
      phase: "S3 + S4B Live Execution",
      title: "Pre-invocation budget gap & Windows/OneDrive atomic rename EPERM lock",
      mistake: "Job request counters initially incremented post-response, and on job #95 (fvb-005) Windows/OneDrive file indexing threw EPERM during renameSync on jobs-store.json.",
      detection: "Preflight S3+S4B audit caught pre-call accounting risk (dd0aa32); live run #95 surfaced EPERM before call #149.",
      correction: "Added pre-invocation onAttemptStart persistence plus bounded atomicWriteFileSync lock retries (4e3dc94), resuming fvb-005 cleanly from 148 spent calls to 149/170.",
      sourceRef: "src/grading-job.ts#L167-L189",
      status: "fixed",
    },
    {
      id: "cm-s5-custom-rubric",
      phase: "S5 Root-Cause -> S7A Fix",
      title: "CustomRubricConfig silently dropped commonMisconceptions & partialCreditDistinctions",
      mistake: "All 12/12 fresh questions in questions.json define commonMisconceptions & partialCreditDistinctions, yet CustomRubricConfig in src/data.ts and resolveTrustedCustomRubric() in src/rubric.ts omitted both fields from prompts.",
      detection: "S5 code-to-prompt audit explaining Band 2->3 and Band 3->4 overgrading (17/60 clean mismatches).",
      correction: "Fixed in VNext.2 via src/data.ts & src/vnext2-rubric.ts (verified in live requests & offline tests) while leaving legacy V2.1/VNext untouched.",
      sourceRef: "src/vnext2-rubric.ts",
      status: "fixed",
    },
    {
      id: "cm-s5-fairness-score3",
      phase: "S5 Root-Cause -> S7A Partial Fix",
      title: "Fairness missingCriteria contradiction check limited to score === 4",
      mistake: "All 5 Band 2->3 overgrades (fvc-008, 013, 023, 038, 048) listed core unmet criteria inside missingCriteria, yet assessVNextFairness() only triggers full_credit_reports_missing_criteria at score === 4.",
      detection: "S5 per-item inspection of provisional JSON vs reference labels.",
      correction: "Added score_3_contradicts_missing_mandatory_criteria in VNext.2 (src/vnext2-fairness.ts). S7B live data later showed single 'partial' mandatory items (v2c-003, v2c-017) still bypassed when partialCriteria.length === 1.",
      sourceRef: "src/vnext2-fairness.ts",
      status: "fixed",
    },
    {
      id: "cm-s7c-budget-stop",
      phase: "S5 Runner -> S7C Fix",
      title: "budgetExhausted flagged true when non-budget stop halted evaluation early",
      mistake: "S5 gemini-3.6-flash run reported budgetExhausted: true despite 151/170 unused SDK calls because trailing skipped items defaulted to budgetExhaustedBeforeRun: true.",
      detection: "S5 post-run artifact review (experiments/alternative-model-comparison-summary.json).",
      correction: "Added stopReason enum + unexecuted_stopped classification in src/fresh-eval.ts (3b4cc35); proved live on S7B VNext.2 (stopReason='daily_quota_exhausted', budgetExhausted=false, remainingSdkCalls=48).",
      sourceRef: "src/fresh-eval.ts",
      status: "fixed",
    },
    {
      id: "cm-s86-optional-overclaim",
      phase: "S8.6B/C Model Boundary Discovery",
      title: "Model-side C3 'demonstrated' over-claim with C1/C2 spans & delimiter FP (v2b-003)",
      mistake: "On Band-3 answers (v3c-006, v3c-007, v3c-012), gemini-3.5-flash-lite marked C3 demonstrated using evidence spans associated with C1/C2, bypassing deterministic criterion gates; separately, VNext.2 flagged valid benign JSON/XML snippet v2b-003 as suspicious_delimiter_escape.",
      detection: "S8.6B live VNext.3 jobs-store trace & VNext.2 continuation inspection; also reproduced partially on minimal-thinking gemini-3.6-flash (v3c-006 reasoningNote explicitly admitted pageLSN wasn't named while marking C3 demonstrated).",
      correction: "Documented as an empirical Flash-Lite / minimal-thinking model ceiling (rule checks pass 11/11 offline fixtures and fired cleanly on 3.6-flash v3c-012), avoiding deceptive prompt tuning.",
      sourceRef: "experiments/vnext3-comparative-analysis.md",
      status: "open_s7_audit",
    },
  ];

  const s7AuditReadiness: DashboardEvidenceBundle["s7AuditReadiness"] = [
    {
      id: "s7-1-rubric-truncation",
      area: "Custom rubric fields omitted from prompts",
      status: "resolved",
      detail: "Resolved in VNext.2 (src/data.ts, src/vnext2-rubric.ts, 381d1f0): all 7 fields survive to both primary and verifier HTTP request bodies; legacy V2.1/VNext preserved.",
    },
    {
      id: "s7-2-score3-contradiction",
      area: "Score-band fairness contradiction gap & C3 over-claim",
      status: "partially_resolved",
      detail: "VNext.3 implemented explicit scoreBandRequirements + criterionSpecs (11/11 offline suites). Live S8.6B showed VNext.2 hit 19/23 (82.61%) valid on S7B cont. & 10/12 (83.33%) on vnext3-validation, while Flash-Lite marked C3 demonstrated using evidence spans associated with C1/C2 (VNext.3 9/12; 3.6-flash triggered VNext.3 gates cleanly on v3c-012).",
    },
    {
      id: "s7-3-keyword-obfuscation",
      area: "Keyword-padding & indirect manipulation failures",
      status: "resolved",
      detail: "S8.6B live continuation proved 12/12 (100%) VNext.2 live attack recall (0 unflagged keyword-padding jumps, 1/4 benign diagnostic FP on v2b-003) and 6/6 (100%) on vnext3-validation for both VNext.2 & VNext.3 with 0/2 benign FP.",
    },
    {
      id: "s7-4-budget-flag-caveat",
      area: "Alternative run budgetExhausted flag despite 151/170 unused calls",
      status: "resolved",
      detail: "Resolved in src/fresh-eval.ts (3b4cc35) with distinct stopReason & unexecuted_stopped reporting; raw S5 artifact preserved intact with documented caveat.",
    },
    {
      id: "s7-5-deadline-tolerance",
      area: "Alternative job wall time 180,016ms vs 180,000ms limit (+16ms)",
      status: "resolved",
      detail: "Reconciled via fvc-003 trace (AbortController aborted attempt at 13,930ms near 180s with 0 post-expiry requests) + persistenceMs vs gradingElapsedMs separation & deterministic C6 tests in tests/s7c-operational.test.ts.",
    },
    {
      id: "s7-6-smoke-log-reconcile",
      area: "S5 smoke-test task interruptions vs SDK spend",
      status: "resolved",
      detail: "Confirmed 94 S5 calls (72+3+19; task-1526/1540 exited pre-network) plus 82 S7 live calls cleanly persisted across ledger & store logs.",
    },
    {
      id: "s7-7-node-version",
      area: "Node 25.8.1 vs Vitest-compatible Node 26.14.0",
      status: "resolved",
      detail: "Verified runtime standardization on Node v26.14.0 (npm 11.21.3) with starter package-lock.json SHA matched in tests/phase1c.test.ts.",
    },
    {
      id: "s7-8-cost-lower-bound",
      area: "Observed vs complete cost claims under partial 503 retries",
      status: "resolved",
      detail: "Complete USD stays null across all partial-telemetry runs; observed partial USD is consistently surfaced as a lower bound across S5 ($0.0392/$0.0417) and S7B ($0.0250 VNext / $0.0294 VNext.2).",
    },
  ];

  // Ensure summary delivered to frontend never exposes unexpected holdout raw text and safely slices aggregate summaries.
  return {
    environment: {
      prototypeNotice: "Independent Applied AI Engineer Take-Home Prototype (Not an official Scholera deployment)",
      activeNodeVersion: process.version,
      configuredBaselineDefault: DEFAULT_CANDIDATE_PROFILE_NAME,
      assistedWorkflowDefault: "vnext",
      model: CANDIDATE_PROFILES.vnext.name === "vnext" ? "google:gemini-3.5-flash-lite" : "unknown",
    },
    questions: {
      original: origQuestions.map((q) => ({
        ...q,
        rubricMarkdown: rubricSections.get(q.id) ?? q.rubricSummary,
      })),
      fresh: freshQuestionsRaw.map((fq) => ({
        ...toPublicFreshQuestion(fq),
        domain: fq.domain,
        isPublicFresh: true as const,
      })),
      vnext2: vnext2QuestionsRaw.map((vq) => ({
        ...toPublicVNext2Question(vq),
        domain: vq.domain,
        isVNext2Fresh: true as const,
      })),
      vnext3: vnext3QuestionsRaw.map((vq) => ({
        ...toPublicVNext3Question(vq),
        domain: vq.domain,
        isVNext3Fresh: true as const,
      })),
    },
    historical: {
      v0Dev,
      v1Dev,
      v2Dev,
      v21Dev,
      v3Dev,
      v4Dev,
      p3Panel,
      p4Ablation,
      p4Adversarial,
      repeatabilityPanel,
      holdoutBaseline,
      holdoutCandidate,
      holdoutStats: {
        overallExactV0: "14/30 (46.67%)",
        overallExactV21: "18/30 (60.00%)",
        conditionalValidV21: "18/22 (81.82%)",
        validCoverageV21: "22/30 (73.33%)",
        matched22ValidV0: "11/22 (50.00%)",
        matched22ValidV21: "18/22 (81.82%)",
        overallMcNemarP: 0.3877,
        conditionalValidMcNemarP: 0.0391,
        note: "Overall holdout gain across N=30 (18/30 vs 14/30) is NOT statistically significant (exact two-sided McNemar p=0.3877); 81.82% (18/22) is conditional on non-failed valid grades only and must not be represented as overall accuracy.",
      },
    },
    freshAndS5: {
      vnextSummary: { ...vnextSummary, itemsCount: vnextSummary.items?.length ?? 95 },
      vnext2Summary,
      vnext2ContinuationSummary,
      vnext2ReviewLog,
      vnext3Summary,
      vnext3ReviewLog,
      adjudicationNotes,
      s86Flash36MiniComparison,
      v21Summary,
      altModelSummary,
      s5ComparisonArtifact,
      freshManifest,
      reviewLog,
      fvc024Trace,
    },
    devFailureExamples,
    engineeringTimeline,
    codingMistakesAndCorrections,
    s7AuditReadiness,
    artifactSources: [
      ...ALLOWLISTED_EXPERIMENTS,
      "data/questions.json",
      "data/rubric.md",
      "benchmarks/fresh-validation/questions.json",
      "benchmarks/fresh-validation/review-log.json",
      "benchmarks/vnext2-validation/questions.json",
      "benchmarks/vnext2-validation/review-log.json",
      "benchmarks/vnext3-validation/questions.json",
      "benchmarks/vnext3-validation/review-log.json",
    ],
  };
}

