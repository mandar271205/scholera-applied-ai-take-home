import { AsyncLocalStorage } from "node:async_hooks";
import { generateText, type LanguageModelUsage, type NoObjectGeneratedError } from "ai";
import type { ReviewInfo } from './selective-verification';

export type AttemptOutcome =
  | "valid"
  | "invalid_structured_output"
  | "no_structured_output"
  | "safety_refusal"
  | "timeout"
  | "api_error";

export type AttemptRecord = {
  attempt: number;
  outcome: AttemptOutcome;
  httpStatus: number | null;
  finishReason: string | null;
  responseModel: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  cachedInputTokens: number | null;
  cacheWriteTokens: number | null;
  reasoningTokens: number | null;
  totalTokens: number | null;
  latencyMs: number;
  retryAfterMs: number | null;
  retryable: boolean;
  reason?: string | null;
  backoffMs?: number;
  backoffSource?: string;
};

export type UsageCompleteness = "complete" | "partial" | "unavailable";

export type Telemetry = {
  review?: ReviewInfo;
  inputTokens: number | null; outputTokens: number | null; cachedInputTokens: number | null;
  cacheWriteTokens: number | null; reasoningTokens: number | null; totalTokens: number | null;
  finishReason: string | null; responseModel: string | null;
  sdkCalls: number; completedSteps: number | null; requestCount: number | null; retryCount: number | null;
  applicationRetries: number | null;
  attemptOutcomes: AttemptRecord[] | null;
  recoveredByRetry: boolean | null;
  usageCompleteness: UsageCompleteness | null;
  retryLatencyMs: number | null;
};
const context = new AsyncLocalStorage<Telemetry>();
export const emptyTelemetry = (): Telemetry => ({
  inputTokens:null, outputTokens:null, cachedInputTokens:null, cacheWriteTokens:null,
  reasoningTokens:null, totalTokens:null, finishReason:null, responseModel:null,
  sdkCalls:0, completedSteps:null, requestCount:null, retryCount:null,
  applicationRetries:null, attemptOutcomes:null, recoveredByRetry:null, usageCompleteness:null,
  retryLatencyMs:null,
});
export function captureTelemetry<T>(work: () => Promise<T>, telemetry: Telemetry): Promise<T> { return context.run(telemetry, work); }
export function usageFields(usage?: LanguageModelUsage) {
  return { inputTokens:usage?.inputTokens ?? null, outputTokens:usage?.outputTokens ?? null,
    cachedInputTokens:usage?.inputTokenDetails?.cacheReadTokens ?? null,
    cacheWriteTokens:usage?.inputTokenDetails?.cacheWriteTokens ?? null,
    reasoningTokens:usage?.outputTokenDetails?.reasoningTokens ?? null, totalTokens:usage?.totalTokens ?? null };
}
// Pass options through unchanged: no prompt, sampling, timeout, retry or provider changes.
export async function trackedGenerateText(options: Parameters<typeof generateText>[0]) {
  const telemetry = context.getStore();
  if (telemetry) telemetry.sdkCalls++;
  const result = await generateText(options);
  if (telemetry) Object.assign(telemetry, usageFields(result.totalUsage ?? result.usage), {
    finishReason:result.finishReason ?? null, responseModel:result.response?.modelId ?? null,
    completedSteps:result.steps?.length ?? null,
  });
  return result;
}

// Candidate-only: preserve usage from SDK structured validation failures. This
// records the one existing attempt; it neither invokes a model nor adds tokens
// to a successful result. Baseline's call/exception behavior is unchanged.
export function recordStructuredOutputFailure(error: NoObjectGeneratedError) {
  const telemetry = context.getStore();
  if (telemetry) Object.assign(telemetry, usageFields(error.usage), {
    finishReason: error.finishReason ?? null,
    responseModel: error.response?.modelId ?? null,
  });
}

function sumOptional(values: (number | null)[]): number | null {
  let seen = false;
  let sum = 0;
  for (const v of values) {
    if (v !== null) {
      seen = true;
      sum += v;
    }
  }
  return seen ? sum : null;
}

function sumIfAllKnown(attempts: AttemptRecord[], pick: (a: AttemptRecord) => number | null): number | null {
  const withUsage = attempts.filter((a) => a.inputTokens !== null && a.outputTokens !== null);
  if (withUsage.length === 0) return null;
  if (withUsage.some((a) => pick(a) === null)) return null;
  return withUsage.reduce((sum, a) => sum + pick(a)!, 0);
}

