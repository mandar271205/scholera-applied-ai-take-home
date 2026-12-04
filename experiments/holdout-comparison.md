# Phase 5 Holdout Comparison and Generalization Analysis

## 1. Paired Holdout Execution Summary

Both arms evaluated the exact same **30 frozen holdout answers** (`q1`: 10, `q2`: 10, `q3`: 10; `datasetFingerprint: f05a4fac7d7e07e96fd2fe090f6ed481e75f79123ba9d3637ec26a01d6498702`; `splitFingerprint: 4213e1f7a579fe38ef33ae6f0d485019a14530261780977a3ecbf41b24240bb8`) from frozen commit `70a9109` (`gitDirty: false`, `diagnosticsEnabled: false`, `model: google:gemini-3.5-flash-lite`, `pacingMs: 4500`, pricing [pricing.json](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/experiments/pricing.json)):
- **Baseline (`V0`)**: `results/2026-12-04T14-13-15-131Z-90cedf8a-ad9e-4d54-aa60-2332811fe24b` ([holdout-baseline-summary.json](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/experiments/holdout-baseline-summary.json)).
- **Selected Candidate (`V2.1`, `--variant v2.1`)**: `results/2026-12-04T14-18-00-198Z-3afb25d7-a04c-4009-b748-39ba553bf5db` ([holdout-candidate-summary.json](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/experiments/holdout-candidate-summary.json)). Note that `V2.1` retains its original `maxAttempts: 2` / `500 ms` server backoff (`V4` selective verification disabled) while incorporating P3's final-attempt retry-guard fix (`attempt < policy.maxAttempts` in `src/grader.ts`), so exhausted final attempts surface their underlying HTTP status immediately instead of performing a phantom backoff sleep.

## 2. Paired Quantitative Holdout Results (`N = 30`)

| Metric | V0 Baseline (Holdout) | V2.1 Candidate (Holdout) | Paired Delta (V2.1 vs V0) |
|---|---|---|---|
| Exact agreement (over 30 selected) | **14/30 (46.67%)** | **18/30 (60.00%)** | **+13.33 pp** (+4 exact) |
| Wilson 95% CI (exact / 30) | 30.23% – 63.86% | 42.32% – 75.41% | Overlapping small-N CIs |
| Conditional exact agreement (valid grades only) | 14/30 (46.67%) | **18/22 (81.82%)** | **+31.82 pp on matched 22 valid (`11/22` vs `18/22`)**; unmatched valid rates differ in denominator (`30` vs `22`) |
| Within-one agreement (over 30 selected) | **26/30 (86.67%)** | 20/30 (66.67%) | -20.00 pp (driven by 8 API failures) |
| Conditional within-one (over valid) | 26/30 (86.67%) | 20/22 (90.91%) | +4.24 pp |
| Quadratic Weighted Kappa (QWK) | 0.64038 | **0.76621** | +0.12583 |
| MAE / RMSE (valid grades) | 0.76667 / 1.22474 | **0.36364 / 0.95346** | **-52.6% MAE** / -22.2% RMSE |
| Severe errors (`\|err\| >= 2` over valid) | 4/30 (13.33%) | 2/22 (9.09%) | Both V2.1 severe errors are `4 -> 1` undergrading |
| Overgrading / Undergrading (over valid) | 11/30 (36.67%) / 5/30 (16.67%) | **1/22 (4.55%)** / 3/22 (13.64%) | Reduced, not eliminated (score-3 overgrading: `7/7` -> `1/4` valid; 3 score-3 items hit 503) |
| Signed bias | +0.10000 | **-0.27273** | Flipped from positive to negative |
| Valid-grade coverage | **30/30 (100.00%)** | **22/30 (73.33%)** | **-26.67 pp** (8 API failures) |
| Invalid structured output | 0/30 (0%) | 0/30 (0%) | Tied (0 invalid) |
| Unresolved API failures | **0/30** (SDK internal retries enabled) | **8/30 (26.67%)** (all HTTP 503->503) | +8 failures |
| Application retries / recovered | 0 / 0 (internal SDK retries untracked) | 15 / 7 (`503 -> valid` x7; `503 -> 503` x8) | 45 SDK calls (`15` retried items) |
| Mean / P50 / P95 latency (ms) | 6,942 / 6,770 / 17,434 | **5,906 / 4,968 / 16,929** | Observed diff (-14.9% mean / -26.6% P50); confounded by provider load & hidden `V0` SDK retries |
| External pacing total (calls paced) | 33,758 ms (12 calls) | 31,914 ms (13 calls) | Near-identical pacing overhead |
| Wall-clock / throughput | 242,156 ms (7.43 grades/min) | **209,218 ms (8.60 grades/min)** | Observed run throughput only (not causal speedup) |
| Tokens (Input / Output / Cached / Reason) | 3,638 / 2,363 / 0 / 0 | 14,673 / 3,003 / 0 / 0 | 4.03x input / 1.27x output |
| Complete vs observed USD cost | **\$0.0069989** (30/30 complete; \$0.0002333/item) | \$0.0078827 (15/30 complete; \$0.0005255/item) / \$0.0119094 (22/30 obs. lower bound) | Total `V2.1` holdout cost is unknown (`null`) due to 15 retried/failed items (`7` partial, `8` unavailable) |

