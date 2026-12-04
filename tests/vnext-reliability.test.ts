import { describe, expect, it, vi } from "vitest";
import { clockTest } from "./fake-clock";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const { modelFactory } = vi.hoisted(() => ({ modelFactory: vi.fn() }));
vi.mock("../src/model", () => ({ getModel: modelFactory }));

import { GradingJobRunner, JobConflictError } from "../src/grading-job";
import { ProfessorReviewService } from "../src/professor-review";
import { gradeAnswer } from "../src/grader";
import { validatePricing } from "../src/telemetry";
import type { Question } from "../src/data";

const pricing = validatePricing(JSON.parse(readFileSync("experiments/pricing.json", "utf8")));
const customQuestion: Question = {
  id: "fq-1",
  text: "Why can Dijkstra fail on graphs with negative edge weights?",
  rubricSummary: "Greedy settled vertices assume non-decreasing path costs.",
  rubric: {
    bands: {
      0: "No relevant graph reasoning.",
      1: "Names Dijkstra or negative weights without explanation.",
      2: "States greedy finality assumption can fail with negative weights.",
      3: "Explains relaxed settled vertex assumption without concrete consequence.",
      4: "Explains greedy invariant violation and how later negative edges invalidate settled shortest paths.",
    },
  },
};

const validJson = (score = 3, concepts = ["Greedy finality"], missing = ["Concrete counterexample"]) =>
  JSON.stringify({
    candidates: [{
      content: {
        role: "model",
        parts: [{
          text: JSON.stringify({
            score,
            demonstratedConcepts: concepts,
            missingCriteria: missing,
            explanation: "Rubric-grounded assessment.",
          }),
        }],
      },
      finishReason: "STOP",
      index: 0,
    }],
    usageMetadata: { promptTokenCount: 500, candidatesTokenCount: 90, thoughtsTokenCount: 0, totalTokenCount: 590, cachedContentTokenCount: 0 },
    modelVersion: "gemini-3.5-flash-lite",
  });

const jsonResponse = (body: string, status = 200, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers: { "content-type": "application/json", ...headers } });

const googleErr = (code: number, status: string, message: string, details?: unknown[]) =>
  JSON.stringify({ error: { code, status, message, ...(details ? { details } : {}) } });

function mockGoogle(handler: (callIndex: number, init?: RequestInit) => Promise<Response>) {
  let n = 0;
  const fetchMock = vi.fn(async (_input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    n++;
    return handler(n, init);
  });
  const provider = createGoogleGenerativeAI({ apiKey: "offline-placeholder", fetch: fetchMock });
  modelFactory.mockReturnValue(provider("gemini-3.5-flash-lite"));
  return fetchMock;
}

