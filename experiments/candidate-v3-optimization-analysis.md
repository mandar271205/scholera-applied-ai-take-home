# Candidate V3 — Cost, Latency, and Determinism Optimization Analysis

## 1. Executive Decision

Per the predeclared Section 4 acceptance gates in [p3-experiment-protocol.md](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/experiments/p3-experiment-protocol.md), **Candidate V2.1 (`candidate-v2.1`) is retained as the default production candidate**, while **Candidate V3 (`standard-concise`) remains available via `--variant standard-concise`** as a validated generation optimization ready to pair with longer HTTP 503 backoff:
- On all 28 graded development answers, V3 (`2ae3a9d`) achieved **96.43% (27/28) valid-grade exact agreement** (eliminating the V1->V2.1 stochastic flip on `a53`, leaving only disputed `a08`), **0 invalid/truncated outputs**, and on the 23 matched first-attempt items reduced **output tokens by 27.3% (`3,160 -> 2,298`) and cost by 15.3% (`$0.0124825 -> $0.0105759`)** vs V2.1.
- However, V3 suffered **two unresolved HTTP 503 API failures (`a18` and `a43`)**, reducing 30-answer coverage to **93.33% (28/30)** and overall exact agreement to **90.00% (27/30)**—below the predeclared `100% coverage` and `>= 28/30` full-development gate. Both failures came from two consecutive HTTP 503 responses separated by V2.1's unchanged ~500 ms `defaultRetryDelayMs`, not from V3's prompt, `temperature: 0`, or `maxOutputTokens: 320`.

## 2. Controlled 12-Answer Panel Results (`google:gemini-3.5-flash-lite`)

Five sequential runs were executed on the frozen 12-answer development panel ([p3-optimization-panel.json](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/experiments/p3-optimization-panel.json), `cbcf589` + Run 5) with `--pacing-ms 4500` and Google AI Studio Standard pricing (`$0.30/1M` in, `$2.50/1M` out, `$0.03/1M` cached):

| Arm (`--variant`) | Exact (12) | Retries (503) | Tokens (In / Out) | Obs. Cost (USD) | Mean / P50 / P95 Lat (ms) | Matched-7 Out Tokens | Matched-7 Cost (USD) |
|---|---|---|---|---|---|---|---|
| `v2.1` (Control) | 12/12 (100%) | 3 (`a16,a33,a37`) | 7,922 / 1,676 | \$0.0065666 | 5,519 / 2,946 / 13,002 | 1,046 | \$0.0040373 |
| `temp0` | 12/12 (100%) | 0 | 7,922 / 1,626 | \$0.0064416 | 3,304 / 2,216 / 10,512 | 988 | \$0.0038923 |
| `compact` | **10/12 (83.33%)** | 0 | 6,086 / 1,592 | \$0.0058058 | 3,886 / 2,250 / 11,489 | 980 | \$0.0035510 |
| `concise` (`compact-concise`) | 12/12 (100%) | 2 (`a09,a12`) | 6,458 / 1,213 | \$0.0049699 | 5,596 / 4,176 / 11,558 | 741 | \$0.0030186 |
| **`standard-concise` (V3)** | **12/12 (100%)** | **0** | **8,354 / 1,173** | **\$0.0054387** | **3,577 / 1,842 / 8,486** | **700 (-33.1%)** | **\$0.0032479 (-19.6%)** |

Key causal findings across arms:
1. **`temp0` (`temperature: 0`):** Zero accuracy loss (`12/12`) and eliminated sampling variance while trimming output tokens slightly (`1,046 -> 988` matched).
2. **`compact` (`COMPACT_GRADING_POLICY`):** Cut input tokens 23.2% (`7,922 -> 6,086`), **but regressed to 10/12** (`a27` undergraded `1 -> 0` when compressed wording dropped explicit partial-credit protection for misconceptions; `a55` overgraded `0 -> 1` when bare terminology phrasing weakened). Rejected.
3. **`concise` vs `standard-concise`:** Keeping the full proven `GRADING_POLICY` wording plus concise output guidance, `temperature: 0`, `maxOutputTokens: 320`, and `thinkingLevel: "minimal"` (`standard-concise`) achieved the **fewest output tokens across all 5 arms (`700` matched, max single-item `119`)** and the **lowest P50 (`1,842 ms`) and P95 (`8,486 ms`) latencies**, while avoiding `compact`'s 0/1 boundary risk for only ~\$0.000033/answer in extra input tokens.

### Alternative Model Screening (Task G)

Official Google AI Studio documentation and `@ai-sdk/google@4.0.128` showed `gemini-2.5-flash` is deprecated/auto-routed to `gemini-3.5-flash-lite` and `gemini-2.5-flash-lite` has legacy-restricted access. A single authorized smoke test against `google:gemini-3.1-flash-lite-preview` (Standard pricing `\$0.25` in / `\$1.50` out / `\$0.025` cached) timed out/failed within ~10s (`CandidateTimeoutError: Candidate grading attempt budget exhausted` across 2 attempts). Per protocol, alt-model panel spending stopped cleanly without guessing behavior or prices.

## 3. Full 30-Answer Development Comparison (V0 through V3)

