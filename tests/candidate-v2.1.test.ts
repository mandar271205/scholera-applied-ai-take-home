import { describe, expect, vi } from "vitest";
import { clockTest as it } from "./fake-clock";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const { modelFactory } = vi.hoisted(() => ({ modelFactory: vi.fn() }));
vi.mock("../src/model", () => ({ getModel: modelFactory }));
import { gradeAnswerWithPolicy } from "../src/grader";
import { captureTelemetry, emptyTelemetry, validatePricing } from "../src/telemetry";
import { runEvaluation } from "../src/evaluation";
import { parseEvaluationArgs, resolveEvaluationPacing } from "../src/eval-config";
import { classifyGradingError } from "../src/eval-errors";
import { CANDIDATE_V2_POLICY, classifyRetryEligibility, selectRetryBackoff, type ReliabilityPolicy } from "../src/candidate-reliability";
import type { Question } from "../src/data";

const question: Question = {
  id: "q1",
  text: "Why is looking up a key in a hash table usually fast, and when does it get slow?",
  rubricSummary: "Hashing gives the location directly. Collisions slow it down.",
};

const validBody = (score = 3) =>
  JSON.stringify({
    candidates: [{
      content: {
        role: "model",
        parts: [{
          text: JSON.stringify({
            score,
            demonstratedConcepts: ["Hash function maps key directly"],
            missingCriteria: ["O(n) worst case"],
            explanation: "Explains direct lookup and collisions without worst-case detail.",
          }),
        }],
      },
      finishReason: "STOP",
      index: 0,
    }],
    usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30, thoughtsTokenCount: 0, totalTokenCount: 150, cachedContentTokenCount: 0 },
    modelVersion: "gemini-3.5-flash-lite",
  });

const jsonResponse = (body: string, status = 200, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers: { "content-type": "application/json", ...headers } });

const googleErr = (code: number, status: string, message: string, details?: unknown[]) =>
  JSON.stringify({ error: { code, status, message, ...(details ? { details } : {}) } });

function withMockGoogle(handler: (callIndex: number, init?: Parameters<typeof fetch>[1]) => Promise<Response>) {
  let callIndex = 0;
  const transport = vi.fn(async (_input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    callIndex++;
    return handler(callIndex, init);
  });
  const provider = createGoogleGenerativeAI({ apiKey: "offline-test-placeholder", fetch: transport });
  modelFactory.mockReturnValue(provider("gemini-3.5-flash-lite"));
  return transport;
}

const fastPolicy: ReliabilityPolicy = {
  maxAttempts: 2,
  attemptTimeoutMs: 80,
  totalDeadlineMs: 250,
  defaultRetryDelayMs: 5,
  rateLimitBackoffMinMs: 10,
  rateLimitBackoffMaxMs: 20,
  minRetryBudgetMs: 20,
};

const pricing = validatePricing(JSON.parse(readFileSync("experiments/pricing.json", "utf8")));

