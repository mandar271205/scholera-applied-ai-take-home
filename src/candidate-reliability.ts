import { APICallError, NoObjectGeneratedError, RetryError, type LanguageModelUsage } from "ai";
import { usageFields, type AttemptRecord, type AttemptOutcome } from "./telemetry";

export type ReliabilityPolicy = {
  maxAttempts: number;
  attemptTimeoutMs: number;
  totalDeadlineMs: number;
  defaultRetryDelayMs: number;
  rateLimitBackoffMinMs: number;
  rateLimitBackoffMaxMs: number;
  minRetryBudgetMs: number;
  exponentialBackoff?: boolean;
};

export const CANDIDATE_V2_POLICY: ReliabilityPolicy = {
  maxAttempts: 2,
  attemptTimeoutMs: 20_000,
  totalDeadlineMs: 45_000,
  defaultRetryDelayMs: 500,
  rateLimitBackoffMinMs: 2_000,
  rateLimitBackoffMaxMs: 5_000,
  minRetryBudgetMs: 1_000,
};

export const CANDIDATE_V4_POLICY: ReliabilityPolicy = {
  ...CANDIDATE_V2_POLICY, maxAttempts: 3, defaultRetryDelayMs: 2_000,
  exponentialBackoff: true,
};

export const CANDIDATE_VNEXT_POLICY: ReliabilityPolicy = CANDIDATE_V4_POLICY;

export class CandidateTimeoutError extends Error {
  readonly code = "ETIMEDOUT";
  constructor(message: string) {
    super(message);
    this.name = "TimeoutError";
  }
}

export type BackoffSource = "none" | "retry_after" | "retry_info" | "rate_limit_jitter" | "transient_default";

export type RetryDecision = {
  retryable: boolean;
  reason: string;
  httpStatus: number | null;
  retryAfterMs: number | null;
  retryDelaySource: "retry_after" | "retry_info" | null;
};

const NETWORK_ERROR_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ETIMEDOUT",
  "EPIPE",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
]);

function readHeaderCaseInsensitive(headers: Record<string, string> | undefined, target: string): string | undefined {
  if (!headers) return undefined;
  const lower = target.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) return value;
  }
  return undefined;
}

export function parseRetryAfterMs(headers?: Record<string, string>, nowMs = Date.now()): number | null {
  const retryAfterMsRaw = readHeaderCaseInsensitive(headers, "retry-after-ms");
  if (retryAfterMsRaw !== undefined) {
    const parsedMs = Number(retryAfterMsRaw.trim());
    if (Number.isFinite(parsedMs) && parsedMs >= 0) return Math.ceil(parsedMs);
  }
  const retryAfterRaw = readHeaderCaseInsensitive(headers, "retry-after");
  if (retryAfterRaw !== undefined) {
    const trimmed = retryAfterRaw.trim();
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
      const sec = Number(trimmed);
      if (Number.isFinite(sec) && sec >= 0) return Math.ceil(sec * 1_000);
    }
    const timestamp = Date.parse(trimmed);
    if (Number.isFinite(timestamp)) return Math.max(0, timestamp - nowMs);
  }
  return null;
}

function parseGoogleRetryDelayValue(retryDelay: unknown): number | null {
  if (typeof retryDelay === "string") {
    const trimmed = retryDelay.trim();
    const msMatch = trimmed.match(/^(\d+(?:\.\d+)?)ms$/i);
    if (msMatch) {
      const val = Number(msMatch[1]);
      return Number.isFinite(val) && val >= 0 ? Math.ceil(val) : null;
    }
    const secMatch = trimmed.match(/^(\d+(?:\.\d+)?)s$/i);
    if (secMatch) {
      const val = Number(secMatch[1]);
      return Number.isFinite(val) && val >= 0 ? Math.ceil(val * 1_000) : null;
    }
  } else if (retryDelay && typeof retryDelay === "object" && !Array.isArray(retryDelay)) {
    const obj = retryDelay as { seconds?: unknown; nanos?: unknown };
    const seconds = typeof obj.seconds === "number" ? obj.seconds : typeof obj.seconds === "string" ? Number(obj.seconds) : 0;
    const nanos = typeof obj.nanos === "number" ? obj.nanos : 0;
    if (Number.isFinite(seconds) && Number.isFinite(nanos) && seconds >= 0 && nanos >= 0) {
      return Math.ceil(seconds * 1_000 + nanos / 1_000_000);
    }
  }
  return null;
}

export function parseRetryInfoMs(caught: unknown): number | null {
  const err = caught as { data?: unknown } | null;
  const data = err?.data as { error?: { details?: unknown } } | undefined;
  const details = Array.isArray(data?.error?.details) ? data.error.details : [];
  for (const detail of details) {
    const d = detail as { "@type"?: unknown; retryDelay?: unknown } | null;
    if (typeof d?.["@type"] === "string" && d["@type"].includes("RetryInfo")) {
      const ms = parseGoogleRetryDelayValue(d.retryDelay);
      if (ms !== null) return ms;
    }
  }
  return null;
}

