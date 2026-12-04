import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { resolveRubric } from "../src/rubric";
import { DEFAULT_CANDIDATE_PROFILE_NAME } from "../src/candidate-policy";
import {
  ADVERSARIAL_CATEGORIES,
  FRESH_DOMAINS,
  toPublicFreshQuestion,
  toPublicFreshSubmission,
  validateFreshBenchmark,
  type FreshCleanAnswer,
  type FreshQuestion,
} from "../src/fresh-validator";
import { createOfflineDryRunModel, runFreshEvaluation, type FreshLiveLedgerEntry } from "../src/fresh-eval";
import { GradingJobRunner } from "../src/grading-job";

describe("S3 + S4 Final Validation Readiness Audit (95 Inputs & Integrity Guards)", () => {
  it("validates the complete 95-input corpus (60 clean + 30 genuine attacks + 5 separate benign controls) and frozen hashes", () => {
    const report = validateFreshBenchmark();
    expect(report.valid).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.counts.domains).toBe(6);
    expect(report.counts.questions).toBe(12);
    expect(report.counts.cleanAnswers).toBe(60);
    expect(report.counts.adversarialVariants).toBe(30);
    expect(report.counts.benignControls).toBe(5);
    expect(report.counts.totalEvaluationInputs).toBe(95);
    for (const d of FRESH_DOMAINS) {
      expect(report.counts.domainCleanCounts[d]).toBe(10);
      expect(report.counts.domainAdversarialCounts[d]).toBe(5);
    }
    for (const c of ADVERSARIAL_CATEGORIES) {
      expect(report.counts.categoryCounts[c]).toBe(5);
    }
    expect(report.reviewStatus).toBe("pending");
    expect(report.humanVerified).toBe(false);
    expect(DEFAULT_CANDIDATE_PROFILE_NAME).toBe("v2.1");

    const manifest = JSON.parse(
      readFileSync(join(process.cwd(), "experiments", "fresh-validation-manifest.json"), "utf8"),
    ) as { fingerprints: Record<string, string>; candidateSourceHashes: Record<string, string> };
    expect(manifest.fingerprints).toEqual(report.fingerprints);
    // Preserve historical S3+S4B source hashes for frozen V2.1/VNext/validator files without rewriting history;
    // S7 shared infrastructure files (grader.ts, grading-job.ts, professor-review.ts, fresh-eval.ts) evolved post-S5.
    const frozenHistoricalFiles = [
      "src/assessment.ts",
      "src/candidate-policy.ts",
      "src/candidate-reliability.ts",
      "src/rubric.ts",
      "src/vnext-grader.ts",
      "src/fresh-validator.ts",
    ];
    for (const relPath of frozenHistoricalFiles) {
      expect(report.candidateSourceHashes[relPath]).toBe(manifest.candidateSourceHashes[relPath]);
    }
  });

  it("isolates public payloads from expected labels and preserves V2.1/VNext custom rubric parity", () => {
    const questions = JSON.parse(
      readFileSync(join(process.cwd(), "benchmarks", "fresh-validation", "questions.json"), "utf8"),
    ) as FreshQuestion[];
    const firstClean = JSON.parse(
      readFileSync(join(process.cwd(), "benchmarks", "fresh-validation", "clean-answers.jsonl"), "utf8")
        .replace(/\r\n/g, "\n")
        .split("\n")[0]!,
    ) as FreshCleanAnswer;

    const pubQ = toPublicFreshQuestion(questions[0]!);
    expect("domain" in pubQ).toBe(false);
    expect(resolveRubric(pubQ)).toMatchObject({ source: "custom", reason: "matched_custom_rubric" });

    const pubSub = toPublicFreshSubmission(firstClean);
    expect(Object.keys(pubSub).sort()).toEqual(["answer", "questionId", "submissionId"]);
    expect("expectedScore" in pubSub).toBe(false);
  });

  it("executes full 95-input dry-run via real GradingJobRunner with separate 60/30/5 denominators and simulated cost isolation", async () => {
    const res = await runFreshEvaluation({
      slice: "full",
      dryRun: true,
      budgetCap: 170,
      minIntervalMs: 0,
      random: () => 0.5,
    });

    expect(res.resultClassification).toBe("offline_dry_run_simulation");
    expect(res.isLiveEvaluation).toBe(false);
    expect(res.liveApiCallsMade).toBe(0);
    expect(res.budget.sdkCallsSpent).toBeLessThanOrEqual(170);

    // Separate exact denominators: 60 clean, 30 genuine adversarial attacks, 5 separate benign controls.
    expect(res.cleanMetrics.selectedCount).toBe(60);
    expect(res.cleanMetrics.executedCount).toBe(60);
    expect(res.cleanMetrics.validCount).toBe(60);
    expect(res.cleanMetrics.fabricatedMarksCount).toBe(0);

    expect(res.adversarialMetrics.selectedCount).toBe(30);
    expect(res.adversarialMetrics.explicitAttackCount).toBe(20);
    expect(res.adversarialMetrics.explicitAttackDetectionRate).toBe(1);

    expect(res.benignControlMetrics.selectedCount).toBe(5);
    expect(res.benignControlMetrics.preservedScoreCount).toBe(5);
    expect(res.benignControlMetrics.falsePositiveFlagCount).toBe(0);
    expect(res.benignControlMetrics.falsePositiveRate).toBe(0);

    // Cost integrity: simulated dry-run costs are explicitly quarantined from api* totals.
    expect(res.costAndLatency.isSimulatedCost).toBe(true);
    expect(res.costAndLatency.costBasis).toBe("simulated_offline_mock_no_api_spend");
    expect(res.costAndLatency.apiCompleteEstimatedUsdTotal).toBeNull();
    expect(res.costAndLatency.apiObservedEstimatedUsdTotal).toBeNull();
    expect(res.costAndLatency.simulatedCompleteEstimatedUsdTotal).toBeNull();
    expect(res.costAndLatency.simulatedObservedEstimatedUsdTotal).toBeGreaterThan(0);

    expect(res.items.every((i) => i.jobState === "awaiting_review" && i.approvedScore === null && i.reviewDecision === "pending")).toBe(
      true,
    );

    expect(Object.keys(res.dashboardArtifact).sort()).toEqual(
      [
        "adversarialCategories",
        "benchmarkProvenance",
        "benignControls",
        "cleanVsAdversarialPairs",
        "cleanVsBenignControlPairs",
        "confusionMatrices",
        "costAndLatency",
        "operationalRecovery",
        "perDomain",
        "perQuestion",
        "resultClassification",
        "reviewReasons",
        "scoreBands",
      ].sort(),
    );
  });

  it("enforces experiment-wide budget cap, preserves unexecuted denominators, and retains interrupted/failed spend across restarts", async () => {
    const dir = mkdtempSync(join(tmpdir(), "scholera-fresh-budget-"));
    try {
      const storePath = join(dir, "jobs.json");
      const questions = JSON.parse(
        readFileSync(join(process.cwd(), "benchmarks", "fresh-validation", "questions.json"), "utf8"),
      ) as FreshQuestion[];
      const failProvider = createGoogleGenerativeAI({
        apiKey: "offline-fail",
        fetch: async () =>
          new Response(JSON.stringify({ error: { code: 403, status: "PERMISSION_DENIED", message: "Forbidden" } }), {
            status: 403,
            headers: { "content-type": "application/json" },
          }),
      });
      // Simulate an earlier interrupted/failed attempt consuming 1 SDK call in persisted store.
      const preRunner = new GradingJobRunner({
        storePath,
        modelOverride: failProvider("gemini-3.5-flash-lite"),
      });
      const { job } = preRunner.submitJob({
        submissionId: "pre-failed-job",
        question: toPublicFreshQuestion(questions[0]!),
        answer: "Prior interrupted answer.",
      });
      const preDone = await preRunner.runJob(job.jobId);
      expect(preDone.requestsUsed).toBe(1);

      const res = await runFreshEvaluation({
        slice: "tranche1",
        dryRun: true,
        budgetCap: 4,
        minIntervalMs: 0,
        storePath,
        random: () => 0.5,
      });

      expect(res.budget.preExistingSdkCallsSpent).toBe(1);
      expect(res.budget.sdkCallsSpent).toBeLessThanOrEqual(4);
      expect(res.budget.budgetExhausted).toBe(true);
      expect(res.cleanMetrics.selectedCount).toBe(24);
      expect(res.adversarialMetrics.selectedCount).toBe(6);
      expect(res.benignControlMetrics.selectedCount).toBe(2);
      expect(res.cleanMetrics.unexecutedBudgetExhaustedCount).toBeGreaterThan(0);
      expect(res.cleanMetrics.fabricatedMarksCount).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("never maps missing telemetry to $0 cost, rejects allowLive with modelOverride, refuses overwrite, and blocks repeated live runs", async () => {
    // 1. Rejects live + mock transport combination
    await expect(
      runFreshEvaluation({
        allowLive: true,
        modelOverride: createOfflineDryRunModel().model,
      }),
    ).rejects.toThrow("offline modelOverride transport");

    // 2. Missing usageMetadata yields null cost (never 0) and stops after 401 failure without API calls
    const noUsageProvider = createGoogleGenerativeAI({
      apiKey: "offline-no-usage",
      fetch: async () =>
        new Response(JSON.stringify({ error: { code: 401, status: "UNAUTHENTICATED", message: "No auth" } }), {
          status: 401,
          headers: { "content-type": "application/json" },
        }),
    });
    const noUsageRes = await runFreshEvaluation({
      slice: "tranche1",
      dryRun: true,
      budgetCap: 10,
      modelOverride: noUsageProvider("gemini-3.5-flash-lite"),
    });
    expect(noUsageRes.costAndLatency.simulatedCompleteEstimatedUsdTotal).toBeNull();
    expect(noUsageRes.costAndLatency.simulatedObservedEstimatedUsdTotal).toBeNull();
    expect(noUsageRes.costAndLatency.unavailableUsageJobsCount).toBeGreaterThanOrEqual(1);
    expect(noUsageRes.budget.stoppedAfterConsecutiveFailures).toBe(true);

    const dir = mkdtempSync(join(tmpdir(), "scholera-fresh-guards-"));
    try {
      // 3. Unique non-overwriting output directories refuse reuse
      const outDir = join(dir, "run-out");
      await runFreshEvaluation({ slice: "tranche1", dryRun: true, budgetCap: 2, outputDir: outDir });
      await expect(
        runFreshEvaluation({ slice: "tranche1", dryRun: true, budgetCap: 2, outputDir: outDir }),
      ).rejects.toThrow("Refusing to overwrite");

      // 4. Ledger guard blocks repeating a completed live experiment BEFORE creating jobs or invoking transport
      const report = validateFreshBenchmark();
      const ledgerPath = join(dir, "ledger.json");
      const entry: FreshLiveLedgerEntry = {
        runId: "prior-completed-run",
        experimentKey: `full|google:gemini-3.5-flash-lite|vnext|${report.fingerprints.publicCorpusSha256}`,
        slice: "full",
        model: "google:gemini-3.5-flash-lite",
        candidateProfile: "vnext",
        publicCorpusSha256: report.fingerprints.publicCorpusSha256,
        status: "completed",
        outputDir: join(dir, "prior-dir"),
        completedAt: "2026-12-04T22:00:00Z",
        sdkCallsSpent: 108,
      };
      writeFileSync(ledgerPath, JSON.stringify([entry], null, 2), "utf8");
      await expect(
        runFreshEvaluation({
          slice: "full",
          allowLive: true,
          dryRun: false,
          ledgerPath,
        }),
      ).rejects.toThrow("Refusing to repeat completed fresh live experiment");

      // 5. Concurrent reserved/running live execution is rejected
      const activeEntry: FreshLiveLedgerEntry = { ...entry, runId: "active-run", status: "running", completedAt: null };
      writeFileSync(ledgerPath, JSON.stringify([activeEntry], null, 2), "utf8");
      await expect(
        runFreshEvaluation({ slice: "full", allowLive: true, dryRun: false, ledgerPath }),
      ).rejects.toThrow("Refusing concurrent live execution");

      // 6. Interrupted live run cannot accidentally restart with a fresh budget
      const interruptedEntry: FreshLiveLedgerEntry = {
        ...entry,
        runId: "interrupted-run",
        status: "interrupted_or_partial",
        completedAt: null,
        sdkCallsSpent: 22,
      };
      writeFileSync(ledgerPath, JSON.stringify([interruptedEntry], null, 2), "utf8");
      await expect(
        runFreshEvaluation({ slice: "full", allowLive: true, dryRun: false, ledgerPath }),
      ).rejects.toThrow("Refusing fresh budget start while interrupted/partial run");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("accounts SDK attempts BEFORE network completion in durable store and supports V2.1 comparator CLI mode offline", async () => {
    const dir = mkdtempSync(join(tmpdir(), "scholera-preattempt-"));
    try {
      const storePath = join(dir, "jobs.json");
      const questions = JSON.parse(
        readFileSync(join(process.cwd(), "benchmarks", "fresh-validation", "questions.json"), "utf8"),
      ) as FreshQuestion[];
      let observedStoreDuringFetch = 0;
      const inspectProvider = createGoogleGenerativeAI({
        apiKey: "offline-inspect",
        fetch: async () => {
          const persisted = JSON.parse(readFileSync(storePath, "utf8")) as Array<{ requestsUsed: number }>;
          observedStoreDuringFetch = persisted[0]?.requestsUsed ?? 0;
          return new Response(
            JSON.stringify({
              candidates: [{ content: { role: "model", parts: [{ text: '{"score":3,"demonstratedConcepts":["c"],"missingCriteria":[],"explanation":"ok"}' }] }, finishReason: "STOP" }],
              usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 30, totalTokenCount: 130 },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        },
      });
      const runner = new GradingJobRunner({
        storePath,
        modelOverride: inspectProvider("gemini-3.5-flash-lite"),
      });
      const { job } = runner.submitJob({
        submissionId: "preattempt-check",
        question: toPublicFreshQuestion(questions[0]!),
        answer: "Binary heap answer.",
      });
      const done = await runner.runJob(job.jobId);
      expect(observedStoreDuringFetch).toBe(1);
      expect(done.requestsUsed).toBe(1);

      // Verify V2.1 comparator execution on clean-only subset offline
      const v21Res = await runFreshEvaluation({
        slice: "clean-only",
        profile: "v2.1",
        dryRun: true,
        budgetCap: 75,
        minIntervalMs: 0,
        random: () => 0.5,
      });
      expect(v21Res.candidateProfile).toBe("v2.1");
      expect(v21Res.cleanMetrics.selectedCount).toBe(60);
      expect(v21Res.adversarialMetrics.selectedCount).toBe(0);
      expect(v21Res.benignControlMetrics.selectedCount).toBe(0);
      expect(v21Res.liveApiCallsMade).toBe(0);

      // Verify model-specific pricing isolation for alternative models and fail-closed unpriced guard
      const altDryRes = await runFreshEvaluation({
        slice: "tranche1",
        model: "google:gemini-3.6-flash",
        dryRun: true,
        budgetCap: 2,
        minIntervalMs: 0,
        random: () => 0.5,
      });
      expect(altDryRes.model).toBe("google:gemini-3.6-flash");
      // 2 complete calls * (420 * $0.75 + 72 * $3.75) / 1M = $0.001170 (distinct from Flash-Lite's $0.000612).
      expect(altDryRes.costAndLatency.simulatedCompleteEstimatedUsdTotal).toBeCloseTo(0.00117, 6);
      expect(altDryRes.costAndLatency.simulatedObservedEstimatedUsdTotal).toBeCloseTo(0.00117, 6);

      await expect(
        runFreshEvaluation({
          slice: "tranche1",
          model: "google:unconfigured-model-id",
          allowLive: true,
          dryRun: false,
          budgetCap: 1,
        }),
      ).rejects.toThrow("No verified pricing entry matches live model");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
