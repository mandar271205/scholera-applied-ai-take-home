# Candidate V2 — Phase 4 P2 Reliability Engineering

Implemented offline after freezing the six-answer development repeatability panel
(`experiments/repeatability-panel.json`) and recording two unchanged V1 baseline
repeatability passes. Candidate V2 preserves V1's grading intelligence (official
rubric matching, `GRADING_POLICY`, `Output.object` JSON Schema, model, and
default sampling/thinking parameters) and adds bounded request execution,
safe retry classification, one bounded invalid-output recovery attempt, and
multi-attempt telemetry.

## Policy and Bounds (`src/candidate-reliability.ts`)

| Setting | Value | Rationale |
|---|---:|---|
| `maxAttempts` | `2` | 1 initial attempt + at most 1 bounded retry per `gradeAnswer` call |
| `sdkMaxRetries` | `0` | Disables AI SDK's default `maxRetries = 2` so SDK retries cannot multiply application retries (`3 x 2` -> strictly max `2` attempts) |
| `attemptTimeoutMs` | `20,000 ms` | Exceeds observed V1 dev P95 (`7.70 s`) and V1 repeatability P95 (`12.19 s`), while bounding hung calls |
| `totalDeadlineMs` | `45,000 ms` | Fits `2 x 20 s` attempts plus backoff / `retry-after` within a bounded per-item budget |
| `defaultRetryDelayMs` | `500 ms` | Short backoff for transient `429`/`5xx`/network/timeout when no `retry-after` header is present |
| `minRetryBudgetMs` | `1,000 ms` | Avoids starting a second attempt (or waiting on oversized `retry-after`) when insufficient total deadline remains |

Timeout propagation uses `AbortController` (`controller.abort(new CandidateTimeoutError(...))`)
forwarded through `generateText({ abortSignal, maxRetries: 0 })` into `@ai-sdk/google`
and `fetch`—not merely an abandoned `Promise.race`. Note that aborting a client-side
HTTP request cancels waiting locally and signals abort to `fetch`, but does not
guarantee the remote provider did not already process or bill an in-flight call.

## Retry Classification (`classifyRetryEligibility`)

- **Eligible for at most 1 bounded retry** (within shared `maxAttempts: 2` and `totalDeadlineMs`):
  - Temporary `429` rate limit (unless hard-quota exhaustion is indicated or `retry-after` exceeds remaining deadline budget).
  - Temporary `5xx` server errors (`500..599` when `isRetryable !== false`).
  - Request/attempt timeouts (`408`, `TimeoutError`, `ETIMEDOUT`, `UND_ERR_CONNECT_TIMEOUT`).
  - Transient network errors (`ECONNRESET`, `ECONNREFUSED`, `ENOTFOUND`, `EAI_AGAIN`, `EPIPE`, `UND_ERR_SOCKET`, `TypeError`).
  - Malformed / missing / schema-invalid structured output (`NoObjectGeneratedError`, `NoOutputGeneratedError`, `!isAssessment`) when `finishReason !== "content-filter"`.
- **Never retried**:
  - Authentication / permission errors (`401`, `403`, `AI_LoadAPIKeyError`).
  - Unsupported model / invalid config (`400`, `404`, `422`, `AI_NoSuchModelError`, `AI_InvalidArgumentError`).
  - Hard quota exhaustion (`429` with `QuotaFailure` zero/daily limit or explicit quota-exhausted provider metadata, or `isRetryable === false`).
  - Provider safety refusals (`finishReason === "content-filter"`).

Exception messages, headers, and response bodies are never copied into `GradeResult.raw`,
`results.jsonl`, or `dev-diagnostics.jsonl`. Unrecoverable invalid/refused outputs
return `{ score: null, raw }`; exhausted operational errors propagate to `runEvaluation`
as `api_failure` (`score: null`, never `0`).

## Multi-Attempt Telemetry and Cost Semantics (`src/telemetry.ts`, `src/evaluation.ts`)

- Preserves `requestCount: null` and `retryCount: null` (never conflating SDK calls with transport HTTP attempts).
- Tracks `sdkCalls`, `applicationRetries` (`0` or `1`), `recoveredByRetry`, `attemptOutcomes` (safe per-attempt outcome/status/token/latency metadata), and `usageCompleteness` (`"complete" | "partial" | "unavailable"`).
- Aggregates observed tokens across attempts without double-counting reasoning or cached tokens.
- When any attempt lacked usage (`usageCompleteness === "partial"`), `estimatedUsd` is left `null` so `summary.cost.totalEstimatedUsd` is never misrepresented as a complete billed total; `observedEstimatedUsd` separately reports the partial lower bound.

## Preservation Guarantees

- `src/baseline.ts`, `src/model.ts`, `src/rubric.ts`, `src/assessment.ts`, `GRADING_POLICY`, `data/*`, `package.json`, `package-lock.json`, `experiments/split.json`, and `experiments/pricing.json` remain unchanged.
- Public `gradeAnswer(question: Question, answer: string): Promise<GradeResult>` signature is unchanged.
