import { APICallError, NoObjectGeneratedError, RetryError, type LanguageModelUsage } from "ai";
import { usageFields, type AttemptRecord, type AttemptOutcome } from "./telemetry";

export type ReliabilityPolicy = {
  maxAttempts: number;
  attemptTimeoutMs: number;
  totalDeadlineMs: number;
  defaultRetryDelayMs: number;
  minRetryBudgetMs: number;
};

export const CANDIDATE_V2_POLICY: ReliabilityPolicy = {
  maxAttempts: 2,
  attemptTimeoutMs: 20_000,
  totalDeadlineMs: 45_000,
  defaultRetryDelayMs: 500,
  minRetryBudgetMs: 1_000,
};

export class CandidateTimeoutError extends Error {
  readonly code = "ETIMEDOUT";
  constructor(message: string) {
    super(message);
    this.name = "TimeoutError";
  }
}

export type RetryDecision = {
  retryable: boolean;
  reason: string;
  httpStatus: number | null;
  retryAfterMs: number | null;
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

function isHardQuotaExhausted(caught: unknown): boolean {
  const err = caught as { data?: unknown; message?: unknown } | null;
  const data = err?.data as { error?: { status?: unknown; message?: unknown; details?: unknown } } | undefined;
  const details = Array.isArray(data?.error?.details) ? data.error.details : [];
  for (const detail of details) {
    const d = detail as { "@type"?: unknown; violations?: unknown } | null;
    if (typeof d?.["@type"] === "string" && d["@type"].includes("QuotaFailure")) {
      const violations = Array.isArray(d.violations) ? d.violations : [];
      if (violations.length > 0) {
        const hasZeroLimitOrDaily = violations.some((v) => {
          const item = v as { quotaId?: unknown; quotaValue?: unknown; description?: unknown } | null;
          const qid = typeof item?.quotaId === "string" ? item.quotaId.toLowerCase() : "";
          const desc = typeof item?.description === "string" ? item.description.toLowerCase() : "";
          return qid.includes("perday") || qid.includes("daily") || desc.includes("limit: 0") || item?.quotaValue === "0";
        });
        if (hasZeroLimitOrDaily) return true;
      }
    }
  }
  // Inspect provider/error text strictly for local retry gating; never persist messages.
  const msg = typeof data?.error?.message === "string"
    ? data.error.message
    : typeof err?.message === "string"
      ? err.message
      : "";
  const lower = msg.toLowerCase();
  return (
    lower.includes("exceeded your current quota") ||
    lower.includes("check your plan and billing") ||
    lower.includes("insufficient_quota") ||
    lower.includes("limit: 0") ||
    lower.includes("hard quota")
  );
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
  const retryAfterMs = parseRetryAfterMs(value?.responseHeaders, nowMs);

  if (status === 401 || status === 403 || value?.name === "AI_LoadAPIKeyError") {
    return { retryable: false, reason: "authentication_or_permission", httpStatus: status, retryAfterMs };
  }
  if (status === 400 || status === 404 || status === 422 || value?.name === "AI_NoSuchModelError" || value?.name === "AI_InvalidArgumentError") {
    return { retryable: false, reason: "invalid_configuration_or_model", httpStatus: status, retryAfterMs };
  }
  if (status === 429) {
    if (isHardQuotaExhausted(caught) || (APICallError.isInstance(caught) && caught.isRetryable === false)) {
      return { retryable: false, reason: "quota_exhausted", httpStatus: 429, retryAfterMs };
    }
    return { retryable: true, reason: "rate_limit", httpStatus: 429, retryAfterMs };
  }
  if (status === 408 || value?.name === "TimeoutError" || value?.code === "ETIMEDOUT" || value?.code === "UND_ERR_CONNECT_TIMEOUT") {
    return { retryable: true, reason: "timeout", httpStatus: status, retryAfterMs };
  }
  if (status !== null && status >= 500 && status <= 599) {
    const retryable = APICallError.isInstance(caught) ? caught.isRetryable !== false : true;
    return { retryable, reason: retryable ? "transient_server" : "non_retryable_server", httpStatus: status, retryAfterMs };
  }
  const causeCode = (value?.cause as { code?: unknown } | undefined)?.code;
  const code = typeof value?.code === "string" ? value.code : typeof causeCode === "string" ? causeCode : null;
  if (code !== null && NETWORK_ERROR_CODES.has(code)) {
    return { retryable: true, reason: "transient_network", httpStatus: status, retryAfterMs };
  }
  if (value?.name === "TypeError") {
    return { retryable: true, reason: "transient_network", httpStatus: status, retryAfterMs };
  }
  if (APICallError.isInstance(caught) && caught.isRetryable === true && status === null) {
    return { retryable: true, reason: "transient_api_error", httpStatus: null, retryAfterMs };
  }
  return { retryable: false, reason: "non_retryable_failure", httpStatus: status, retryAfterMs };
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
  };
}

export async function sleepWithDeadline(ms: number, now: () => number, deadlineAt: number): Promise<void> {
  if (ms <= 0) return;
  const remaining = deadlineAt - now();
  const bounded = Math.min(ms, Math.max(0, remaining));
  if (bounded <= 0) return;
  await new Promise<void>((resolve) => setTimeout(resolve, bounded));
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