type QuotaClassification = "transient_rate_limit" | "zero_quota" | "daily_quota_exhausted" | "ambiguous_rate_limit";

export function classifyGoogle429Quota(caught: unknown): QuotaClassification {
  const err = caught as { data?: unknown } | null;
  const data = err?.data as { error?: { details?: unknown } } | undefined;
  const details = Array.isArray(data?.error?.details) ? data.error.details : [];

  let sawPerMinute = false;
  let sawDaily = false;
  let sawZero = false;

  for (const detail of details) {
    const d = detail as { "@type"?: unknown; violations?: unknown } | null;
    if (typeof d?.["@type"] !== "string" || !d["@type"].includes("QuotaFailure")) continue;
    const violations = Array.isArray(d.violations) ? d.violations : [];
    for (const v of violations) {
      const item = v as { quotaId?: unknown; quotaMetric?: unknown; description?: unknown; quotaValue?: unknown } | null;
      const qid = typeof item?.quotaId === "string" ? item.quotaId.toLowerCase() : "";
      const metric = typeof item?.quotaMetric === "string" ? item.quotaMetric.toLowerCase() : "";
      const desc = typeof item?.description === "string" ? item.description.toLowerCase() : "";
      const combined = `${qid} ${metric} ${desc}`;

      const isZeroValue =
        item?.quotaValue === "0" ||
        item?.quotaValue === 0 ||
        /\blimit\s*[:=]\s*0\b/.test(desc);
      if (isZeroValue) sawZero = true;

      if (combined.includes("perminute") || combined.includes("per_minute") || /\b(rpm|tpm)\b/.test(combined)) {
        sawPerMinute = true;
      } else if (combined.includes("perday") || combined.includes("per_day") || combined.includes("daily") || /\b(rpd|tpd)\b/.test(combined)) {
        sawDaily = true;
      }
    }
  }

  // Zero available quota is never transiently recoverable.
  if (sawZero) return "zero_quota";
  // Explicit daily quota exhaustion without a per-minute violation is non-retryable.
  if (sawDaily && !sawPerMinute) return "daily_quota_exhausted";
  if (sawPerMinute) return "transient_rate_limit";
  // Generic wording like "exceeded your current quota" without explicit permanent
  // QuotaFailure evidence is treated as ambiguous and allowed one bounded retry.
  return "ambiguous_rate_limit";
}

export function classifyRetryEligibility(caught: unknown, nowMs = Date.now(), depth = 0): RetryDecision {
  if (RetryError.isInstance(caught) && depth < 3 && caught.lastError !== undefined) {
    return classifyRetryEligibility(caught.lastError, nowMs, depth + 1);
  }
  const value = caught as {
    statusCode?: unknown;
    name?: unknown;
    code?: unknown;
    isRetryable?: unknown;
    responseHeaders?: Record<string, string>;
    cause?: unknown;
  } | null;

  const status = typeof value?.statusCode === "number" && Number.isInteger(value.statusCode) ? value.statusCode : null;
  const headerDelay = parseRetryAfterMs(value?.responseHeaders, nowMs);
  const infoDelay = parseRetryInfoMs(caught);
  const retryAfterMs = headerDelay !== null ? headerDelay : infoDelay;
  const retryDelaySource = headerDelay !== null ? "retry_after" : infoDelay !== null ? "retry_info" : null;

  if (status === 401 || status === 403 || value?.name === "AI_LoadAPIKeyError") {
    return { retryable: false, reason: "authentication_or_permission", httpStatus: status, retryAfterMs, retryDelaySource };
  }
  if (status === 400 || status === 404 || status === 422 || value?.name === "AI_NoSuchModelError" || value?.name === "AI_InvalidArgumentError") {
    return { retryable: false, reason: "invalid_configuration_or_model", httpStatus: status, retryAfterMs, retryDelaySource };
  }
  if (status === 429) {
    const quotaKind = classifyGoogle429Quota(caught);
    if (quotaKind === "zero_quota" || quotaKind === "daily_quota_exhausted") {
      return { retryable: false, reason: quotaKind, httpStatus: 429, retryAfterMs, retryDelaySource };
    }
    if (APICallError.isInstance(caught) && caught.isRetryable === false && quotaKind !== "transient_rate_limit") {
      return { retryable: false, reason: "non_retryable_rate_limit", httpStatus: 429, retryAfterMs, retryDelaySource };
    }
    return { retryable: true, reason: quotaKind, httpStatus: 429, retryAfterMs, retryDelaySource };
  }
  if (status === 408 || value?.name === "TimeoutError" || value?.code === "ETIMEDOUT" || value?.code === "UND_ERR_CONNECT_TIMEOUT") {
    return { retryable: true, reason: "timeout", httpStatus: status, retryAfterMs, retryDelaySource };
  }
  if (status !== null && status >= 500 && status <= 599) {
    const retryable = APICallError.isInstance(caught) ? caught.isRetryable !== false : true;
    return { retryable, reason: retryable ? "transient_server" : "non_retryable_server", httpStatus: status, retryAfterMs, retryDelaySource };
  }
  const causeCode = (value?.cause as { code?: unknown } | undefined)?.code;
  const code = typeof value?.code === "string" ? value.code : typeof causeCode === "string" ? causeCode : null;
  if (code !== null && NETWORK_ERROR_CODES.has(code)) {
    return { retryable: true, reason: "transient_network", httpStatus: status, retryAfterMs, retryDelaySource };
  }
  if (value?.name === "TypeError") {
    return { retryable: true, reason: "transient_network", httpStatus: status, retryAfterMs, retryDelaySource };
  }
  if (APICallError.isInstance(caught) && caught.isRetryable === true && status === null) {
    return { retryable: true, reason: "transient_api_error", httpStatus: null, retryAfterMs, retryDelaySource };
  }
  return { retryable: false, reason: "non_retryable_failure", httpStatus: status, retryAfterMs, retryDelaySource };
}

