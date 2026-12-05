# S7C — Alternative Gemini Model Availability, Timeout Policy & Blocker Assessment

**Candidate Evaluated:** `google:gemini-3.6-flash` (`pricing-catalog.json`: `$0.75` input / `$3.75` output / `$0.075` cached per `1M` tokens through `2026-12-31`).

---

## 1. Account Availability & Compatibility (`C1`)

- Queried `https://generativelanguage.googleapis.com/v1beta/models?pageSize=100` (`HTTP 200`, `0` generation calls) on `2026-12-05`.
- Confirmed active model entries: `gemini-3.6-flash` (`1,048,576` in / `65,536` out, `thinking: true`), `gemini-3.5-flash-lite`, `gemini-3.5-flash`, `gemini-3.8-flash`, and `gemini-3-flash-preview`.
- Settings parity remains unchanged (`temperature: 0`, `thinkingLevel: "minimal"`, `VNext.2` structured schema supported; `gemini-3.8-flash` excluded cleanly because it rejects `thinkingLevel: "minimal"`).

---

## 2. Model-Specific Timeout Configuration (`C2`)

Implemented opt-in per-model timeout policy `resolveModelReliabilityPolicy()` in [src/vnext2-policy.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/vnext2-policy.ts) and wired `attemptTimeoutMs` into [GradingJobRunner](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/grading-job.ts):
- **`gemini-3.5-flash-lite` (unchanged):** `attemptTimeoutMs = 20_000 ms`, `totalDeadlineMs = 45_000 ms`.
- **`gemini-3.6-flash` (configured C2 profile):** `attemptTimeoutMs = 38_000 ms`, `totalDeadlineMs = 90_000 ms` per wave — keeping the per-job limits (`maxTotalRequests = 6`, `maxElapsedMs = 180_000 ms`) intact and explicitly identified as a system-timeout + model change (`tests/s7c-operational.test.ts` verified).

---

## 3. Bounded Smoke Retest & Verified External Blocker (`C3`)

Following the C3 stop rule ("Do not assume quota has reset... Do not repeatedly retry quota exhaustion"):
1. Executed **`1` isolated non-benchmark smoke call** (`s7c_smoke_1`) against `google:gemini-3.6-flash` using `VNext.2` + `attemptTimeoutMs = 38_000 ms`.
2. **Exact Provider Response (`644 ms`, `HTTP 429`):**
   - `reason`: `"daily_quota_exhausted"`, `retryable: false`, `retryAfterMs: 36_211_000` (`10h 3m 31s`).
   - `quotaMetric`: `generativelanguage.googleapis.com/generate_content_free_tier_requests`
   - `quotaLimit`: **`20` requests/day on Free Tier** (`model: gemini-3.6-flash`).
3. **Decision:** Halted immediately after **`1 / 3`** smoke calls (`0` retry attempts), **did NOT execute** the predeclared 12-input C3 comparison slice (`0 / 24` calls spent; `benchmarks/vnext2-validation/c3-slice.json` preserved untouched), and documented Free Tier RPD exhaustion (`20/day` on `3.6-flash`) as a genuine external billing/account blocker. Production deployment on `gemini-3.6-flash` requires Tier-1/paid RPD quota plus re-evaluating under `38s+` per-attempt SLA.

