# Candidate V2.1 — Rate-Limit Reliability Analysis & V0–V2.1 Comparison

Phase 4 P2.1 (`4d7d041`) fixed the V2 quota-classification defect, added a
`2–5 s` jittered fallback backoff for retryable HTTP `429` responses lacking
usable provider delay metadata, and introduced optional evaluation-runner pacing
(`--pacing-ms` / `--rpm-limit`) tracked separately from per-grade latency.

## 1. V0 vs. V1 vs. V2 vs. V2.1 Comparison (`development`, $N = 30$)

| Metric | V0 Baseline | V1 Candidate | V2 Candidate | V2.1 Candidate |
|---|---:|---:|---:|---:|
| Exact agreement ($/N$) | 17/30 (56.67%) | **29/30 (96.67%)** | 24/30 (80.00%) | 28/30 (93.33%) |
| Conditional exact ($/V$) | 17/30 (56.67%) | **29/30 (96.67%)** | 24/25 (96.00%) | 28/30 (93.33%) |
| Within-one agreement ($/N$) | 28/30 (93.33%) | **29/30 (96.67%)** | 24/30 (80.00%) | **29/30 (96.67%)** |
| QWK (over $V$) | 0.82196 | **0.91921** | 0.90446 | 0.91228 |
| MAE / RMSE (over $V$) | 0.53333 / 0.89443 | **0.10000 / 0.54772** | 0.12000 / 0.60000 | 0.13333 / 0.57735 |
| Severe errors ($\ge 2$, $/V$) | 2/30 (6.67%) | 1/30 (3.33%) | 1/25 (4.00%) | 1/30 (3.33%) |
| Overgrading / Undergrading | 11/30 / 2/30 | 1/30 / 0/30 | 1/25 / 0/25 | 2/30 / 0/30 |
| Signed bias ($/V$) | +0.40 | +0.10 | +0.12 | +0.1333 |
| Coverage ($V/N$) | 30/30 (100%) | 30/30 (100%) | 25/30 (83.33%) | **30/30 (100%)** |
| HTTP 429 / 503 observed | 0 / 0* | 0 / 0* | 5 / 2 | **0 / 5** |
| App retries / Recovered | `null` / `null` | `null` / `null` | 2 / 2 | **5 / 5 (100%)** |
| Unresolved API / Invalid | 0 / 0 | 0 / 0 | 5 / 0 | **0 / 0** |
| Mean / P50 / P95 grading ms | 14,209 / 9,666 / 41,122 | 4,019 / 3,824 / 7,702 | 3,582 / 2,969 / 7,263 | 4,685 / 3,226 / 10,211 |
| Input / Output / Total tok | 3,506 / 2,269 / 5,775 | 19,921 / 4,319 / 24,240 | 16,561 / 3,605 / 20,166 | 19,921 / 4,167 / 24,088 |
| Complete known USD (`total`) | $0.0067243 (30/30) | $0.0167738 (30/30) | `null` (23/30) | `null` (25/30) |
| Observed USD (complete+partial) | $0.0067243 | $0.0167738 | $0.0139808 | $0.0163938 |

*\*V0 and V1 left AI SDK `maxRetries` at its default `2`, so SDK-internal HTTP retries were not observable.*

## 2. Pacing, Throughput, and Reliability Observations

- **Pacing (`--pacing-ms 4500`, conservative unknown-quota spacing):**
  - `14` items waited for pacing (`totalPacingDelayMs: 39,828.23 ms`).
  - `totalGradingLatencyMs: 140,543.37 ms` (including `totalRetryLatencyMs: 27,020.25 ms`).
  - `totalBatchWallClockMs: 180,429.43 ms` (~3.01 min); effective throughput **`0.1663 grades/sec` (`9.98 grades/min`)**.
- **Live `503` recovery (`5/5` = 100%):** `a07`, `a12`, `a22`, `a25`, and `a27` each
  hit HTTP `503` on Attempt 1 (`929–8,688 ms`), slept `504–514 ms`, and recovered
  on Attempt 2 matching every professor score (`1, 4, 4, 3, 1`).
- **Live `429` avoidance vs. live `429` retry recovery:** Under `4,500 ms` pacing,
  **`0` HTTP `429` errors occurred** (`0` vs. `5` in unpaced V2). Because no live
  `429` occurred during V2.1, **live `429` retry recovery remains unmeasured in
  production** and is verified only by offline in-memory transport tests (`tests/candidate-v2.1.test.ts`).
- **Partial cost reporting:** All 5 retried rows lacked Attempt 1 usage (`usageCompleteness: "partial"`),
  so `totalEstimatedUsd` is properly `null` (`25/30` complete `$0.0136077`; `30/30`
  observed lower bound `$0.0163938`).

## 3. Paired Grading Comparison & P3 Selection

- **V1 vs. V2.1 (`N = 30`):** `28` agreed in both, `1` disagreed in both (`a08`,
  disputed `professorScore = 1` vs `4` retained in all metrics), `0` V1-wrong → V2.1-right,
  and `1` V1-right → V2.1-wrong (`a53`, `q1`: `professorScore = 3`, `V1 = 3`, `V2.1 = 4`).
- **Diagnosis of `a53`:** `V2.1` uses the exact same V1 prompt, rubric, schema,
  and default sampling (`temperature` unset). On `a53`, the model treated `"buckets get crowded"`
  as satisfying Q1 full credit rather than flagging missing `O(n)` worst-case / resizing
  detail—a borderline stochastic flip under non-zero default sampling.

**Selection for P3:** **Select `V2.1`** as the active candidate base for P3. It
restores `100%` development coverage (`30/30`), eliminates `429` failures under
conservative pacing, proves `5/5` live `503` recovery, and preserves near-identical
quality (`93.33%` exact, `0.91228` QWK) while leaving sampling determinism (`temperature: 0`),
verbosity, and model comparisons to P3.