### Paired & Matched Breakdown
- **Overall paired exactness (`N = 30`):** Both exact = `10`, Candidate only = `8`, Baseline only = `4` (`3` of those `4` were V2.1 HTTP 503 failures, `1` was a valid mismatch), Both wrong = `8`; relative overall mismatch reduction = `25.0%` (`16 -> 12` non-exact over 30). **Exact two-sided McNemar `p = 0.3877`—overall holdout improvement across all 30 selected answers (`60.00%` vs `46.67%`) is NOT statistically significant.**
- **Conditional paired on the `22` items where V2.1 returned valid grades:** Baseline scored `11/22 (50.00%)` vs V2.1 `18/22 (81.82%)` (`bothExact = 10`, `onlyCandidateExact = 8`, `onlyBaselineExact = 1`, `neither = 3`; exact two-sided McNemar `p = 0.0391`). Because this `n = 22` subset excludes `8` HTTP 503 failures unevenly observed across questions (`q1`: 4, `q2`: 3, `q3`: 1 — though uneven observed counts do not establish the missingness mechanism), conditional valid results cannot establish unconditional superiority over all 30 holdout items. Absolute error decreased on `9/22` valid pairs, tied on `12/22`, and increased on `1/22`.
- **Matched 15 clean first-attempt items (`sdkCalls === 1`, valid in both arms):** Baseline `1,768` in / `1,117` out = **\$0.0033229** (`6,376 ms` observed mean latency, including any hidden SDK internal retries) vs Candidate `9,959` in / `1,958` out = **\$0.0078827** (`2.37x` cost, `4,175 ms` observed mean latency). Observed latency reflects provider timing and V0's hidden internal retries, not proven causal speedup.

### Per-Question Holdout Breakdown & Confusion Matrices
- **Baseline (`V0`)**:
  - `q1`: `6/10 (60%)` exact, `10/10` within-1, QWK `0.91150`, MAE `0.40`, `0` severe.
  - `q2`: **`2/10 (20%)`** exact, `8/10` within-1, QWK `0.36585`, MAE `1.20`, `2` severe (`2->4`, `4->0`). (Every score-3 answer in Q1 `2/2`, Q2 `3/3`, and Q3 `2/2` was pushed to `4`: `0/7` exact on `score=3` overall!)
  - `q3`: `6/10 (60%)` exact, `8/10` within-1, QWK `0.61538`, MAE `0.70`, `2` severe (`4->1`, `1->3`).
- **Candidate (`V2.1`)**:
  - `q1`: `5/10` selected (`5/6 = 83.33%` valid; `4` HTTP 503 failures), valid miss `3->4`, `0` severe, QWK `0.96552`, MAE `0.16667`.
  - `q2`: `6/10` selected (`6/7 = 85.71%` valid; `3` HTTP 503 failures), valid miss `4->1` (severe), QWK `0.54676`, MAE `0.42857`.
  - `q3`: `7/10` selected (`7/9 = 77.78%` valid; `1` HTTP 503 failure), valid misses `4->1` (severe) and `2->1`, QWK `0.72727`, MAE `0.44444`.