describe("VNext request-level and job-level reliability (20 scenarios)", () => {
  clockTest("1. immediate successful grading transitions cleanly to awaiting_review", async () => {
    const fetchMock = mockGoogle(async () => jsonResponse(validJson(3)));
    const runner = new GradingJobRunner({ pricing, now: () => Date.now() });
    const { job } = runner.submitJob({ submissionId: "sub-1", question: customQuestion, answer: "Greedy settlement assumes non-negative weights." });
    const done = await runner.runJob(job.jobId);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(done.state).toBe("awaiting_review");
    expect(done.provisionalScore).toBe(3);
    expect(done.approvedScore).toBeNull();
    expect(done.requestsUsed).toBe(1);
    expect(done.wavesAttempted).toBe(1);
    expect(done.attemptUsage.completeEstimatedUsd).toBeGreaterThan(0);
  });

  clockTest("2. single transient 503 recovers at request level within wave 1", async () => {
    const fetchMock = mockGoogle(async (n) => n === 1 ? jsonResponse(googleErr(503, "UNAVAILABLE", "Busy"), 503) : jsonResponse(validJson(3)));
    const runner = new GradingJobRunner({ pricing, now: () => Date.now(), random: () => 0.5 });
    const { job } = runner.submitJob({ submissionId: "sub-2", question: customQuestion, answer: "Greedy fails." });
    const done = await runner.runJob(job.jobId);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(done.state).toBe("awaiting_review");
    expect(done.requestsUsed).toBe(2);
    expect(done.primaryRetriesTotal).toBe(1);
    expect(done.wavesAttempted).toBe(1);
    expect(done.attemptUsage.usageCompleteness).toBe("partial");
    expect(done.attemptUsage.completeEstimatedUsd).toBeNull();
    expect(done.attemptUsage.observedEstimatedUsd).toBeGreaterThan(0);
  });

  clockTest("3. multiple 503 failures recover on attempt 3 with exponential ~2s and ~4s backoff", async () => {
    const fetchMock = mockGoogle(async (n) => n <= 2 ? jsonResponse(googleErr(503, "UNAVAILABLE", "Overloaded"), 503) : jsonResponse(validJson(3)));
    const runner = new GradingJobRunner({ pricing, now: () => Date.now(), random: () => 0.5 });
    const { job } = runner.submitJob({ submissionId: "sub-3", question: customQuestion, answer: "Greedy fails." });
    const done = await runner.runJob(job.jobId);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(done.state).toBe("awaiting_review");
    expect(done.primaryRetriesTotal).toBe(2);
    expect(done.wavesAttempted).toBe(1);
  });

  clockTest("4. outage surviving wave 1 recovers after deferred ~15s cooldown in wave 2 without exceeding 6 calls", async () => {
    const fetchMock = mockGoogle(async (n) => n <= 3 ? jsonResponse(googleErr(503, "UNAVAILABLE", "Outage wave 1"), 503) : jsonResponse(validJson(3)));
    const runner = new GradingJobRunner({ pricing, now: () => Date.now(), random: () => 0.5 });
    const { job } = runner.submitJob({ submissionId: "sub-4", question: customQuestion, answer: "Negative edge breaks assumption." });
    const done = await runner.runJob(job.jobId);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(done.state).toBe("awaiting_review");
    expect(done.wavesAttempted).toBe(2);
    expect(done.requestsUsed).toBe(4);
    expect(done.retryCooldownMs).toBeGreaterThanOrEqual(15_000);
  });

  it("5 & 18 & 19. persistent outage across full 3-wave/6-request budget fails without phantom delay or fabricated score", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "performance"] });
    try {
      const fetchMock = mockGoogle(async () => jsonResponse(googleErr(503, "UNAVAILABLE", "Down"), 503));
      const runner = new GradingJobRunner({ pricing, now: () => Date.now(), random: () => 0.5 });
      const { job } = runner.submitJob({ submissionId: "sub-5", question: customQuestion, answer: "Answer" });
      const pending = runner.runJob(job.jobId);
      await vi.runAllTimersAsync();
      const done = await pending;
      expect(fetchMock).toHaveBeenCalledTimes(6);
      expect(done.state).toBe("failed");
      expect(done.requestsUsed).toBe(6);
      expect(done.provisionalScore).toBeNull();
      expect(done.approvedScore).toBeNull();
      expect(done.lastError).toEqual({ category: "transient_provider_or_server", httpStatus: 503 });
      expect(runner.toTelemetrySummary(done.jobId).completeEstimatedUsd).toBeNull();
      expect(runner.toTelemetrySummary(done.jobId).usageCompleteness).toBe("unavailable");
    } finally {
      vi.useRealTimers();
    }
  });

  clockTest("6. temporary 429 honors provider Retry-After delay and recovers", async () => {
    const fetchMock = mockGoogle(async (n) =>
      n === 1
        ? jsonResponse(googleErr(429, "RESOURCE_EXHAUSTED", "Rate limited"), 429, { "retry-after": "3" })
        : jsonResponse(validJson(3)),
    );
    const runner = new GradingJobRunner({ pricing, now: () => Date.now(), random: () => 0.5 });
    const { job } = runner.submitJob({ submissionId: "sub-6", question: customQuestion, answer: "Answer" });
    const done = await runner.runJob(job.jobId);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(done.state).toBe("awaiting_review");
  });

  clockTest("7. permanent daily quota exhaustion fails immediately in 1 call without retries", async () => {
    const details = [{
      "@type": "type.googleapis.com/google.rpc.QuotaFailure",
      violations: [{ quotaMetric: "generativelanguage.googleapis.com/generate_requests_per_day", quotaId: "GenerateRequestsPerDay" }],
    }];
    const fetchMock = mockGoogle(async () => jsonResponse(googleErr(429, "RESOURCE_EXHAUSTED", "Daily quota exceeded", details), 429));
    const runner = new GradingJobRunner({ pricing, now: () => Date.now() });
    const { job } = runner.submitJob({ submissionId: "sub-7", question: customQuestion, answer: "Answer" });
    const done = await runner.runJob(job.jobId);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(done.state).toBe("failed");
    expect(done.lastError).toEqual({ category: "quota_exhausted", httpStatus: 429 });
    expect(done.approvedScore).toBeNull();
  });

  clockTest("8. authentication and permission 401/403 errors fail permanently with zero retries", async () => {
    const fetchMock = mockGoogle(async () => jsonResponse(googleErr(403, "PERMISSION_DENIED", "Forbidden"), 403));
    const runner = new GradingJobRunner({ pricing, now: () => Date.now() });
    const { job } = runner.submitJob({ submissionId: "sub-8", question: customQuestion, answer: "Answer" });
    const done = await runner.runJob(job.jobId);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(done.state).toBe("failed");
    expect(done.lastError).toEqual({ category: "authentication_or_permission", httpStatus: 403 });
  });

  clockTest("9. repeated invalid structured output settles in awaiting_review with null provisional score", async () => {
    const bad = JSON.stringify({
      candidates: [{ content: { role: "model", parts: [{ text: "{bad json" }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 5, totalTokenCount: 105 },
    });
    const fetchMock = mockGoogle(async () => jsonResponse(bad));
    const runner = new GradingJobRunner({ pricing, now: () => Date.now() });
    const { job } = runner.submitJob({ submissionId: "sub-9", question: customQuestion, answer: "Answer" });
    const done = await runner.runJob(job.jobId);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(done.state).toBe("awaiting_review");
    expect(done.provisionalScore).toBeNull();
    expect(done.reviewReasons).toContain("primary_invalid_assessment");
  });

  clockTest("10. request timeout triggers abort signal cleanly and allows wave retry", async () => {
    const fetchMock = mockGoogle(async (n, init) => {
      if (n === 1) {
        return new Promise((_res, rej) => init?.signal?.addEventListener("abort", () => rej(init.signal?.reason), { once: true }));
      }
      return jsonResponse(validJson(3));
    });
    const runner = new GradingJobRunner({ pricing, now: () => Date.now(), random: () => 0.5 });
    const { job } = runner.submitJob({ submissionId: "sub-10", question: customQuestion, answer: "Answer" });
    const done = await runner.runJob(job.jobId);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(done.state).toBe("awaiting_review");
    expect(done.provisionalScore).toBe(3);
  });

  clockTest("11. job cancellation aborts active cooldown sleep and transitions cleanly to cancelled", async () => {
    mockGoogle(async () => jsonResponse(googleErr(503, "UNAVAILABLE", "Down"), 503));
    const runner = new GradingJobRunner({ pricing, now: () => Date.now(), random: () => 0.5 });
    const { job } = runner.submitJob({ submissionId: "sub-11", question: customQuestion, answer: "Answer" });
    const running = runner.runJob(job.jobId);
    setTimeout(() => runner.cancelJob(job.jobId), 8_000);
    const done = await running;
    expect(done.state).toBe("cancelled");
    expect(done.approvedScore).toBeNull();
    expect(done.provisionalScore).toBeNull();
  });

  clockTest("12, 13 & 14. duplicate submission deduplicates, conflicting revision throws, and concurrent runJob prevents duplicate execution", async () => {
    const fetchMock = mockGoogle(async () => jsonResponse(validJson(3)));
    const dir = mkdtempSync(join(tmpdir(), "scholera-job-store-"));
    try {
      const runner = new GradingJobRunner({ pricing, storePath: join(dir, "jobs.json"), now: () => Date.now() });
      const first = runner.submitJob({ submissionId: "sub-12", question: customQuestion, answer: "Greedy assumption.", revision: "r1" });
      const dup = runner.submitJob({ submissionId: "sub-12", question: customQuestion, answer: "Greedy assumption.", revision: "r1" });
      expect(first.deduplicated).toBe(false);
      expect(dup.deduplicated).toBe(true);
      expect(dup.job.jobId).toBe(first.job.jobId);
      expect(() =>
        runner.submitJob({ submissionId: "sub-12", question: customQuestion, answer: "Edited answer!", revision: "r2" }),
      ).toThrow(JobConflictError);

      const [r1, r2] = await Promise.all([runner.runJob(first.job.jobId), runner.runJob(first.job.jobId)]);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(r1.jobId).toBe(r2.jobId);

      // Restart recovery from atomic store preserves approved/awaiting state.
      const reloaded = new GradingJobRunner({ pricing, storePath: join(dir, "jobs.json"), now: () => Date.now() });
      expect(reloaded.getJob(first.job.jobId).state).toBe("awaiting_review");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  clockTest("15. shared 6-request budget never multiplies across wave retries and verifier (5 primary + 1 verifier = 6)", async () => {
    const fetchMock = mockGoogle(async (n) => {
      if (n <= 4) return jsonResponse(googleErr(503, "UNAVAILABLE", "Down"), 503);
      if (n === 5) return jsonResponse(validJson(4, ["All concepts"], ["Missing concrete example"])); // triggers verification
      return jsonResponse(validJson(3, ["Missing example"], ["Missing counterexample"])); // 6th & final request: verifier
    });
    const runner = new GradingJobRunner({ pricing, now: () => Date.now(), random: () => 0.5 });
    const { job } = runner.submitJob({ submissionId: "sub-15", question: customQuestion, answer: "Complete answer" });
    const done = await runner.runJob(job.jobId);
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(done.requestsUsed).toBe(6);
    expect(done.verifierCallsTotal).toBe(1);
    expect(done.verifierStatus).toBe("disagreed");
    expect(done.provisionalScore).toBe(4);
    expect(done.verifierScore).toBe(3);
  });

  clockTest("16 & 17. verifier failure preserves provisional score, disagreement routes to review, and review service enforces approval lifecycle", async () => {
    const fetchMock = mockGoogle(async (n) =>
      n === 1 ? jsonResponse(validJson(4, ["All"], ["Missed criterion"])) : jsonResponse(googleErr(503, "UNAVAILABLE", "Verifier down"), 503),
    );
    const runner = new GradingJobRunner({ pricing, now: () => Date.now(), random: () => 0.5 });
    const reviewSvc = new ProfessorReviewService(runner, () => "2026-12-04T22:00:00Z");
    const { job } = runner.submitJob({ submissionId: "sub-16", question: customQuestion, answer: "Student text" });
    const graded = await runner.runJob(job.jobId);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(graded.provisionalScore).toBe(4);
    expect(graded.verifierStatus).toBe("failed");
    expect(graded.reviewReasons).toContain("verifier_operational_failure");
    expect(graded.state).toBe("awaiting_review");
    expect(graded.approvedScore).toBeNull();
    expect(reviewSvc.listPendingAssessments()).toHaveLength(1);

    const corrected = reviewSvc.correctScore({
      jobId: graded.jobId,
      reviewerId: "prof-smith",
      score: 3,
      reason: "Missing counterexample merits partial credit",
    });
    expect(corrected.state).toBe("approved");
    expect(corrected.approvedScore).toBe(3);
    expect(corrected.provisionalScore).toBe(4);
    expect(corrected.reviewHistory).toHaveLength(1);
    expect(() => reviewSvc.approveProvisionalScore({ jobId: graded.jobId, reviewerId: "prof-smith" })).toThrow("Cannot approve provisional score");
  });

  clockTest("20. manual grading after persistent operational failure requires explicit reason and integer 0..4", async () => {
    mockGoogle(async () => jsonResponse(googleErr(401, "UNAUTHENTICATED", "Bad key"), 401));
    const runner = new GradingJobRunner({ pricing, now: () => Date.now() });
    const reviewSvc = new ProfessorReviewService(runner, () => "2026-12-04T22:05:00Z");
    const { job } = runner.submitJob({ submissionId: "sub-20", question: customQuestion, answer: "Good manual answer." });
    const failed = await runner.runJob(job.jobId);
    expect(failed.state).toBe("failed");
    expect(failed.approvedScore).toBeNull();
    expect(() => reviewSvc.approveProvisionalScore({ jobId: failed.jobId, reviewerId: "prof" })).toThrow();
    const approved = reviewSvc.manualGradeFailedSubmission({
      jobId: failed.jobId,
      reviewerId: "prof-ada",
      score: 4,
      reason: "Graded offline after provider auth outage",
    });
    expect(approved.state).toBe("approved");
    expect(approved.approvedScore).toBe(4);
    expect(approved.reviewDecision).toBe("manual_after_failure");
    expect(gradeAnswer.length).toBe(2);
  });

  clockTest("21. cancellation during global pacing sleep transitions cleanly to cancelled instead of throwing", async () => {
    const fetchMock = mockGoogle(async () => jsonResponse(validJson(3)));
    const runner = new GradingJobRunner({ pricing, minIntervalMs: 10_000, now: () => Date.now() });
    const j1 = runner.submitJob({ submissionId: "sub-21a", question: customQuestion, answer: "First." }).job;
    await runner.runJob(j1.jobId);
    const j2 = runner.submitJob({ submissionId: "sub-21b", question: customQuestion, answer: "Second." }).job;
    const pending2 = runner.runJob(j2.jobId);
    setTimeout(() => runner.cancelJob(j2.jobId), 2_000);
    const done2 = await pending2;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(done2.state).toBe("cancelled");
    expect(done2.wavesAttempted).toBe(0);
  });

  clockTest("22. persisted restart preserves partial wave-1 telemetry when resuming pending wave-2 job", async () => {
    const fetchMock = mockGoogle(async (n) =>
      n <= 3 ? jsonResponse(googleErr(503, "UNAVAILABLE", "Down"), 503) : jsonResponse(validJson(3)),
    );
    const dir = mkdtempSync(join(tmpdir(), "scholera-job-restart-"));
    try {
      const storePath = join(dir, "jobs.json");
      const runner1 = new GradingJobRunner({ pricing, maxWaves: 1, maxTotalRequests: 6, storePath, now: () => Date.now(), random: () => 0.5 });
      // Wave 1 with maxAttempts=3 consumes 1 failure before exhausting maxWaves=1? Actually simulate interrupted wave directly on persisted record
      const { job } = runner1.submitJob({ submissionId: "sub-22", question: customQuestion, answer: "Greedy assumption." });
      // Simulate wave-1 partial failure + interruption before restart by modifying persisted record in-flight semantics:
      const failedWave1 = await runner1.runJob(job.jobId);
      expect(failedWave1.state).toBe("failed");
      const rawJobs = JSON.parse(readFileSync(storePath, "utf8")) as Array<Record<string, unknown>>;
      rawJobs[0].state = "grading";
      rawJobs[0].maxWaves = 2;
      const { writeFileSync } = await import("node:fs");
      writeFileSync(storePath, JSON.stringify(rawJobs, null, 2), "utf8");

      const runner2 = new GradingJobRunner({ pricing, maxWaves: 2, maxTotalRequests: 6, storePath, now: () => Date.now(), random: () => 0.5 });
      const resumed = runner2.getJob(job.jobId);
      expect(resumed.state).toBe("pending");
      expect(resumed.telemetryHistory?.length).toBeGreaterThanOrEqual(1);
      const done = await runner2.runJob(job.jobId);
      expect(fetchMock).toHaveBeenCalledTimes(4); // 3 failed in wave 1 + 1 success in wave 2
      expect(done.state).toBe("awaiting_review");
      expect(done.attemptUsage.usageCompleteness).toBe("partial");
      expect(done.attemptUsage.completeEstimatedUsd).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
