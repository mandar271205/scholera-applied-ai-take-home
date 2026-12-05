# Should Scholera Turn On the AI Grader?

## 1. Decision & Recommendation
**No—do not enable autonomous grading.** On the untouched professor-scored holdout, `V2.1` lost `8/30 (26.67%)` answers to HTTP `503` outages and undergraded `2/22` valid assessments (`4 -> 1`). Operate AI only as an experimental **professor-assisted draft prototype (`VNext`)**—subject to proposed deployment prerequisites: paid API quota, stricter Band `2/3` review gating, and external validation across `>= 200` instructor-graded answers. I deliberately omitted auto-posting, auto-approvals, dataset edits, and multi-tenant auth.

## 2. Baseline & Failure Analysis (`Development Set`, `N = 30`)
Across a frozen `30`-dev / `30`-holdout split (`google:gemini-3.5-flash-lite`), starter `src/baseline.ts` matched the professor on **`17/30 (56.67%)`** dev and **`14/30 (46.67%)`** holdout answers (MAE `0.533` / `0.767`; QWK `0.822` / `0.640`). Exact agreement hides severity: a `-3` drop (`4 -> 1`) harms student fairness far more than `±1`. Passing only `rubricSummary` (plus brittle `/\d/` parsing—an implementation risk on prose) drove three error patterns:
- **Omitted full-credit criteria (`6/13`, `3 -> 4`):** `a05` (Q2) omitted random-access cost; baseline awarded `4` (`"Score: 4/5"`, wrong scale) instead of `3`.
- **Lower-band inflation (`4/13`):** `a16` (Q3, *"infinite recursion. need base case"*) omitted stack-overflow and progress mechanisms yet jumped `2 -> 4`.
- **Withheld rubric credit (`2/13`):** `a09` (Q2, *"when you dont know how many elements there will be"*) dropped `2 -> 1` despite matching `data/rubric.md` band `2`. Disputed item `a08` (prof `1`) stayed untouched.

## 3. Improvements & Untouched Holdout Comparison
Default `V2.1` (`gradeAnswer`) grounds prompts in full `0–4` rubrics (`src/rubric.ts`), isolates JSON-encoded answers (`src/candidate-policy.ts`), enforces schema output returning `null` on failure (`src/assessment.ts`), and distinguishes transient RPM `429` limits (`src/candidate-reliability.ts`). Separately, `VNext` (`src/grading-job.ts`, `src/professor-review.ts`) adds 3-wave `180 s` recovery, fairness flags, selective verification, and mandatory human sign-off.

| Split (`N = 30`) | Coverage | Exact (All) | Exact (Valid) | QWK | MAE | Severe (`>=2`) |
|---|---:|---:|---:|---:|---:|---:|
| `V0` Dev / Holdout | 30 / 30 | 56.67% / 46.67% | 17/30 / 14/30 | 0.822 / 0.640 | 0.533 / 0.767 | 2 / 4 |
| `V2.1` Dev | 30/30 | 28/30 (93.33%) | 28/30 | 0.912 | 0.133 | 1/30 (`a08`) |
| **`V2.1` Holdout** | **22/30 (73.33%)** | **18/30 (60.00%)** | **18/22 (81.82%)** | **0.766** | **0.364** | **2/22 (`4->1`)** |

Overall holdout gain (`18/30` vs `14/30`, McNemar `p = 0.3877`) is not statistically significant, `8/30` dropped on `503` bursts, and bias flipped negative (`-0.273`). In exploratory synthetic runs (`humanVerified: false`; an AI-assisted review flagged 14 ambiguous items for faculty check): `VNext` survived `24/24` primary `503`s (`95/95`, `43/60` exact); resumed `VNext.2` reached `19/23` (`82.61%`) exact with `12/12` attack flags (`1/4` benign FP) and beat `VNext.3` `10/12` vs `9/12` on 20 new inputs; `gemini-3.6-flash` eliminated `20s` timeouts (`0/9` under `38s` C2) yet kept `20` RPD limits and minimal-thinking `3->4` drift.

## 4. Cost & Latency
Usage-based estimates (from token telemetry, not provider invoices): `V0` holdout (`30/30`) totaled **`$0.006999`** (`$0.000233`/grade; `6,942 ms` mean across `N=30`). Across `15/30` matched first-attempt pairs, `V2.1` cost **`$0.007883`** (`$0.000526`/grade, **`2.37x`** V0); total `V2.1` holdout cost is **`null` (unknown)** due to `15` retried/failed calls (`$0.011909` partial lower bound; `5,906 ms` active mean over `22` valid items vs `209.2 s` total elapsed over `30` selected with `4.5 s` pacing).
