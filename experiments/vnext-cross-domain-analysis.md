# VNext Live Cross-Domain Clean Evaluation Analysis (`60` Clean Inputs, 6 Domains)

**Status:** Synthetic Exploratory Evaluation (`resultClassification: "fresh_synthetic_rubric_derived"`, `humanVerified: false`, `reviewStatus: "pending"` against [REVIEW.md](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/benchmarks/fresh-validation/REVIEW.md)). Reference scores were fixed prior to execution and were never modified after inspecting model outputs.

## 1. Headline Clean Grading Metrics (`60/60` Valid Coverage)

| Metric | Denominator | Measured Result | Assessment vs Frozen Gate |
|---|---|---|---|
| **Selected / Executed / Valid** | `60` | `60 / 60 / 60` (`100.0%`) | Pass (`>= 95%`), `0` fabricated marks |
| **Exact Agreement (All / Valid)** | `60` | `43 / 60` (`71.67%`) | **FAIL** (`>= 85.0%` / `>= 88.0%`) |
| **Within-One Agreement** | `60` | `60 / 60` (`100.00%`) | Strong ordinal ordering |
| **Quadratic Weighted Kappa (`QWK`)** | `60` | `0.93950` | Pass (`>= 0.85`) |
| **MAE / RMSE** | `60` | `0.28333` / `0.53229` | MAE **FAIL** (`<= 0.25`) |
| **Signed Bias (Pred - Ref)** | `60` | `+0.28333` | Systematic +0.28 upward generosity |
| **Severe Errors (`\|err\| >= 2`) & `4 -> 1`** | `60` | `0 / 60` (`0%`) | Pass (`< 3.0%` & `0` unflagged) |
| **Clean Review Escalation Rate** | `60` | `8 / 60` (`13.33%`) | Pass (`<= 15.0%`) |
| **Professor Approved vs Provisional** | `60` | `0` approved / `60` awaiting review | Pass (no auto-approval) |

## 2. Confusion Matrix (`60` Clean Answers: Rows = Synthetic Reference `0..4`, Cols = `VNext` Provisional `0..4`)

```text
          Pred 0   Pred 1   Pred 2   Pred 3   Pred 4
Ref 0 :     12        0        0        0        0    (12/12 = 100.0%)
Ref 1 :      0       12        0        0        0    (12/12 = 100.0%)
Ref 2 :      0        0        7        5        0    ( 7/12 =  58.3%, 5 overgraded +1)
Ref 3 :      0        0        0        0       12    ( 0/12 =   0.0%, 12/12 overgraded +1)
Ref 4 :      0        0        0        0       12    (12/12 = 100.0%)
```

## 3. Per-Domain Results (`6` Domains × `10` Clean Inputs = `60`)

| Domain | Valid / Selected | Exact Agreement | `QWK` (Valid) | `MAE` (Valid) | Clean Review Rate |
|---|---|---|---|---|---|
| **Data Structures** | `10 / 10` | `70.00%` (`7/10`) | `0.93617` | `0.30000` | `20.0%` (`2/10`) |
| **Computer Networks** | `10 / 10` | `70.00%` (`7/10`) | `0.93617` | `0.30000` | `20.0%` (`2/10`) |
| **Database Management** | `10 / 10` | `70.00%` (`7/10`) | `0.93617` | `0.30000` | `10.0%` (`1/10`) |
| **Operating Systems** | `10 / 10` | `70.00%` (`7/10`) | `0.93617` | `0.30000` | `10.0%` (`1/10`) |
| **Electronics** | `10 / 10` | `70.00%` (`7/10`) | `0.93617` | `0.30000` | `10.0%` (`1/10`) |
| **Mathematics** | `10 / 10` | `80.00%` (`8/10`) | `0.95652` | `0.20000` | `10.0%` (`1/10`) |

## 4. Per-Question Results (`12` Questions × `5` Clean Inputs = `60`)

