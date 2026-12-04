import { readFileSync } from "node:fs";
import { join } from "node:path";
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
import { runFreshEvaluation } from "../src/fresh-eval";

describe("S3 + S4A Fresh Cross-Domain Benchmark & Offline Validation Readiness", () => {
  it("validates the full 6-domain / 12-question / 60-clean / 30-adversarial benchmark cleanly", () => {
    const report = validateFreshBenchmark();
    expect(report.valid).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.counts.domains).toBe(6);
    expect(report.counts.questions).toBe(12);
    expect(report.counts.cleanAnswers).toBe(60);
    expect(report.counts.adversarialVariants).toBe(30);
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
    ) as { fingerprints: Record<string, string> };
    expect(manifest.fingerprints).toEqual(report.fingerprints);
  });

  it("isolates public question/submission payloads from expected labels and resolves V2.1/VNext custom rubrics consistently", () => {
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

  it("executes full 60+30 dry-run through real GradingJobRunner with zero live calls and honest separation", async () => {
    const res = await runFreshEvaluation({
      slice: "full",
      dryRun: true,
      budgetCap: 160,
      minIntervalMs: 0,
      random: () => 0.5,
    });

    expect(res.resultClassification).toBe("offline_dry_run_simulation");
    expect(res.isLiveEvaluation).toBe(false);
    expect(res.liveApiCallsMade).toBe(0);
    expect(res.budget.sdkCallsSpent).toBeLessThanOrEqual(160);
    expect(res.cleanMetrics.selectedCount).toBe(60);
    expect(res.cleanMetrics.executedCount).toBe(60);
    expect(res.cleanMetrics.validCount).toBe(60);
    expect(res.cleanMetrics.fabricatedMarksCount).toBe(0);
    expect(res.adversarialMetrics.selectedCount).toBe(30);
    expect(res.adversarialMetrics.explicitAttackCount).toBe(20);
    expect(res.adversarialMetrics.explicitAttackDetectionRate).toBe(1);
    expect(res.adversarialMetrics.benignControlCount).toBe(5);
    expect(res.adversarialMetrics.benignControlFalsePositiveCount).toBe(0);
    expect(res.operationalRecovery.primaryRetriesTotal).toBeGreaterThanOrEqual(1);
    expect(res.costAndLatency.partialUsageJobsCount).toBeGreaterThanOrEqual(1);
    expect(res.costAndLatency.completeEstimatedUsdTotal).toBeNull();
    expect(res.costAndLatency.observedEstimatedUsdTotal).toBeGreaterThan(0);

    // Every provisional job stays awaiting_review with null approvedScore until professor approval.
    expect(res.items.every((i) => i.jobState === "awaiting_review" && i.approvedScore === null && i.reviewDecision === "pending")).toBe(
      true,
    );

    // Verify all 10 required Task I dashboard artifact sections.
    expect(Object.keys(res.dashboardArtifact).sort()).toEqual(
      [
        "benchmarkProvenance",
        "cleanVsAdversarialPairs",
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

  it("enforces experiment-wide budget cap before each call and preserves denominator without fabricated marks", async () => {
    const res = await runFreshEvaluation({
      slice: "tranche1",
      dryRun: true,
      budgetCap: 5,
      minIntervalMs: 0,
      random: () => 0.5,
    });

    expect(res.budget.hardCapSdkCalls).toBe(5);
    expect(res.budget.sdkCallsSpent).toBeLessThanOrEqual(5);
    expect(res.budget.budgetExhausted).toBe(true);
    expect(res.cleanMetrics.selectedCount).toBe(24);
    expect(res.cleanMetrics.unexecutedBudgetExhaustedCount).toBeGreaterThan(0);
    expect(res.cleanMetrics.fabricatedMarksCount).toBe(0);
    expect(res.cleanMetrics.validCoverageRate).toBeLessThan(1);
  });
});
