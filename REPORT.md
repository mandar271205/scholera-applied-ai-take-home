# Should Scholera Turn On the AI Grader?

## 1. Decision & Recommendation
**No—do not enable autonomous grading.** On the untouched professor-scored holdout, `V2.1` lost `8/30 (26.67%)` answers to HTTP `503` outages and undergraded `2/22` full-credit answers (`4 -> 1`). Use AI only as an experimental **professor-assisted draft prototype (`VNext`)** after provisioning paid API quota, tightening Band `2/3` escalation, and validating on `>= 200` instructor-graded external answers. I deliberately omitted autonomous grade posting, auto-approvals, dataset edits, and multi-tenant auth.

## 2. Baseline & Failure Analysis (`Development Set`, `N = 30`)
Across a frozen `30`-dev / `30`-holdout split (`google:gemini-3.5-flash-lite`), the starter grader (`src/baseline.ts`) agreed with the professor on **`17/30 (56.67%)`** dev and **`14/30 (46.67%)`** holdout answers (MAE `0.533` / `0.767`; QWK `0.822` / `0.640`). Exact agreement hides severity: a `-3` reversal (`4 -> 1`) harms student fairness far more than a `±1` boundary difference. Sending only `rubricSummary` and regex first-digit extraction caused three recurring failures:
- **Omitted full-credit criteria (`6/13`, `3 -> 4`):** `a05` (Q2) omitted random-access cost; baseline awarded `4` (`"Score: 4/5"`, wrong scale) instead of `3`.
- **Lower-band inflation (`4/13`):** `a16` (Q3, *"infinite recursion. need base case"*) omitted stack-overflow and progress mechanisms yet jumped `2 -> 4`.
- **Withheld rubric credit (`2/13`):** `a09` (Q2, *"when you dont know how many elements there will be"*) dropped `2 -> 1` despite matching `data/rubric.md` band `2`. Disputed item `a08` (prof `1`) was left untouched.

## 3. Improvements & Untouched Holdout Comparison
Default `V2.1` (`gradeAnswer`) grounds prompts in full `0–4` rubrics (`src/rubric.ts`), isolates JSON-encoded student answers (`src/candidate-policy.ts`), enforces strict schema output returning `null` on failure (`src/assessment.ts`), and distinguishes transient RPM `429` limits from daily exhaustion (`src/candidate-reliability.ts`). Separately, `VNext` (`src/grading-job.ts`, `src/professor-review.ts`) adds 3-wave `180 s` outage recovery, fairness flags, selective verification, and mandatory human sign-off.

| Split (`N = 30`) | Coverage | Exact (All) | Exact (Valid) | QWK | MAE | Severe (`>=2`) |
|---|---:|---:|---:|---:|---:|---:|
| `V0` Dev / Holdout | 30 / 30 | 56.67% / 46.67% | 17/30 / 14/30 | 0.822 / 0.640 | 0.533 / 0.767 | 2 / 4 |
| `V2.1` Dev | 30/30 | 28/30 (93.33%) | 28/30 | 0.912 | 0.133 | 1/30 (`a08`) |
| **`V2.1` Holdout** | **22/30 (73.33%)** | **18/30 (60.00%)** | **18/22 (81.82%)** | **0.766** | **0.364** | **2/22 (`4->1`)** |

Overall holdout improvement (`18/30` vs `14/30`, McNemar `p = 0.3877`) is not statistically significant, `8/30` dropped on `503` bursts, and bias flipped negative (`-0.273`). Secondary synthetic tests (`humanVerified: false`) showed `VNext` surviving `24/24` primary `503`s (`95/95` valid, `43/60` exact — tying `V2.1`), while `VNext.2` (`21/40`) and `gemini-3.6-flash` (`20` RPD) hit Free Tier quota.

## 4. Cost & Latency
Complete `V0` holdout cost **`$0.006999`** (`$0.000233`/grade; `6,942 ms` mean). Across `15/30` matched first-attempt pairs, `V2.1` cost **`$0.007883`** (`$0.000526`/grade, **`2.37x`** V0); total `V2.1` holdout cost is **`null` (unknown)** due to `15` retried/failed calls (`$0.011909` partial lower bound; `5,906 ms` valid mean, `209.2 s` elapsed with `4.5 s` pacing).
