# Candidate V2.1 — Phase 4 P2.1 Rate-Limit Reliability Correction

## Observed Defect & Root-Cause Evidence

In the live Candidate V2 development evaluation (`2e3d2ae`), `a18` and `a23`
recovered `2/2` from HTTP `503` failures, whereas `a39, a42, a43, a47, a52`
failed with HTTP `429` (`retryable: false`, `applicationRetries: 0`, `127–259 ms`)
while `a53, a55` and all six `v2PanelPass2` calls immediately afterward succeeded.

Root cause in `src/candidate-reliability.ts`:
1. `isHardQuotaExhausted()` treated the substring `"exceeded your current quota"`
   as proof of permanent quota exhaustion, even though Gemini's transient
   per-minute (RPM/TPM) `429 RESOURCE_EXHAUSTED` responses include that wording.
2. With `maxRetries: 0` disabling the AI SDK's default exponential backoff,
   misclassifying transient `429`s as non-retryable caused immediate failure.
3. A `500 ms` fallback delay is also short for minute-window rate limits when
   no provider retry-delay metadata is present.

## Corrections (`src/candidate-reliability.ts`, `src/evaluation.ts`)

1. **Quota classification (`classifyGoogle429Quota`):**
   - Permanent (`retryable: false`) only when `google.rpc.QuotaFailure` metadata
     explicitly indicates zero available quota (`quotaValue === "0"` / `limit: 0`)
     or daily exhaustion (`PerDay` / `daily` / `RPD` / `TPD`) without a
     per-minute violation.
   - Temporary RPM/TPM `QuotaFailure` metadata and **ambiguous** `429` responses
     (including generic `"exceeded your current quota"` wording without permanent
     `QuotaFailure` evidence) permit **at most 1 conservative retry** within the
     preserved `maxAttempts: 2`, `20 s` attempt timeout, and `45 s` total deadline.
   - `401/403`, `400/404/422`, and `content-filter` safety refusals remain strictly
     non-retryable.
2. **Bounded backoff (`selectRetryBackoff`, `parseRetryInfoMs`):**
   - Honors `retry-after-ms`, `retry-after`, and `google.rpc.RetryInfo.retryDelay`
     when present and fitting inside `(remainingDeadline - minRetryBudgetMs)`.
   - Uses a `2,000–5,000 ms` jittered backoff for retryable `429` responses
     lacking usable provider delay metadata (keeping `500 ms` for other transient
     errors). Never sleeps past the `45 s` deadline.
3. **Optional evaluation pacing (`--pacing-ms`, `--rpm-limit`):**
   - Implemented in `src/evaluation.ts` and `src/eval-config.ts` (disabled by
     default; never placed unconditionally inside `gradeAnswer`).
   - Records `pacingDelayMs` separately from per-grade `latencyMs`, `retryLatencyMs`,
     total batch wall-clock time, effective throughput, and `run.json` pacing
     provenance. Because exact account limits are not asserted in code, any
     caller-supplied setting is documented as a conservative pacing interval.

## Limitations & Preserved Components

- Baseline (`src/baseline.ts`), V1 semantic policy/rubric/schema, `model.ts`,
  `data/*`, `package.json`, `package-lock.json`, and `experiments/split.json`
  are unchanged.
- Fault-injection tests exercise real SDK/adapter wiring against in-memory fetch
  mocks and do not measure live production recovery rates.
