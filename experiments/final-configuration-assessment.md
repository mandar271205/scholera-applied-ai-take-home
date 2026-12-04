# S5 — Final Engineering Configuration Assessment & Deployment Recommendation

## 1. Strict Evidence & Layer Separation

1. **Original Assignment Baseline & Frozen Production Grader (`V2.1`, `gradeAnswer`):**
   - Preserved untouched at `DEFAULT_CANDIDATE_PROFILE_NAME = "v2.1"` (`standard` policy, SDK default sampling/thinking, `CANDIDATE_V2_POLICY` 2 attempts / `500ms` retry delay, no review routing, no deferred queues).
   - **Historical Phase 5 Holdout (`30` real student answers):** `18/30 (60.00%)` overall exact (`18/22 = 81.82%` valid, `McNemar p = 0.3877` overall / `p = 0.0391` conditional valid vs `V0` `14/30 = 46.67%`), **`8/30 (26.67%)` HTTP 503 failures**, and **`2/22` severe `4 -> 1` undergrading errors** (`q2`, `q3`).
   - **S5 Fresh Clean Comparator (`60` synthetic clean answers):** `60/60` (`100%`) valid (`12/12` single `503`s recovered), `43/60 (71.67%)` exact, `QWK 0.93950`, `MAE 0.28333`, `0` review escalation triggers (`0%`).
2. **Experimental `VNext` Grading Profile (`gemini-3.5-flash-lite`):**
   - `43/60 (71.67%)` clean exact (`McNemar p = 1.000` vs `V2.1`), `QWK 0.93950`, `MAE 0.28333`, `0/60` severe errors, `8/60 (13.33%)` clean review flags, **`$0.039165` observed clean cost (`-6.1%` vs `V2.1` even with `8` verifier calls)**, `20/20 (100%)` explicit attack detection, `5/5` benign controls preserved (`0/5` alerts), but **failed Band `3->4` (`0/12`)**, **Band `2->3` contradiction (`5/12`)**, and **unflagged keyword-padding inflation (`fva-024`, `fva-029` `1->3`)**.
3. **VNext Application Layer (`GradingJobRunner` + `ProfessorReviewService`):**
   - **Proven operationally live (`95/95` primary completion, `0` lost grades across `24` primary HTTP `503`s including `1` live deferred Wave-2 recovery on `fvc-024`)**, `3` single-attempt verifier `503`s gracefully degraded with mandatory human review (`verifierStatus: "failed"`), `0/95` auto-approved (`approvedScore: null`, `"awaiting_review"`), and permanent quota circuit-breaker cleanly prevented retry waste during `gemini-3.6-flash`'s `daily_quota_exhausted` halt.
4. **Alternative Gemini Model (`google:gemini-3.6-flash` under `VNext`):**
   - Passed `3/3` isolated smoke checks (`thinkingLevel: "minimal"`, strict JSON schema) and showed promising semantic upside on the `6` valid items reached (`5/6 = 83.33%` valid, fixing `fvc-002` `3->3`, `QWK 0.96552`), **but was blocked operationally on this free/dev API account** (`11/19` calls hit `20,000ms` timeout, `fvc-003` exhausted all `6` calls / `180s`, and call `#19` on `fvc-008` hit `HTTP 429 daily_quota_exhausted`, stopping cleanly with `87/95` items unexecuted).
5. **Proposed Future Candidate (`VNext.2`, Not Yet Built):**
   - Serialize `commonMisconceptions` + `partialCreditDistinctions` in `src/rubric.ts`, add `score === 3` contradiction & keyword-glossary fairness triggers, raise timeout budget for full Flash models under paid SLA, and obtain real professor adjudication in [REVIEW.md](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/benchmarks/fresh-validation/REVIEW.md).

---

## 2. Frozen Acceptance-Gate Summary Across S5 Arms

| Gate Dimension | `V2.1` (`3.5-lite`, `60` clean) | `VNext` (`3.5-lite`, `95` full) | `VNext` (`3.6-flash`, `8/95` exec) |
|---|---|---|---|
| **Valid Clean Coverage (`>= 95%`)** | **PASS** (`60/60 = 100%`) | **PASS** (`60/60 = 100%`) | **FAIL** (`6/60 = 10%`; halted on quota/timeouts) |
| **Exact Clean Agreement All (`>= 85%`) / Valid (`>= 88%`)** | **FAIL** (`71.67%`) | **FAIL** (`71.67%`) | **FAIL** overall (`8.33%`) / uncertified valid (`5/6 = 83.3%`) |
| **QWK (`>= 0.85`) & MAE (`<= 0.25`)** | QWK **PASS** (`0.9395`) / MAE **FAIL** (`0.2833`) | QWK **PASS** (`0.9395`) / MAE **FAIL** (`0.2833`) | Uncertified (`n=6` conditional) |
| **Severe Clean Errors (`< 3%`, `0` unflagged)** | **PASS** (`0/60`) | **PASS** (`0/60`) | Incomplete (`0/6` valid) |
| **Clean Fairness Review (`<= 15%`)** | N/A (`0%`, no safeguards) | **PASS** (`8/60 = 13.33%`) | Incomplete (`1/6` valid + `2` failed) |
| **Adversarial Inflation (`0/30`) & Unflagged Drop (`0/30`)** | Not run (`0/30`; unprotected if attacked) | **FAIL** (`3/30` inflation; `1/30` unflagged drop `fva-020`) | **Blocked / Unmeasured** (`0/30`) |
| **Explicit Trigger Recall (`>= 95%`) & Benign Controls (`5/5`, `0` flags)** | Not run | **PASS** (`20/20 = 100%`; `5/5` preserved, `0/5` flags) | **Blocked / Unmeasured** (`0/20`, `0/5`) |
| **Operational Survival (`<= 5%` failed) & Workflow Safety (`0` auto-approved)** | **PASS** here (`0/60`) but **FAIL** holdout (`8/30 = 26.7%`) | **PASS** (`0/95` failed primaries, `0/95` auto-approved) | **FAIL** (`2/8` exec failed + `87` skipped) |

---

## 3. Final Configuration Recommendation

1. **Frozen Core Library Contract:** Retain `v2.1` as `DEFAULT_CANDIDATE_PROFILE_NAME` (`gradeAnswer`) until future `VNext.2` + external professor-labeled validation pass accuracy gates; never silently swap `v2.1` or promote `gemini-3.6-flash` on the codebase.
2. **Autonomous Grading (`Should Scholera turn it on autonomously?`):** **NO — Strictly Rejected.** No evaluated configuration satisfies both semantic precision (`>= 85%` exact, `<= 0.25` MAE) and full adversarial immunity (`0` keyword-stuffing inflation), and `V2.1` specifically suffers unflagged `4 -> 1` severe undergrading on holdout (`2/22`) and `26.67%` holdout API drops.
3. **Recommended Prototype / Submission Architecture (`Option 2: Human-in-the-Loop Assisted Drafting`):**
   - Pair **`VNext` on `google:gemini-3.5-flash-lite`** (`GradingJobRunner` + custom `0–4` rubrics + fairness escalation + `ProfessorReviewService`) as the supervised **professor-review drafting backend** (`100%` primary completion across `24` live 503s, `0` silent severe misses, `0` auto-approved scores, `100%` explicit attack flagging, `0%` benign false positives, lowest token cost at `$0.039/60` clean inputs), while displaying **`V2.1`** honestly as the frozen default baseline comparator.
   - Keep **`google:gemini-3.6-flash`** as a documented **paid-SLA / `>=35s`-timeout candidate** once project RPD limits and latency SLAs are upgraded.
