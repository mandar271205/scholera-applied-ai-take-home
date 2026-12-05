import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { clockTest } from "./fake-clock";
import { runFreshEvaluation } from "../src/fresh-eval";
import { GradingJobRunner } from "../src/grading-job";
import { CANDIDATE_VNEXT2_POLICY, resolveModelReliabilityPolicy } from "../src/vnext2-policy";
import type { Question } from "../src/data";

const testQuestion: Question = {
  id: "s7c-op-q",
  text: "Why are B-trees preferred for disk indexes?",
  rubricSummary: "High fan-out reduces height and page I/O.",
  rubric: {
    questionText: "Why are B-trees preferred for disk indexes?",
    bands: {
      0: "Unrelated.",
      1: "Mentions trees only.",
      2: "Mentions fan-out OR I/O.",
      3: "Connects fan-out to shallow height and fewer disk reads.",
      4: "Full block-aligned high fan-out height and I/O reduction.",
    },
    mandatoryCriteria: ["High fan-out aligned to disk blocks reduces tree height and page reads"],
  },
};

describe("S7C Operational, Stop-State, Timer & Model-Timeout Regression Suite", () => {
  it("C2: configures model-specific attemptTimeoutMs without relaxing 3.5-flash-lite defaults or global caps", () => {
    const litePolicy = resolveModelReliabilityPolicy("google:gemini-3.5-flash-lite", CANDIDATE_VNEXT2_POLICY);
    const altPolicy = resolveModelReliabilityPolicy("google:gemini-3.6-flash", CANDIDATE_VNEXT2_POLICY);
    expect(litePolicy.attemptTimeoutMs).toBe(20_000);
    expect(altPolicy.attemptTimeoutMs).toBe(38_000);
    expect(altPolicy.totalDeadlineMs).toBeGreaterThanOrEqual(litePolicy.totalDeadlineMs);
    expect(altPolicy.maxAttempts).toBe(3);

    const runner = new GradingJobRunner({
      profile: "vnext2",
      model: "google:gemini-3.6-flash",
      attemptTimeoutMs: 38_000,
    });
    const { job } = runner.submitJob({
      submissionId: "c2-sub",
      question: testQuestion,
      answer: "High fan-out fits disk pages cleanly.",
    });
    expect(job.attemptTimeoutMs).toBe(38_000);
    expect(job.maxTotalRequests).toBe(6);
    expect(job.maxElapsedMs).toBe(180_000);
  });

  it("C4a: daily_quota_exhausted keeps budgetExhausted=false and marks unexecuted_stopped", async () => {
    const dailyQuotaProvider = createGoogleGenerativeAI({
      apiKey: "offline-quota",
      fetch: async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 429,
              status: "RESOURCE_EXHAUSTED",
              message: "Daily quota exceeded",
              details: [
                {
                  "@type": "type.googleapis.com/google.rpc.QuotaFailure",
                  violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier", quotaValue: "20" }],
                },
              ],
            },
          }),
          { status: 429, headers: { "content-type": "application/json" } },
        ),
    });

    const quotaRes = await runFreshEvaluation({
      corpus: "vnext2-validation",
      slice: "c3-slice",
      profile: "vnext2",
      dryRun: true,
      budgetCap: 24,
      minIntervalMs: 0,
      modelOverride: dailyQuotaProvider("gemini-3.6-flash"),
    });
    expect(quotaRes.stopReason).toBe("daily_quota_exhausted");
    expect(quotaRes.budget.stopReason).toBe("daily_quota_exhausted");
    expect(quotaRes.budget.budgetExhausted).toBe(false);
    expect(quotaRes.budget.sdkCallsSpent).toBe(1);
    expect(quotaRes.budget.remainingSdkCalls).toBe(23);
    expect(quotaRes.cleanMetrics.selectedCount).toBe(
      quotaRes.cleanMetrics.executedCount + quotaRes.cleanMetrics.unexecutedCount,
    );
    expect(quotaRes.items.some((i) => i.jobState === "unexecuted_stopped" && !i.budgetExhaustedBeforeRun)).toBe(true);
  });

  it("C4b: authentication_or_permission keeps budgetExhausted=false", async () => {
    const authProvider = createGoogleGenerativeAI({
      apiKey: "offline-auth",
      fetch: async () =>
        new Response(JSON.stringify({ error: { code: 403, status: "PERMISSION_DENIED", message: "Forbidden" } }), {
          status: 403,
          headers: { "content-type": "application/json" },
        }),
    });
    const authRes = await runFreshEvaluation({
      corpus: "vnext2-validation",
      slice: "c3-slice",
      profile: "vnext",
      dryRun: true,
      budgetCap: 24,
      minIntervalMs: 0,
      modelOverride: authProvider("gemini-3.5-flash-lite"),
    });
    expect(authRes.stopReason).toBe("authentication_or_permission");
    expect(authRes.budget.budgetExhausted).toBe(false);
  });

  it("C4c: external cancellation sets stopReason=cancelled cleanly", async () => {
    const abortCtrl = new AbortController();
    let seenCalls = 0;
    const cancelProvider = createGoogleGenerativeAI({
      apiKey: "offline-cancel",
      fetch: async () => {
        seenCalls += 1;
        if (seenCalls >= 2) {
          abortCtrl.abort(new Error("Caller cancelled run"));
          throw new Error("Aborted");
        }
        return new Response(
          JSON.stringify({
            candidates: [{ content: { role: "model", parts: [{ text: '{"score":3,"demonstratedConcepts":["a"],"missingCriteria":[],"explanation":"ok"}' }] }, finishReason: "STOP" }],
            usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 30, totalTokenCount: 130 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });
    const cancelRes = await runFreshEvaluation({
      corpus: "vnext2-validation",
      slice: "c3-slice",
      profile: "vnext",
      dryRun: true,
      budgetCap: 24,
      minIntervalMs: 0,
      externalSignal: abortCtrl.signal,
      modelOverride: cancelProvider("gemini-3.5-flash-lite"),
    });
    expect(cancelRes.stopReason).toBe("cancelled");
    expect(cancelRes.budget.budgetExhausted).toBe(false);
    expect(cancelRes.adversarialMetrics.selectedCount).toBe(
      cancelRes.adversarialMetrics.executedCount + cancelRes.adversarialMetrics.unexecutedCount,
    );
  });

  it("C4d: true cap exhaustion sets budget_exhausted and preserves untouched S5 raw artifact", async () => {
    const okProvider = createGoogleGenerativeAI({
      apiKey: "offline-ok",
      fetch: async () =>
        new Response(
          JSON.stringify({
            candidates: [{ content: { role: "model", parts: [{ text: '{"score":4,"demonstratedConcepts":["a"],"missingCriteria":[],"explanation":"ok"}' }] }, finishReason: "STOP" }],
            usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 30, totalTokenCount: 130 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    });
    const capRes = await runFreshEvaluation({
      corpus: "vnext2-validation",
      slice: "c3-slice",
      profile: "vnext",
      dryRun: true,
      budgetCap: 2,
      minIntervalMs: 0,
      modelOverride: okProvider("gemini-3.5-flash-lite"),
    });
    expect(capRes.stopReason).toBe("budget_exhausted");
    expect(capRes.budget.budgetExhausted).toBe(true);
    expect(capRes.items.some((i) => !i.executed && i.jobState === "unexecuted_budget_exhausted")).toBe(true);

    const s5Alt = JSON.parse(
      readFileSync(join(process.cwd(), "experiments", "alternative-model-comparison-summary.json"), "utf8"),
    ) as { budget: { budgetExhausted: boolean; remainingSdkCalls: number }; haltSummary: { budgetFlagCaveat: string } };
    expect(s5Alt.budget.remainingSdkCalls).toBe(151);
    expect(s5Alt.budget.budgetExhausted).toBe(true);
    expect(s5Alt.haltSummary.budgetFlagCaveat).toContain("151/170");
  });

  clockTest("C6/C7: enforces deadline abort propagation, blocks cooldown/requests past expiry, bounds SDK requests, and tracks persistenceMs cleanly", async () => {
    const dir = mkdtempSync(join(tmpdir(), "scholera-s7c-c6-"));
    try {
      const storePath = join(dir, "jobs.json");
      let abortedSeen = 0;
      let startedRequests = 0;
      const slowProvider = createGoogleGenerativeAI({
        apiKey: "offline-timeout",
        fetch: async (_input, init) => {
          startedRequests += 1;
          return new Promise<Response>((_resolve, reject) => {
            const sig = init?.signal;
            if (sig?.aborted) {
              abortedSeen += 1;
              reject(sig.reason ?? new Error("Aborted"));
              return;
            }
            sig?.addEventListener(
              "abort",
              () => {
                abortedSeen += 1;
                reject(sig.reason ?? new Error("Aborted"));
              },
              { once: true },
            );
          });
        },
      });

      // maxElapsedMs = 3000ms with waveCooldown = 15000ms: wave 1 times out against remaining 3s,
      // transport MUST receive abort signal, cooldown (15s > remaining 0ms) MUST NOT run,
      // Wave 2 MUST NOT start, requestsUsed <= maxTotalRequests, and persistenceMs is separated cleanly.
      const runner = new GradingJobRunner({
        profile: "vnext",
        storePath,
        maxWaves: 3,
        maxTotalRequests: 6,
        maxElapsedMs: 3_000,
        attemptTimeoutMs: 2_500,
        waveCooldownsMs: [15_000, 45_000],
        modelOverride: slowProvider("gemini-3.6-flash"),
      });

      const { job } = runner.submitJob({
        submissionId: "c6-deadline-check",
        question: testQuestion,
        answer: "High fan-out fits disk pages cleanly.",
      });
      const done = await runner.runJob(job.jobId);
      expect(done.state).toBe("failed");
      expect(abortedSeen).toBe(startedRequests);
      expect(done.wavesAttempted).toBe(1);
      expect(done.retryCooldownMs).toBe(0);
      expect(done.requestsUsed).toBeLessThanOrEqual(2);
      expect(done.lastError?.category).toBe("timeout");
      expect(done.attemptUsage.completeEstimatedUsd).toBeNull();
      expect(done.attemptUsage.usageCompleteness).toBe("unavailable");
      expect(typeof done.persistenceMs).toBe("number");
      expect(done.persistenceMs!).toBeGreaterThanOrEqual(0);
      expect(typeof done.gradingElapsedMs).toBe("number");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

