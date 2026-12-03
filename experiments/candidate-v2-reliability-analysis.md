# Candidate V2 — Reliability Analysis & V0 / V1 / V2 Comparison

Phase 4 P2 implemented bounded candidate-only reliability controls (`3b132e9`),
froze a six-answer development repeatability panel (`experiments/repeatability-panel.json`),
and executed the authorized 48-invocation live budget (`12` V1 panel + `30` V2 dev + `6` V2 panel).

## 1. Repeatability Panel (`experiments/repeatability-panel.json`)

**Deterministic selection rule:** Six development answers (`2` per question)
from distinct non-zero professor-score bands (`1..4`), taking the lexicographically
smallest ID in each target `(questionId, professorScore)` cell without using V1 outcomes:
`a15` (`q1`, prof `1`), `a25` (`q1`, prof `3`), `a09` (`q2`, prof `2`),
`a05` (`q2`, prof `3`), `a16` (`q3`, prof `2`), `a12` (`q3`, prof `4`).

| Panel Run | Exact Agreement | Flips (Pass 1 vs 2) | Max Diff | Invalid / Fail | Mean Latency | P95 Latency | Tokens | Est. USD |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| V1 Pass 1 | 6/6 (100%) | — | — | 0 / 0 | 4,677.7 ms | 8,334.5 ms | 4,884 | $0.0034826 |
| V1 Pass 2 | 6/6 (100%) | 0/6 | 0 | 0 / 0 | 6,835.5 ms | 12,194.3 ms | 4,910 | $0.0035476 |
| V2 Pass 1 (from dev) | 6/6 (100%) | — | — | 0 / 0 | 3,842.2 ms | 7,263.0 ms | 4,899 | $0.0035201 |
| V2 Pass 2 | 6/6 (100%) | 0/6 | 0 | 0 / 0 | 5,445.6 ms | 10,879.1 ms | 4,874 | $0.0034576 |

Across all passes, **zero score flips** occurred (`100%` score consistency), and
criterion feedback (`demonstratedConcepts`, `missingCriteria`, `explanation`) remained
semantically aligned across paraphrased wording. Limitation: 6 items probe short-run
consistency only, not statistical power or holdout generalization.

## 2. V0 vs. V1 vs. V2 Development Comparison ($N = 30$)

| Metric | V0 Baseline | V1 Candidate | V2 Candidate |
|---|---:|---:|---:|
| Exact agreement ($/N$) | 17/30 (56.67%) | **29/30 (96.67%)** | 24/30 (80.00%) |
| Conditional exact agreement ($/V$) | 17/30 (56.67%) | 29/30 (96.67%) | **24/25 (96.00%)** |
| Within-one agreement ($/N$) | 28/30 (93.33%) | **29/30 (96.67%)** | 24/30 (80.00%) |
| QWK (over $V$) | 0.82196 | **0.91921** | 0.90446 |
| MAE / RMSE (over $V$) | 0.53333 / 0.89443 | **0.10000 / 0.54772** | 0.12000 / 0.60000 |
| Severe errors ($\ge 2$, over $V$) | 2/30 (6.67%) | 1/30 (3.33%) | 1/25 (4.00%) |
| Overgrading / Undergrading (over $V$) | 11/30 / 2/30 | 1/30 / 0/30 | 1/25 / 0/25 |
| Signed bias (over $V$) | +0.40 | +0.10 | +0.12 |
| Valid-score coverage ($V/N$) | 30/30 (100%) | 30/30 (100%) | **25/30 (83.33%)** |
| Invalid outputs / API failures | 0 / 0 | 0 / 0 | 0 / **5** (16.67%) |
| Mean / P50 / P95 latency | 14.21s / 9.67s / 41.12s | 4.02s / 3.82s / 7.70s | 3.58s / 2.97s / 7.26s |
| Input / Output / Total tokens | 3,506 / 2,269 / 5,775 | 19,921 / 4,319 / 24,240 | 16,561 / 3,605 / 20,166 |
| Complete known USD (`totalEstimatedUsd`) | $0.0067243 (30/30) | $0.0167738 (30/30) | `null` (23/30 complete) |
| Observed USD (known + partial) | $0.0067243 | $0.0167738 | $0.0139808 (`$0.0128575` complete) |
| SDK calls / App retries / Recovered | 30 / `null` / `null` | 30 / `null` / `null` | **32 / 2 / 2** |

All official metrics retain disputed `a08` (`professorScore = 1`, `V0/V1/V2 = 4`).
In V2, `0` semantic regressions occurred on valid items (`24/25` exact, only `a08` differs).

## 3. Live Reliability Discovery: 503 Recoveries vs. 429 Classification Defect

The live V2 evaluation directly exposed real transient provider behavior:

1. **Two HTTP `503` failures recovered (`2/2`):** `a18` (attempt 1 failed in `1,221 ms`,
   attempt 2 succeeded in `1,170 ms` with score `4`) and `a23` (attempt 1 failed in `444 ms`,
   attempt 2 succeeded in `1,318 ms` with score `4`). Both recorded `usageCompleteness: "partial"`
   and `estimatedUsd: null` (with `observedEstimatedUsd` tracking attempt-2 usage) so partial
   cost was never reported as a complete total.
2. **Five HTTP `429` failures dropped coverage (`a39, a42, a43, a47, a52`):** All five
   failed in `127–259 ms` with `httpStatus: 429`, `retryable: false`, `applicationRetries: 0`.
   Crucially, `a53` and `a55` immediately afterward **and all 6 `v2PanelPass2` calls**
   succeeded with `0` errors—proving the `429`s were **temporary per-minute (RPM) rate limits**,
   not exhausted daily/billing quota.
   - **Root cause in `src/candidate-reliability.ts` (`isHardQuotaExhausted`):** Gemini's free-tier
     per-minute `429 RESOURCE_EXHAUSTED` payload contains the phrase `"exceeded your current quota"`
     even when it is a transient RPM cap. Matching that phrase marked the `429` non-retryable,
     while `maxRetries: 0` had disabled the AI SDK's default exponential backoff (which previously
     absorbed RPM spikes in V0/V1—explaining V0's `41.12 s` P95 tail!).
   - Furthermore, even if retried, a `500 ms` default backoff is too short for a minute-window
     RPM limit when no `retry-after` header is returned.

## 4. Recommendations Before P3 / Holdout

1. **Fix `429` quota vs. RPM classification (`src/candidate-reliability.ts`):** Only treat `429`
   as permanent `quota_exhausted` when `QuotaFailure` details explicitly indicate daily/`limit: 0`
   exhaustion (or `perDay`/`GenerateRequestsPerDay`), **not** generic `"exceeded your current quota"`
   text—and use longer transient `429` backoff (e.g., `2,000–5,000 ms` or inter-request pacing
   within the `45 s` deadline) when no `retry-after` header is supplied.
2. **Keep `a08` untouched** in benchmarks and escalate for professor adjudication.
3. **P3 optimization:** Once the `429` retry heuristic is patched and re-verified on `development`,
   evaluate `temperature: 0` and concise output tokens / thinking settings (and authorized model
   comparisons if desired) before freezing for the single holdout run.
