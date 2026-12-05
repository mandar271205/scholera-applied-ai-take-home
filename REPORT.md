# Should Scholera Turn On the AI Grader?

## 1. Decision & Recommendation
**No—do not enable autonomous grading.** Even after `V2.1` rubric and schema fixes, holdout outages and severe undergrading persisted. Use AI only as a **professor-assisted draft prototype (`VNext`)** requiring explicit human sign-off. Potential next steps include expanded API quota, tighter Band 2/3 escalation, and a ~200-answer instructor-scored pilot. Deliberately omitted: auto-posting, auto-approvals, dataset edits, LMS integration, and multi-tenant auth.

## 2. Original Grader & Failure Causes (`Development Set`, `N = 30`)
On a frozen 30-dev / 30-holdout split (`google:gemini-3.5-flash-lite`), `src/baseline.ts` matched **17/30 (56.67%)** dev and **14/30 (46.67%)** holdout answers (`14,209 ms` dev mean; SDK retries untracked). Exact agreement hides `-3` drops (`4 -> 1`). Passing only `rubricSummary` alongside brittle `\d` extraction aligned with three error patterns:
- **Omitted full-credit criteria (`6/13`, `3 -> 4`):** `a05` (Q2) omitted random-access downside; output printed `"Score: 4/5"`, awarding 4 instead of 3.
- **Lower-band overgrading (`4/13`):** `a16` (Q3, *"infinite recursion. need base case"*) credited unstated stack overflow (`2 -> 4`).
- **Withheld rubric credit (`2/13`):** `a09` (Q2, *"when you dont know how many elements there will be"*) dropped `2 -> 1` despite band 2. Disputed `a08` stayed untouched.

## 3. Improvements & Untouched Holdout Generalization
Default `V2.1` (`gradeAnswer`) applies full 0–4 rubrics (`src/rubric.ts`), JSON-isolated answers (`src/candidate-policy.ts`), strict schema validation returning `null` on failure (`src/assessment.ts`), and quota-vs-throttling 429 handling (`src/candidate-reliability.ts`), reaching **28/30 (93.33%)** on dev (`0.912` QWK, `0.133` MAE; disputed `a08` sole severe miss).

| Holdout (`N = 30`) | Coverage | Exact (All) | Exact (Valid) | QWK | MAE (Valid) | Bias |
|---|---:|---:|---:|---:|---:|---:|
| Baseline `V0` | 30/30 | 14/30 (46.67%) | 14/30 (46.67%) | 0.640 | 0.767 (`n=30`) | +0.100 |
| **Candidate `V2.1`** | **22/30 (73.33%)** | **18/30 (60.00%)** | **18/22 (81.82%)** | **0.766** | **0.364 (`n=22`)** | **-0.273** |

On the untouched holdout, overall exact agreement improved from 46.67% to 60.00%, but the gain was not statistically significant (`McNemar p = 0.3877`; matched `n=22` pairs rose `11/22` to `18/22`, `p = 0.0391`; MAE compares different valid subsets). Eight candidate assessments failed during HTTP 503 outages, and two of 22 valid assessments undergraded score-4 answers from 4 to 1.

Additional synthetic experiments (`humanVerified: false`; independent human validation remains pending) demonstrated deferred outage recovery, criterion-level evidence assessment, and selective review safeguards. `VNext` completed all 95 primary assessments, while `VNext.2` flagged all 12 attacks in a separate evaluation, although three still inflated scores and one benign snippet falsely flagged. More complex policies and `gemini-3.6-flash` retesting did not consistently improve agreement. These experiments support a professor-assisted prototype, not autonomous deployment.

## 4. Usage-Based Cost & Latency
Costs reflect standard token rates (`experiments/pricing.json`), not invoices. Complete `V0` holdout cost **`$0.006999`** (`$0.000233`/grade; `6,942 ms` mean, `N=30`). On 15 matched first-attempt pairs, `V2.1` cost **`$0.007883`** (`$0.000526`/grade, `2.37x` `V0`); total `V2.1` holdout cost is **`null` (unknown)** across 15 retried/failed calls (`$0.011909` partial lower bound; `5,906 ms` mean over 30 selected items including retries; `209.2 s` wall clock).