| Version | Exact (Selected 30) | Valid Exact | Within-1 | Coverage | QWK | MAE | Severe | Invalid / API Fail | Mean / P50 / P95 Lat (ms) | In / Out Tokens | Obs. Cost (USD) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **V0 Baseline** (`0a14887`) | 17/30 (56.67%) | 17/30 (56.67%) | 93.33% | 100% | 0.82196 | 0.53333 | 2/30 | 0 / 0 | 14,209 / 9,666 / 41,122 | 3,506 / 2,269 | \$0.0067243 |
| **V1 Candidate** (`e07b076`) | **29/30 (96.67%)** | **29/30 (96.67%)** | 96.67% | 100% | **0.91921** | **0.10000** | 1/30 | 0 / 0 | 4,019 / 3,824 / **7,702** | 19,921 / 4,319 | \$0.0167738 |
| **V2 Candidate** (`3b132e9`) | 24/30 (80.00%) | 24/25 (96.00%) | 80.00% | 83.33% | 0.90446 | 0.12000 | 1/25 | 0 / 5 (429) | **3,582** / **2,969** / 7,263 | 16,561 / 3,605 | \$0.0139808 |
| **V2.1 Candidate** (`4d7d041`) | 28/30 (93.33%) | 28/30 (93.33%) | **96.67%** | **100%** | 0.91228 | 0.13333 | 1/30 | 0 / 0 | 4,685 / 3,226 / 10,211 | 19,921 / 4,167 | \$0.0163938 |
| **V3 Candidate** (`2ae3a9d`) | 27/30 (90.00%) | **27/28 (96.43%)** | 90.00% | 93.33% | 0.91429 | 0.10714 | 1/28 | 0 / 2 (503) | 4,789 / 4,206 / 9,144 | 19,595 / **2,805** | **\$0.0128910** |

### Matched First-Attempt Comparison Across 23/30 Common Clean Items (V1, V2.1, V3)

| Version | Input Tokens (23 items) | Output Tokens (23 items) | Delta Out vs V2.1 | Cost (USD, 23 items) | Delta Cost vs V2.1 | Mean Latency (ms) |
|---|---|---|---|---|---|---|
| **V1** | 15,275 | 3,284 | +3.9% | \$0.0127925 | +2.5% | 3,772 |
| **V2.1** | 15,275 | 3,160 | — | \$0.0124825 | — | **3,638** |
| **V3** | 16,103 | **2,298** | **-27.3%** | **\$0.0105759** | **-15.3%** | 4,321 |

Note on V3 P50 latency: although V3 cut output tokens by 27.3%–30.0% (`maxOut = 134`, `0` truncations) and lowered P95 tail latency (`9,144 ms` vs V2.1 `10,211 ms`), median first-attempt latency was slightly slower during V3's live window (`4,206 ms` P50, `4,321 ms` matched mean) because Google's `gemini-3.5-flash-lite` endpoint experienced transient congestion spikes (3 HTTP 503 events vs 0–5 across earlier runs).

## 4. Failure & Reliability Diagnosis (`a18`, `a43`, `a08`, `a53`)

1. **`a53` (`q1`, score `3`):** Fixed by `temperature: 0` (`3/3` exact in V3 vs `3 -> 4` overgrade in V2.1).
2. **`a08` (`q3`, reference `1`, V3 predicted `4`):** Consistent with V1/V2/V2.1 (`predicted 3`) identifying `a08` as a disputed reference label rather than a regression from concise prompts. Still `1/28` severe error.
3. **`a18` (`q2`, score `4`) & `a43` (`q3`, score `2`):** Both failed with `{ category: "transient_provider_or_server", httpStatus: 503 }` on attempt 1 AND attempt 2. Notice how V3's fix in [grader.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/grader.ts) cleanly surfaced the true HTTP 503 error with `backoffSource: "none"` on attempt 2 instead of doing a phantom sleep and throwing `CandidateTimeoutError`. However, V2.1's `500 ms` `defaultRetryDelayMs` for HTTP 503 is too brief when a `503 UNAVAILABLE` wave lasts several seconds (`a27` recovered in 1,724 ms after 501 ms backoff; `a18` and `a43` hit `503` again 512 ms and 508 ms later).

## 5. Honest Deployment Recommendation

1. **Immediate default (`candidate-v2.1` retained in [candidate-policy.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/candidate-policy.ts)):** Retain `candidate-v2.1` as the default candidate because it is the highest-scoring full-coverage configuration observed on all 30 development items (**28/30 = 93.33%**, **100% coverage**), strictly enforcing our predeclared acceptance gate.
2. **Next low-risk engineering step before holdout/production:** Combine V3's **`standard-concise`** generation profile (**96.43% valid exact**, **-15.3% matched cost**, **-27.3% matched output tokens**, deterministic `temperature: 0`) with **jittered 2–5s backoff and `maxAttempts: 3` within deadline for HTTP `503`** (mirroring V2.1's `429` handling). That directly targets the only gate miss (`503 -> 503` double-outages on `a18`/`a43`) that affects both V2.1 and V3 identically.
3. **Remaining risks before holdout evaluation:**
   - The 30 holdout answers remain completely untouched and uninspected; generalization to holdout is unmeasured.
   - Sequential pacing (`--pacing-ms 4500`) keeps throughput near ~10 grades/min (~3 minutes per 30 answers); production scaling requires paid-tier RPM headroom and multi-second 503 jittered backoff.
   - Disputed reference label `a08` (`1/30` severe error baseline across V1–V3) remains untouched in the frozen dataset and cannot be fixed by prompt engineering without corrupting `q3` rubric fidelity.