Confusion matrices (`rows = professor 0..4`, `columns = AI 0..4`):
- **V0 (`n = 30`)**: `[[2,0,0,0,0], [3,2,0,1,0], [0,0,4,2,1], [0,0,0,0,7], [1,1,0,0,6]]`
- **V2.1 (`n = 22` valid)**: `[[2,0,0,0,0], [0,5,0,0,0], [0,1,3,0,0], [0,0,0,3,1], [0,2,0,0,5]]`

## 3. Development vs Internal Holdout Generalization

| Metric | V0 Dev (`30`) | V0 Holdout (`30`) | V2.1 Dev (`30`) | V2.1 Holdout (`30` / `22` valid) |
|---|---|---|---|---|
| Exact agreement (overall / valid) | 17/30 (56.67%) | 14/30 (46.67%) | **28/30 (93.33%)** | **18/30 (60.00%)** / 18/22 (81.82%) |
| Within-1 agreement (overall / valid) | 28/30 (93.33%) | 26/30 (86.67%) | 29/30 (96.67%) | 20/30 (66.67%) / 20/22 (90.91%) |
| Coverage | 30/30 (100%) | 30/30 (100%) | 30/30 (100%) | **22/30 (73.33%)** |
| QWK (valid) | 0.82196 | 0.64038 | 0.91228 | 0.76621 |
| MAE (valid) | 0.53333 | 0.76667 | 0.13333 | 0.36364 |
| Severe errors (`\|err\| >= 2` valid) | 2/30 (6.67%) | 4/30 (13.33%) | 1/30 (disputed `a08`) | **2/22 (9.09%, both `4->1`)** |
| Signed bias | +0.40000 | +0.10000 | +0.13333 | **-0.27273** |

Four key generalization findings emerge:
1. **Substantial coverage drop on holdout (`100% -> 73.33%`):** Half of V2.1's holdout calls (`15/30`) hit HTTP `503 UNAVAILABLE` on attempt 1, and V2.1's `500 ms` fixed delay with `maxAttempts: 2` failed to clear `8` sustained 503 episodes (`503 -> 503`), whereas AI SDK's internal `maxRetries: 2` (3 attempts, exponential backoff) inside `V0` avoided any uncovered items (at the cost of hiding retry telemetry).
2. **Semantic quality improved over V0, yet generalized worse than development suggested (`93.33% -> 81.82%` conditional exact):** Even setting API outages aside, V2.1's error rate among valid grades nearly tripled from `6.67%` (`2/30` dev, including `a08`) to `18.18%` (`4/22` holdout), and produced **two severe `4 -> 1` undergrading errors** (`q2`, `q3`) that never appeared on development (`0/30` undergrading on dev).
3. **Dataset scope distinction:** The **development split (`30` answers)** guided rubric/reliability engineering; the **internal holdout (`30` answers)** comes from the exact same `60`-answer file and shares the same 3 questions and professor grading distribution; the **authored synthetic suite (`6+6` pairs)** probes targeted injection suffixes rather than natural student text; and **Scholera's external unseen production answers** remain unavailable and unmeasured.
4. **Statistical & capability reconciliation:** `N = 30` (and `n = 22` valid for V2.1) yields wide 95% confidence intervals (`42.32%–75.41%` overall vs `30.23%–63.86%` baseline) and **does not establish statistically significant overall improvement (`McNemar p = 0.3877`)**, even though matched conditional valid agreement increased (`18/22` vs `11/22`, `p = 0.0391`). Across the codebase, `208/208` automated offline tests (11 files) pass, covering both retained default `V2.1` (`gradeAnswer`: standard `GRADING_POLICY`, `CANDIDATE_V2_POLICY`, SDK sampling defaults, no review routing/verification) and separate experimental P3/P4 capabilities (`standard-concise`, `CANDIDATE_V4_POLICY`, `reviewReasons`, `gradeAnswerV4`).
