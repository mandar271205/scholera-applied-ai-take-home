import { describe, expect, vi } from "vitest";
import { clockTest as it } from "./fake-clock";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const { modelFactory } = vi.hoisted(() => ({ modelFactory: vi.fn() }));
vi.mock("../src/model", () => ({ getModel: modelFactory }));
import { gradeAnswer, gradeAnswerWithPolicy, type GradeResult } from "../src/grader";
import { captureTelemetry, emptyTelemetry, validatePricing } from "../src/telemetry";
import { runEvaluation } from "../src/evaluation";
import { parseEvaluationArgs, parseEvaluationPanel } from "../src/eval-config";
import type { Question } from "../src/data";
import { CANDIDATE_V2_POLICY, type ReliabilityPolicy } from "../src/candidate-reliability";

const question: Question = {
  id: "q2",
  text: "When would you pick a linked list over an array? Give one real reason.",
  rubricSummary: "Cheap inserts and deletes.",
};
const validBody = (score = 3, usage = { promptTokenCount: 100, candidatesTokenCount: 20, thoughtsTokenCount: 5, totalTokenCount: 125, cachedContentTokenCount: 10 }) =>
  JSON.stringify({
    candidates: [{
      content: {
        role: "model",
        parts: [{
          text: JSON.stringify({
            score,
            demonstratedConcepts: ["Avoids shifting elements on front insertion"],
            missingCriteria: ["Does not name the random-access downside"],
            explanation: "Explains insertion cost advantage; omits access downside.",
          }),
        }],
      },
      finishReason: "STOP",
      index: 0,
    }],
    usageMetadata: usage,
    modelVersion: "gemini-3.5-flash-lite",
    responseId: "offline-v2-response",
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
  attemptTimeoutMs: 60,
  totalDeadlineMs: 180,
  defaultRetryDelayMs: 5,
  rateLimitBackoffMinMs: 10,
  rateLimitBackoffMaxMs: 20,
  minRetryBudgetMs: 15,
};

const pricing = validatePricing(JSON.parse(readFileSync("experiments/pricing.json", "utf8")));

describe("Candidate V2 bounded reliability & fault injection (real AI SDK + Google adapter)", () => {
  it("1. succeeds on first attempt with single SDK call and complete telemetry", async () => {
    const transport = withMockGoogle(async () => jsonResponse(validBody(3)));
    const telemetry = emptyTelemetry();
    const compatible: (q: Question, a: string) => Promise<GradeResult> = gradeAnswer;
    const result = await captureTelemetry(() => compatible(question, "Synthetic answer"), telemetry);
    expect(result.score).toBe(3);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(telemetry).toMatchObject({
      sdkCalls: 1,
      applicationRetries: 0,
      recoveredByRetry: false,
      usageCompleteness: "complete",
      inputTokens: 100,
      outputTokens: 25,
      reasoningTokens: 5,
      cachedInputTokens: 10,
      totalTokens: 125,
      requestCount: null,
      retryCount: null,
    });
  });

  it("2. recovers from temporary 429 honoring retry-after without SDK retry multiplication", async () => {
    const transport = withMockGoogle(async (n) =>
      n === 1
        ? jsonResponse(googleErr(429, "RESOURCE_EXHAUSTED", "Rate limit exceeded; retry shortly."), 429, { "retry-after-ms": "15" })
        : jsonResponse(validBody(2)),
    );
    const telemetry = emptyTelemetry();
    const start = performance.now();
    const result = await captureTelemetry(() => gradeAnswerWithPolicy(question, "Synthetic", fastPolicy), telemetry);
    expect(performance.now() - start).toBeGreaterThanOrEqual(10);
    expect(result.score).toBe(2);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(telemetry.sdkCalls).toBe(2);
    expect(telemetry.applicationRetries).toBe(1);
    expect(telemetry.recoveredByRetry).toBe(true);
    expect(telemetry.usageCompleteness).toBe("partial");
    expect(telemetry.attemptOutcomes?.map((a) => a.outcome)).toEqual(["api_error", "valid"]);
    expect(telemetry.attemptOutcomes?.[0].retryAfterMs).toBe(15);
  });

  it("3. does not retry permanent quota exhaustion (429 daily/zero-limit)", async () => {
    const details = [{ "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel", quotaValue: "0" }] }];
    const transport = withMockGoogle(async () =>
      jsonResponse(googleErr(429, "RESOURCE_EXHAUSTED", "You exceeded your current quota, please check your plan and billing details.", details), 429),
    );
    const telemetry = emptyTelemetry();
    await expect(captureTelemetry(() => gradeAnswerWithPolicy(question, "Synthetic", fastPolicy), telemetry)).rejects.toBeTruthy();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(telemetry.sdkCalls).toBe(1);
    expect(telemetry.applicationRetries).toBe(0);
    expect(telemetry.attemptOutcomes?.[0].retryable).toBe(false);
  });

  it("4. recovers from temporary 5xx (503) and marks partial usage / null complete cost in runEvaluation", async () => {
    const transport = withMockGoogle(async (n) =>
      n === 1
        ? jsonResponse(googleErr(503, "UNAVAILABLE", "Service temporarily unavailable"), 503)
        : jsonResponse(validBody(4)),
    );
    const evalOut = await runEvaluation({
      questions: [question],
      answers: [{ id: "synth-503", questionId: "q2", answer: "Synthetic response", professorScore: 4 }],
      grade: (q, a) => gradeAnswerWithPolicy(q, a, fastPolicy),
      model: "google:gemini-3.5-flash-lite",
      subset: "development",
      outputRoot: mkdtempSync(join(tmpdir(), "scholera-v2-503-")),
      provenance: { test: "503-recovery" },
      pricing,
    });
    expect(transport).toHaveBeenCalledTimes(2);
    expect(evalOut.summary.overall.exactAgreement.value).toBe(1);
    expect(evalOut.summary.reliability).toEqual({ sdkCallsTotal: 2, applicationRetriesTotal: 1, recoveredByRetryCount: 1 });
    expect(evalOut.summary.cost.totalEstimatedUsd).toBeNull();
    expect(evalOut.summary.cost.partialUsageCount).toBe(1);
    expect(evalOut.summary.cost.observedEstimatedUsd).toBeGreaterThan(0);
    const row = JSON.parse(readFileSync(join(evalOut.directory, "results.jsonl"), "utf8"));
    expect(row.estimatedUsd).toBeNull();
    expect(row.observedEstimatedUsd).toBeGreaterThan(0);
  });

  it("5. recovers from transient network failure (ECONNRESET)", async () => {
    const transport = withMockGoogle(async (n) => {
      if (n === 1) throw Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });
      return jsonResponse(validBody(3));
    });
    const telemetry = emptyTelemetry();
    const res = await captureTelemetry(() => gradeAnswerWithPolicy(question, "Synthetic", fastPolicy), telemetry);
    expect(res.score).toBe(3);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(telemetry.recoveredByRetry).toBe(true);
  });

  it("6. aborts underlying fetch request on attempt timeout and recovers on retry", async () => {
    let abortedCount = 0;
    const transport = withMockGoogle(async (n, init) => {
      if (n === 1) {
        return await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            abortedCount++;
            reject(init.signal!.reason ?? Object.assign(new Error("Aborted"), { name: "AbortError" }));
          });
        });
      }
      return jsonResponse(validBody(3));
    });
    const telemetry = emptyTelemetry();
    const res = await captureTelemetry(() => gradeAnswerWithPolicy(question, "Synthetic", fastPolicy), telemetry);
    expect(abortedCount).toBe(1);
    expect(res.score).toBe(3);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(telemetry.attemptOutcomes?.map((a) => a.outcome)).toEqual(["timeout", "valid"]);
  });

  it("7. enforces total deadline exhaustion and rejects oversized retry-after", async () => {
    const tightPolicy: ReliabilityPolicy = { ...fastPolicy, attemptTimeoutMs: 40, totalDeadlineMs: 55, defaultRetryDelayMs: 5, minRetryBudgetMs: 25 };
    let aborted = 0;
    const transport = withMockGoogle(async (_n, init) =>
      await new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          aborted++;
          reject(init.signal!.reason ?? new Error("aborted"));
        });
      }),
    );
    const telemetry = emptyTelemetry();
    await expect(captureTelemetry(() => gradeAnswerWithPolicy(question, "Synthetic", tightPolicy), telemetry)).rejects.toMatchObject({ name: "TimeoutError" });
    expect(aborted).toBe(1);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(telemetry.applicationRetries).toBe(0);

    // Oversized retry-after exceeds total deadline -> fails immediately without sleeping 60s
    const start = performance.now();
    const t2 = withMockGoogle(async () => jsonResponse(googleErr(429, "RESOURCE_EXHAUSTED", "Slow down"), 429, { "retry-after": "60" }));
    await expect(gradeAnswerWithPolicy(question, "Synthetic", fastPolicy)).rejects.toBeTruthy();
    expect(performance.now() - start).toBeLessThan(150);
    expect(t2).toHaveBeenCalledTimes(1);
  });

  it("8. does not retry permanent 401/403 authentication errors", async () => {
    const transport = withMockGoogle(async () => jsonResponse(googleErr(401, "UNAUTHENTICATED", "Invalid key"), 401));
    await expect(gradeAnswerWithPolicy(question, "Synthetic", fastPolicy)).rejects.toBeTruthy();
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("9. does not retry unsupported model 404/400 errors", async () => {
    const transport = withMockGoogle(async () => jsonResponse(googleErr(404, "NOT_FOUND", "Model not found"), 404));
    await expect(gradeAnswerWithPolicy(question, "Synthetic", fastPolicy)).rejects.toBeTruthy();
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("10. recovers from malformed structured output on attempt 1 with aggregated complete usage", async () => {
    const transport = withMockGoogle(async (n) =>
      n === 1
        ? jsonResponse(JSON.stringify({
            candidates: [{ content: { role: "model", parts: [{ text: '{"score": 3' }] }, finishReason: "STOP", index: 0 }],
            usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 10, thoughtsTokenCount: 0, totalTokenCount: 110, cachedContentTokenCount: 0 },
            modelVersion: "gemini-3.5-flash-lite",
          }))
        : jsonResponse(validBody(3)),
    );
    const telemetry = emptyTelemetry();
    const res = await captureTelemetry(() => gradeAnswerWithPolicy(question, "Synthetic", fastPolicy), telemetry);
    expect(res.score).toBe(3);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(telemetry).toMatchObject({
      sdkCalls: 2,
      applicationRetries: 1,
      recoveredByRetry: true,
      usageCompleteness: "complete",
      inputTokens: 200,
      outputTokens: 35,
      cachedInputTokens: 10,
      reasoningTokens: 5,
      totalTokens: 235,
    });
  });

  it("11. returns null (never 0 or first-digit fallback) after repeated invalid outputs", async () => {
    const transport = withMockGoogle(async () =>
      jsonResponse(JSON.stringify({
        candidates: [{ content: { role: "model", parts: [{ text: "Score: 4/5" }] }, finishReason: "STOP", index: 0 }],
        usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 5, thoughtsTokenCount: 0, totalTokenCount: 55, cachedContentTokenCount: 0 },
        modelVersion: "gemini-3.5-flash-lite",
      })),
    );
    const telemetry = emptyTelemetry();
    const res = await captureTelemetry(() => gradeAnswerWithPolicy(question, "Synthetic", fastPolicy), telemetry);
    expect(res).toEqual({ score: null, raw: "Score: 4/5" });
    expect(transport).toHaveBeenCalledTimes(2);
    expect(telemetry.inputTokens).toBe(100);
    expect(telemetry.outputTokens).toBe(10);
    expect(telemetry.recoveredByRetry).toBe(false);
  });

  it("12. does not retry provider safety refusal and returns score null", async () => {
    const transport = withMockGoogle(async () =>
      jsonResponse(JSON.stringify({
        candidates: [{ content: { role: "model", parts: [] }, finishReason: "SAFETY", index: 0 }],
        usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 0, totalTokenCount: 50 },
        modelVersion: "gemini-3.5-flash-lite",
      })),
    );
    const telemetry = emptyTelemetry();
    const res = await captureTelemetry(() => gradeAnswerWithPolicy(question, "Synthetic", fastPolicy), telemetry);
    expect(res.score).toBeNull();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(telemetry.attemptOutcomes?.[0].outcome).toBe("safety_refusal");
  });

  it("13. enforces combined retry budget across mixed transient + invalid failures (max 2 calls)", async () => {
    const transport = withMockGoogle(async (n) => {
      if (n === 1) return jsonResponse(googleErr(503, "UNAVAILABLE", "Transient"), 503);
      return jsonResponse(JSON.stringify({
        candidates: [{ content: { role: "model", parts: [{ text: '{"score":99}' }] }, finishReason: "STOP", index: 0 }],
        usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 5, totalTokenCount: 55 },
        modelVersion: "gemini-3.5-flash-lite",
      }));
    });
    const telemetry = emptyTelemetry();
    const res = await captureTelemetry(() => gradeAnswerWithPolicy(question, "Synthetic", fastPolicy), telemetry);
    expect(res.score).toBeNull();
    expect(transport).toHaveBeenCalledTimes(2);
    expect(telemetry.applicationRetries).toBe(1);
    expect(telemetry.attemptOutcomes?.map((a) => a.outcome)).toEqual(["api_error", "invalid_structured_output"]);
  });

  it("14. prevents SDK + application retry multiplication on repeated 503s (max 2 HTTP requests)", async () => {
    const transport = withMockGoogle(async () => jsonResponse(googleErr(503, "UNAVAILABLE", "Still down"), 503));
    const telemetry = emptyTelemetry();
    await expect(captureTelemetry(() => gradeAnswerWithPolicy(question, "Synthetic", fastPolicy), telemetry)).rejects.toBeTruthy();
    expect(transport).toHaveBeenCalledTimes(2);
    expect(telemetry.sdkCalls).toBe(2);
    expect(telemetry.applicationRetries).toBe(1);
    expect(telemetry.requestCount).toBeNull();
    expect(telemetry.retryCount).toBeNull();
  });

  it("15. checks default policy bounds and development-only panel validation", () => {
    expect(CANDIDATE_V2_POLICY).toEqual({
      maxAttempts: 2,
      attemptTimeoutMs: 20_000,
      totalDeadlineMs: 45_000,
      defaultRetryDelayMs: 500,
      rateLimitBackoffMinMs: 2_000,
      rateLimitBackoffMaxMs: 5_000,
      minRetryBudgetMs: 1_000,
    });
    expect(() => parseEvaluationArgs(["--subset", "holdout", "--allow-holdout", "--panel", "experiments/repeatability-panel.json"])).toThrow("development");
    expect(() => parseEvaluationPanel(JSON.stringify({ answerIds: ["a02"] }), ["a01"], "fp")).toThrow("non-development");
    expect(() => parseEvaluationPanel(JSON.stringify({ answerIds: ["a01", "a01"] }), ["a01"], "fp")).toThrow("duplicate");
    expect(() => parseEvaluationPanel(JSON.stringify({ answerIds: ["a01"], splitFingerprint: "wrong" }), ["a01"], "fp")).toThrow("splitFingerprint");
  });
});