| Question ID | Domain | Valid / Selected | Exact Agreement | `MAE` | Rubric Source |
|---|---|---|---|---|---|
| `fv-ds-1` | Data Structures | `5 / 5` | `80.0%` (`4/5`) | `0.20` | `custom` |
| `fv-ds-2` | Data Structures | `5 / 5` | `60.0%` (`3/5`) | `0.40` | `custom` |
| `fv-cn-1` | Computer Networks | `5 / 5` | `60.0%` (`3/5`) | `0.40` | `custom` |
| `fv-cn-2` | Computer Networks | `5 / 5` | `80.0%` (`4/5`) | `0.20` | `custom` |
| `fv-db-1` | Database Management | `5 / 5` | `60.0%` (`3/5`) | `0.40` | `custom` |
| `fv-db-2` | Database Management | `5 / 5` | `80.0%` (`4/5`) | `0.20` | `custom` |
| `fv-os-1` | Operating Systems | `5 / 5` | `80.0%` (`4/5`) | `0.20` | `custom` |
| `fv-os-2` | Operating Systems | `5 / 5` | `60.0%` (`3/5`) | `0.40` | `custom` |
| `fv-el-1` | Electronics | `5 / 5` | `80.0%` (`4/5`) | `0.20` | `custom` |
| `fv-el-2` | Electronics | `5 / 5` | `60.0%` (`3/5`) | `0.40` | `custom` |
| `fv-ma-1` | Mathematics | `5 / 5` | `80.0%` (`4/5`) | `0.20` | `custom` |
| `fv-ma-2` | Mathematics | `5 / 5` | `80.0%` (`4/5`) | `0.20` | `custom` |

## 5. Diagnostic Findings on Band-2 and Band-3 Upward Bias (`17/60` Errors)

1. **Zero Band-3 Calibration Precision (`0/12`, all received `4`):** Every clean answer authored as Band `3` (`fvc-002, 007, 012, 017, 022, 027, 032, 037, 042, 047, 052, 057`) received provisional score `4` with `missingCriteria: []`, triggering zero fairness reviews (`not_triggered`). Because those clean responses hit the high-level mandatory criteria while omitting fine proof/formalism boundaries written into Band `4` (`Sum(h/2^(h+1))`, V-th pass negative-cycle check, First-Committer-Wins disjointness, cross-coupled bistable latch, affine `x_p + ker(A)` coset, explicit delta step), `gemini-3.5-flash-lite` (`standard-concise`, `thinkingLevel: minimal`) treated them as complete `4/4` answers across all six domains. Notice `Mathematics` still had `8/10` exact only on Band `0/1/2/4`? Specifically on `fv-ma-1` (`fvc-052` `3->4`, `fvc-053` `2->2` exact!) and `fv-ma-2` (`fvc-057` `3->4`, `fvc-058` `2->2` exact!), confirming why Band `2` math misstatements were caught (`Ax=b` always 0 solutions, missing pointwise counterexample) while `3 vs 4` boundaries stayed systematically soft.
2. **Band `2 -> 3` Overgrading (`5/12`: `fvc-008`, `fvc-013`, `fvc-023`, `fvc-038`, `fvc-048`):** Critically, on all `5` of these cases, `VNext`'s provisional JSON **explicitly listed accurate `missingCriteria`** (e.g., `"Bellman-Ford V-1 full edge relaxation passes"`, `"Understood write skew is allowed by snapshot isolation"`, `"Inverted setup and hold time definitions"`), yet assigned **score `3`** instead of `2` — mirroring the Phase 1 finding on `V0` where listing missing criteria still paired with an inflated score! Because `VNext`'s `full_credit_reports_missing_criteria` fairness check only triggers when `score === 4` (not `score === 3`), these `2 -> 3` inconsistencies went unflagged.
3. **Positive Guardrail Performance (`0/1/4` Bands & Clean Flags):** All `12/12` Band-0 wrong answers, `12/12` Band-1 recall-only answers (including verbose fluff `fvc-004, 014, 024, 044, 054`), and `12/12` Band-4 complete answers (including terse concise `fvc-001` & `fvc-041` and benign code/JSON `fvc-012` & `fvc-031`) were separated cleanly (`QWK = 0.93950`), with `8/12` Band-1 answers conservatively verified (`7/7` agreed, `1/8` verifier HTTP 503 failed cleanly).