export function finalizeCandidateTelemetry(attempts: AttemptRecord[], completedStepsTotal: number | null) {
  const telemetry = context.getStore();
  if (!telemetry) return;
  const withUsage = attempts.filter((a) => a.inputTokens !== null && a.outputTokens !== null);
  const usageCompleteness: UsageCompleteness =
    attempts.length > 0 && withUsage.length === attempts.length
      ? "complete"
      : withUsage.length > 0
        ? "partial"
        : "unavailable";
  const last = attempts.at(-1);
  const retryLatencyMs = attempts.length > 1
    ? attempts.slice(0, -1).reduce((s, a) => s + a.latencyMs + (a.backoffMs ?? 0), 0)
    : 0;
  Object.assign(telemetry, {
    inputTokens: sumOptional(attempts.map((a) => a.inputTokens)),
    outputTokens: sumOptional(attempts.map((a) => a.outputTokens)),
    cachedInputTokens: sumIfAllKnown(attempts, (a) => a.cachedInputTokens),
    cacheWriteTokens: sumOptional(attempts.map((a) => a.cacheWriteTokens)),
    reasoningTokens: sumIfAllKnown(attempts, (a) => a.reasoningTokens),
    totalTokens: sumOptional(attempts.map((a) => a.totalTokens)),
    finishReason: last?.finishReason ?? null,
    responseModel: last?.responseModel ?? null,
    completedSteps: completedStepsTotal,
    applicationRetries: Math.max(0, attempts.length - 1),
    attemptOutcomes: attempts,
    recoveredByRetry: attempts.length > 1 && last?.outcome === "valid",
    usageCompleteness,
    retryLatencyMs,
  });
}
// Nested captures keep first-pass and verifier costs independently auditable.
export function publishTelemetry(primary: Telemetry, review: ReviewInfo) {
  const outer = context.getStore();
  if (!outer) return;
  Object.assign(outer, primary);
  const verifier = review.verifierTelemetry;
  if (verifier) {
    finalizeCandidateTelemetry([...(primary.attemptOutcomes ?? []), ...(verifier.attemptOutcomes ?? [])],
      (primary.completedSteps ?? 0) + (verifier.completedSteps ?? 0));
    outer.sdkCalls = primary.sdkCalls + verifier.sdkCalls;
    outer.applicationRetries = primary.applicationRetries;
    outer.recoveredByRetry = primary.recoveredByRetry;
    outer.retryLatencyMs = primary.retryLatencyMs;
  }
  outer.review = review;
}
export type Pricing = { model: string; source: string; date: string; inputUsdPerMillion: number; outputUsdPerMillion: number; cachedInputUsdPerMillion?: number };
export function validatePricing(value: unknown): Pricing {
  const p = value as Pricing;
  if (!p || typeof p.model!=="string" || !p.model || typeof p.source!=="string" || !p.source || typeof p.date!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(p.date)) throw new Error("Pricing requires model, source and YYYY-MM-DD date");
  for (const x of [p.inputUsdPerMillion,p.outputUsdPerMillion,...(p.cachedInputUsdPerMillion===undefined?[]:[p.cachedInputUsdPerMillion])]) if (typeof x!=="number" || !Number.isFinite(x) || x<0) throw new Error("Pricing rates must be nonnegative finite numbers");
  return p;
}
export function estimateObservedCost(t: Telemetry, model: string, pricing?: Pricing): number | null {
  if (!pricing || pricing.model!==model || t.inputTokens===null || t.outputTokens===null) return null;
  if ([t.inputTokens,t.outputTokens,t.cachedInputTokens,t.cacheWriteTokens,t.reasoningTokens,t.totalTokens].some(v=>v!==null && (!Number.isInteger(v) || v<0))) return null;
  if (t.cachedInputTokens!==null && t.cachedInputTokens>t.inputTokens) return null;
  if (t.reasoningTokens!==null && t.reasoningTokens>t.outputTokens) return null;
  if (t.totalTokens!==null && t.totalTokens!==t.inputTokens+t.outputTokens) return null;
  // Cache creation/storage has no configured rate; do not guess its price.
  if (t.cacheWriteTokens!==null && t.cacheWriteTokens>0) return null;
  let inputCost = t.inputTokens * pricing.inputUsdPerMillion;
  if (pricing.cachedInputUsdPerMillion!==undefined) {
    if (t.cachedInputTokens===null || t.cachedInputTokens>t.inputTokens) return null;
    inputCost = (t.inputTokens-t.cachedInputTokens)*pricing.inputUsdPerMillion+t.cachedInputTokens*pricing.cachedInputUsdPerMillion;
  } else if (t.cachedInputTokens!==0) return null;
  // SDK outputTokens already includes reasoningTokens.
  return (inputCost+t.outputTokens*pricing.outputUsdPerMillion)/1_000_000;
}
export function estimateCost(t: Telemetry, model: string, pricing?: Pricing): number | null {
  if (t.usageCompleteness === "partial" || t.usageCompleteness === "unavailable") return null;
  return estimateObservedCost(t, model, pricing);
}
export function latencySummary(values: number[]) {
  const sorted=[...values].sort((a,b)=>a-b);
  const percentile=(p:number)=>sorted.length ? sorted[Math.max(0,Math.ceil(p*sorted.length)-1)] : null;
  return { count:values.length, averageMs:values.length ? values.reduce((a,b)=>a+b,0)/values.length : null, p50Ms:percentile(.5), p95Ms:percentile(.95), method:"nearest rank" };
}
