# Phase 5 Frozen Holdout Evaluation Protocol

## 1. Frozen Scope, Provenance, and Pre-Holdout Audit

- **Base frozen code commit:** `e2309a8` (Node.js `v26.14.0`, npm `11.21.3`).
- **Model:** `google:gemini-3.5-flash-lite` (explicitly passed via `--model google:gemini-3.5-flash-lite` for both arms; original starter `gemini-2.5-flash-lite` unavailable per Phase 0 provider notice).
- **Pricing:** [pricing.json](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/experiments/pricing.json) (`$0.30/1M` input, `$2.50/1M` output including thinking tokens, `$0.03/1M` cached input; date `2026-12-03`).
- **Dataset fingerprint:** `f05a4fac7d7e07e96fd2fe090f6ed481e75f79123ba9d3637ec26a01d6498702`.
- **Frozen split:** [split.json](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/experiments/split.json) (`splitFingerprint: 4213e1f7a579fe38ef33ae6f0d485019a14530261780977a3ecbf41b24240bb8`, seed `42`, `grouped-score-dp-v1`), selecting the exact same 30 frozen `holdoutIds` (`q1`: 10, `q2`: 10, `q3`: 10) for both arms. No prior holdout runs exist under `results/`.

### Verified Runtime Source Hashes (at `e2309a8`)
- `src/baseline.ts`: `7a4b916a4485555d6125a90f6ed481e75f79123ba9d3637ec26a01d6498702`
- `src/grader.ts`: `8bedd24907f5058ef22d001fac6b14321b8cb0661d323c428351094c40e48183`
- `src/candidate-policy.ts`: `4c19511a843ac68c1dee2c33226f440fbb6803d78071c5afd1a6df18ddf23cf5`
- `src/candidate-reliability.ts`: `55f9d55c3644979d5057e3c61426e9b9aca28399f5577ffd9a3feaffcfb5af9c`
- `src/rubric.ts`: `f935218fcea0588cc3a7585bb0c1af47cc1ff3f9189e032bee47441d824d5a42`
- `src/assessment.ts`: `490b8010de639bb0fcd9e20e0f1ea5aef5b1ed079ccb7def0de3cdf88e6c6c5e`

## 2. Paired Experimental Arms and Shared Behavior Notes

1. **Baseline arm (`V0`):**
   - Command: `npm run eval -- --mode baseline --subset holdout --allow-holdout --model google:gemini-3.5-flash-lite --pricing experiments/pricing.json --pacing-ms 4500`
   - Behavior: Preserves starter prompt (`rubricSummary` only, unstructured text, first-digit `\d` parser), SDK default generation settings, SDK default retries (`maxRetries` unchanged), and no timeout/pacing wrappers inside `src/baseline.ts`.
2. **Selected final candidate arm (`V2.1`, `--variant v2.1`):**
   - Command: `npm run eval -- --mode candidate --variant v2.1 --subset holdout --allow-holdout --model google:gemini-3.5-flash-lite --pricing experiments/pricing.json --pacing-ms 4500`
   - Verified runtime configuration:
     - `DEFAULT_CANDIDATE_PROFILE_NAME = "v2.1"` (`standard` `GRADING_POLICY`, `semantic-rubric-v1`), full official rubric via `resolveRubric(question)`, JSON-isolated `studentAnswer` in user message.
     - Structured `assessment-v1` schema (`score` integer `0..4`, `demonstratedConcepts`, `missingCriteria`, `explanation`).
     - SDK sampling, token-limit, and thinking settings left at provider defaults (`temperature`, `maxOutputTokens`, and `providerOptions` omitted).
     - `CANDIDATE_V2_POLICY`: `maxAttempts: 2`, `attemptTimeoutMs: 20_000`, `totalDeadlineMs: 45_000`, `defaultRetryDelayMs: 500`, `rateLimitBackoffMinMs: 2_000`, `rateLimitBackoffMaxMs: 5_000`, `minRetryBudgetMs: 1_000`, `sdkMaxRetries: 0`. Experimental V4 selective verification (`gradeAnswerV4`) is **disabled** (`gradeAnswerWithProfile` routes `'v2.1'` directly to `gradeAnswerWithPolicy`).
   - **Verified shared P3/P4 fixes affecting `v2.1` execution:**
     - [grader.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/grader.ts) checks `attempt < policy.maxAttempts` before sleeping/retrying on caught errors, preventing a phantom backoff sleep after attempt 2 and surfacing the real HTTP/timeout error instead of masking it as `"Candidate grading attempt budget exhausted"`.
     - [candidate-reliability.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/candidate-reliability.ts) `selectRetryBackoff` accepts an optional `attempt` parameter that only activates exponential scaling when `policy.exponentialBackoff` is true (`CANDIDATE_V2_POLICY` leaves `exponentialBackoff` unset, keeping 500 ms fixed default server backoff).

## 3. Pacing, Diagnostics, Budget, and Completeness Rules

- **External pacing:** Identical `--pacing-ms 4500` minimum interval between sequential grading starts across both arms (`diagnosticsEnabled: false` automatically on `holdout` runs so student text and raw model replies are never written).
- **Budget:** Maximum **60 primary grading invocations** (`30` baseline + `30` candidate `v2.1`) with their respective frozen retry policies.
- **Completeness & failure rule:** Run each arm once cleanly; if interrupted or hit by persistent provider errors, preserve partial artifacts without retrying individual failed answers outside the frozen policy and count ungraded/invalid items conservatively against `selected = 30` overall exact/within-one/coverage denominators (plus conditional valid-grade metrics over `valid`).
- **Metrics & uncertainty:** Exact agreement (overall and conditional on valid), within-one, QWK, MAE, RMSE, severe errors (`|err| >= 2`), over/undergrading, bias, coverage, invalid/API failure rates, per-question breakdown, confusion matrices, latency (mean/P50/P95/wall-clock/throughput/pacing), tokens (input/output/cached/reasoning), complete vs observed cost, plus matched first-attempt tokens/cost, Wilson 95% confidence intervals, and exact paired McNemar comparison.
- **Freeze prohibition:** Zero grader edits, label edits, parameter changes, or post-holdout optimization passes are permitted after examining holdout results.