describe("Candidate V2.1 quota classification, backoff, and evaluation pacing", () => {
  it("retries generic 'exceeded your current quota' HTTP 429 and recovers", async () => {
    const transport = withMockGoogle(async (n) =>
      n === 1
        ? jsonResponse(googleErr(429, "RESOURCE_EXHAUSTED", "You exceeded your current quota, please check your plan and billing details."), 429)
        : jsonResponse(validBody(3)),
    );
    const telemetry = emptyTelemetry();
    const res = await captureTelemetry(
      () => gradeAnswerWithPolicy(question, "Synthetic answer", fastPolicy, () => Date.now(), () => 0.5),
      telemetry,
    );
    expect(res.score).toBe(3);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(telemetry.recoveredByRetry).toBe(true);
    expect(telemetry.usageCompleteness).toBe("partial");
    expect(telemetry.attemptOutcomes?.[0]).toMatchObject({ outcome: "api_error", httpStatus: 429, retryable: true, reason: "ambiguous_rate_limit", backoffSource: "rate_limit_jitter" });
    expect(telemetry.retryLatencyMs).toBeGreaterThan(0);
  });

  it("retries temporary RPM/TPM QuotaFailure metadata and recovers", async () => {
    const details = [{
      "@type": "type.googleapis.com/google.rpc.QuotaFailure",
      violations: [{ quotaMetric: "generativelanguage.googleapis.com/generate_content_free_tier_requests", quotaId: "GenerateRequestsPerMinutePerProjectPerModel-FreeTier", quotaValue: "15" }],
    }];
    const transport = withMockGoogle(async (n) =>
      n === 1
        ? jsonResponse(googleErr(429, "RESOURCE_EXHAUSTED", "You exceeded your current quota.", details), 429)
        : jsonResponse(validBody(4)),
    );
    const telemetry = emptyTelemetry();
    const res = await captureTelemetry(() => gradeAnswerWithPolicy(question, "Synthetic", fastPolicy), telemetry);
    expect(res.score).toBe(4);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(telemetry.attemptOutcomes?.[0].reason).toBe("transient_rate_limit");
  });

  it("does not retry explicit daily quota exhaustion or zero available quota", async () => {
    const dailyDetails = [{
      "@type": "type.googleapis.com/google.rpc.QuotaFailure",
      violations: [{ quotaMetric: "generativelanguage.googleapis.com/generate_requests_per_day", quotaId: "GenerateRequestsPerDayPerProjectPerModel", quotaValue: "1500" }],
    }];
    const t1 = withMockGoogle(async () => jsonResponse(googleErr(429, "RESOURCE_EXHAUSTED", "Daily quota exceeded", dailyDetails), 429));
    let caughtDaily: unknown;
    try { await gradeAnswerWithPolicy(question, "Synthetic", fastPolicy); } catch (e) { caughtDaily = e; }
    expect(t1).toHaveBeenCalledTimes(1);
    expect(classifyGradingError(caughtDaily)).toEqual({ category: "quota_exhausted", httpStatus: 429 });

    const zeroDetails = [{
      "@type": "type.googleapis.com/google.rpc.QuotaFailure",
      violations: [{ quotaId: "GenerateRequestsPerMinutePerProjectPerModel", quotaValue: "0", description: "limit: 0" }],
    }];
    const t2 = withMockGoogle(async () => jsonResponse(googleErr(429, "RESOURCE_EXHAUSTED", "Quota is zero", zeroDetails), 429));
    let caughtZero: unknown;
    try { await gradeAnswerWithPolicy(question, "Synthetic", fastPolicy); } catch (e) { caughtZero = e; }
    expect(t2).toHaveBeenCalledTimes(1);
    expect(classifyGradingError(caughtZero)).toEqual({ category: "quota_exhausted", httpStatus: 429 });
  });

  it("retries unknown 429 metadata conservatively once", async () => {
    const t = withMockGoogle(async () => jsonResponse('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","message":"Busy"}}', 429));
    await expect(gradeAnswerWithPolicy(question, "Synthetic", fastPolicy)).rejects.toBeTruthy();
    expect(t).toHaveBeenCalledTimes(2);
  });

  it("honors google.rpc.RetryInfo delay and rejects RetryInfo exceeding remaining deadline", async () => {
    const retryInfoShort = [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "0.025s" }];
    const t1 = withMockGoogle(async (n) =>
      n === 1
        ? jsonResponse(googleErr(429, "RESOURCE_EXHAUSTED", "Rate limited", retryInfoShort), 429)
        : jsonResponse(validBody(3)),
    );
    const telemetry = emptyTelemetry();
    const res = await captureTelemetry(() => gradeAnswerWithPolicy(question, "Synthetic", fastPolicy), telemetry);
    expect(res.score).toBe(3);
    expect(t1).toHaveBeenCalledTimes(2);
    expect(telemetry.attemptOutcomes?.[0]).toMatchObject({ retryAfterMs: 25, backoffSource: "retry_info" });

    const retryInfoTooLong = [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "30s" }];
    const t2 = withMockGoogle(async () =>
      jsonResponse(googleErr(429, "RESOURCE_EXHAUSTED", "Wait 30s", retryInfoTooLong), 429),
    );
    const start = performance.now();
    await expect(gradeAnswerWithPolicy(question, "Synthetic", fastPolicy)).rejects.toBeTruthy();
    expect(t2).toHaveBeenCalledTimes(1);
    expect(performance.now() - start).toBeLessThan(150);
  });

  it("selects conservative 2-5s jittered backoff for default policy on 429 without provider delay", () => {
    const d = classifyRetryEligibility({ statusCode: 429, message: "You exceeded your current quota" });
    expect(d.retryable).toBe(true);
    expect(selectRetryBackoff(d, CANDIDATE_V2_POLICY, () => 0)).toEqual({ waitMs: 2_000, source: "rate_limit_jitter" });
    expect(selectRetryBackoff(d, CANDIDATE_V2_POLICY, () => 0.999999)).toEqual({ waitMs: 5_000, source: "rate_limit_jitter" });
  });

  it("keeps permanent 401/403/404 unretried and tracks partial failed-attempt cost as unknown", async () => {
    const tAuth = withMockGoogle(async () => jsonResponse(googleErr(403, "PERMISSION_DENIED", "Forbidden"), 403));
    await expect(gradeAnswerWithPolicy(question, "Synthetic", fastPolicy)).rejects.toBeTruthy();
    expect(tAuth).toHaveBeenCalledTimes(1);

    const tRecover = withMockGoogle(async (n) =>
      n === 1
        ? jsonResponse(googleErr(429, "RESOURCE_EXHAUSTED", "You exceeded your current quota"), 429)
        : jsonResponse(validBody(3)),
    );
    const evalOut = await runEvaluation({
      questions: [question],
      answers: [{ id: "synth-429-rec", questionId: "q1", answer: "Synthetic", professorScore: 3 }],
      grade: (q, a) => gradeAnswerWithPolicy(q, a, fastPolicy),
      model: "google:gemini-3.5-flash-lite",
      subset: "development",
      outputRoot: mkdtempSync(join(tmpdir(), "scholera-v21-partial-")),
      provenance: { test: "partial-cost" },
      pricing,
    });
    expect(tRecover).toHaveBeenCalledTimes(2);
    expect(evalOut.summary.cost.totalEstimatedUsd).toBeNull();
    expect(evalOut.summary.cost.partialUsageCount).toBe(1);
    expect(evalOut.summary.cost.observedEstimatedUsd).toBeGreaterThan(0);
  });

  it("captures evaluation pacing separately from grading latency and records pacing provenance", async () => {
    const args = parseEvaluationArgs(["--mode", "candidate", "--pacing-ms", "25"]);
    const pacing = resolveEvaluationPacing(args);
    expect(pacing).toMatchObject({ minIntervalMs: 25, source: "cli-pacing-ms", configuredRpmLimit: null });
    expect(resolveEvaluationPacing(parseEvaluationArgs(["--rpm-limit", "15"]))).toMatchObject({ minIntervalMs: 4000, source: "cli-rpm-limit", configuredRpmLimit: 15 });
    expect(() => parseEvaluationArgs(["--pacing-ms", "100", "--rpm-limit", "15"])).toThrow();
    expect(() => parseEvaluationArgs(["--rpm-limit", "0"])).toThrow();

    const evalOut = await runEvaluation({
      questions: [question],
      answers: [
        { id: "p1", questionId: "q1", answer: "Synthetic 1", professorScore: 3 },
        { id: "p2", questionId: "q1", answer: "Synthetic 2", professorScore: 3 },
        { id: "p3", questionId: "q1", answer: "Synthetic 3", professorScore: 3 },
      ],
      grade: async () => {
        await new Promise((r) => setTimeout(r, 5));
        return { score: 3, raw: '{"score":3}' };
      },
      model: "google:gemini-3.5-flash-lite",
      subset: "development",
      outputRoot: mkdtempSync(join(tmpdir(), "scholera-v21-pacing-")),
      provenance: { test: "pacing" },
      pacing,
    });
    const runJson = JSON.parse(readFileSync(join(evalOut.directory, "run.json"), "utf8"));
    const rows = readFileSync(join(evalOut.directory, "results.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(runJson.pacing).toEqual(pacing);
    expect(rows[0].pacingDelayMs).toBe(0);
    expect(rows[1].pacingDelayMs).toBeGreaterThan(0);
    expect(evalOut.summary.pacing.pacedCallCount).toBe(2);
    expect(evalOut.summary.pacing.totalPacingDelayMs).toBeGreaterThan(0);
    expect(evalOut.summary.latency.averageMs).toBeLessThan(20);
    expect(evalOut.summary.pacing.totalBatchWallClockMs).toBeGreaterThanOrEqual(45);
    expect(evalOut.summary.pacing.effectiveThroughputGradesPerSec).toBeGreaterThan(0);
  });
});