export function selectRetryBackoff(
  decision: RetryDecision,
  policy: ReliabilityPolicy,
  random: () => number = Math.random,
  attempt = 1,
): { waitMs: number; source: BackoffSource } {
  if (decision.retryAfterMs !== null) {
    return { waitMs: decision.retryAfterMs, source: decision.retryDelaySource ?? "retry_after" };
  }
  if (decision.httpStatus === 429) {
    const span = Math.max(0, policy.rateLimitBackoffMaxMs - policy.rateLimitBackoffMinMs);
    const jitter = Math.floor(Math.min(0.999999, Math.max(0, random())) * (span + 1));
    return { waitMs: policy.rateLimitBackoffMinMs + jitter, source: "rate_limit_jitter" };
  }
  const base = policy.exponentialBackoff ? Math.min(8_000, policy.defaultRetryDelayMs * 2 ** (attempt - 1)) : policy.defaultRetryDelayMs;
  const jitter = policy.exponentialBackoff ? 0.9 + Math.min(1, Math.max(0, random())) * 0.2 : 1;
  return { waitMs: Math.round(base * jitter), source: "transient_default" };
}

export const isSafetyRefusal = (finishReason?: string | null) => finishReason === "content-filter";

export function toAttemptRecord(params: {
  attempt: number;
  outcome: AttemptOutcome;
  httpStatus: number | null;
  finishReason: string | null;
  responseModel: string | null;
  usage?: LanguageModelUsage;
  latencyMs: number;
  retryAfterMs: number | null;
  retryable: boolean;
  reason?: string | null;
  backoffMs?: number;
  backoffSource?: BackoffSource;
}): AttemptRecord {
  const u = usageFields(params.usage);
  return {
    attempt: params.attempt,
    outcome: params.outcome,
    httpStatus: params.httpStatus,
    finishReason: params.finishReason,
    responseModel: params.responseModel,
    ...u,
    latencyMs: params.latencyMs,
    retryAfterMs: params.retryAfterMs,
    retryable: params.retryable,
    reason: params.reason ?? null,
    backoffMs: params.backoffMs ?? 0,
    backoffSource: params.backoffSource ?? "none",
  };
}

export async function sleepWithDeadline(ms: number, now: () => number, deadlineAt: number, signal?: AbortSignal): Promise<number> {
  if (ms <= 0 || signal?.aborted) return 0;
  const remaining = deadlineAt - now();
  const bounded = Math.min(ms, Math.max(0, remaining));
  if (bounded <= 0) return 0;
  const start = performance.now();
  await new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason instanceof Error ? signal.reason : new CandidateTimeoutError("Sleep aborted"));
      return;
    }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve();
    }, bounded);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason instanceof Error ? signal.reason : new CandidateTimeoutError("Sleep aborted"));
    };
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
  });
  return performance.now() - start;
}

export function attemptUsageFromError(caught: unknown): {
  usage?: LanguageModelUsage;
  finishReason: string | null;
  responseModel: string | null;
} {
  if (NoObjectGeneratedError.isInstance(caught)) {
    return {
      usage: caught.usage,
      finishReason: caught.finishReason ?? null,
      responseModel: caught.response?.modelId ?? null,
    };
  }
  return { usage: undefined, finishReason: null, responseModel: null };
}
