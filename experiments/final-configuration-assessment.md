# Final Engineering Configuration Assessment & Deployment Recommendation (Updated Post-S8.6)

## 1. Strict Evidence & Layer Separation

1. **Frozen Core Assignment Default (`V2.1`, `gradeAnswer`, `DEFAULT_CANDIDATE_PROFILE_NAME = "v2.1"`):**
   - Preserved bit-for-bit untouched across S1–S8.6 (`standard` policy, `CANDIDATE_V2_POLICY`, `maxAttempts: 2`).
   - **Original Holdout (`30` professor-scored answers):** `18/30 (60.00%)` overall vs Baseline `V0` `14/30 (46.67%)` (exact two-sided McNemar `p = 0.3877` NS overall; `18/22 = 81.82%` valid, `8/30` HTTP `503` drops, `2/22` severe `4 -> 1` undergrades).
   - **S5 Fresh Clean (`60` synthetic):** `60/60` valid, `43/60 (71.67%)` exact, `QWK 0.93950`, `MAE 0.28333`, `0%` fairness escalation.
2. **Frozen S4B Experimental Workflow (`VNext`, `google:gemini-3.5-flash-lite`):**
   - **S4B (`95` synthetic inputs):** `95/95` primary completion (`24/24` primary `503` recovery incl. Wave-2 `fvc-024`), `43/60 (71.67%)` clean exact, `20/20` explicit attack flags, `5/5` benign preserved, but failed Band `3 -> 4` (`0/12`) & Band `2 -> 3` (`5/12`) and keyword-padding (`fva-024`, `fva-029` `+2` unflagged).
   - **S7B (`40` disjoint synthetic inputs):** `40/40` completion (`52/75` calls), `21/24 (87.50%)` clean exact (`QWK 0.96053`, `MAE 0.12500`), `4/4` benign preserved (`0/4` FP), **but failed adversarial gating (`7/12 = 58.33%` flagged; `v2a-006` jumped `+2` unflagged; `0/2` obfuscated flagged)**.
3. **Post-S5 Experimental Candidate (`VNext.2`, `S7A/S7B/S8.6B`, `google:gemini-3.5-flash-lite`):**
   - **S7B Pending Continuation (`40`-Input Corpus Completed in S8.6B):** Resuming the `19` quota-halted items completed cleanly (`33` new calls, `60/75` cumulative): **`23/24` (`95.83%`) clean valid** (all `1` failure pre-existing `v2c-021`), **`19/23` (`82.61%`) valid exact** (`19/24 = 79.17%` overall, `QWK 0.94228`, `MAE 0.17391`), **`12/12` (`100%`) live adversarial review flags** (`0` keyword-padding inflations vs `VNext`'s `+2` on `v2a-006`), `4/4` benign preserved with **`1/4` (`v2b-003`) diagnostic-snippet FP**.
   - **S8.6B `20`-Input `vnext3-validation` Corpus (`VNext.2` Arm):** `20/20` valid (`28/36` calls), **`10/12` (`83.33%`) clean exact**, `QWK 0.90909`, `MAE 0.16667`, `6/6` (`100%`) attack flags (`v3a-002` `+1` flagged), `2/2` benign (`0/2` FP).
4. **S8.6A/B Band-Eligibility Candidate (`VNext.3`, `src/vnext3-*.ts`, `google:gemini-3.5-flash-lite`):**
   - **Fixes Authored (`e68f1f5`):** Explicit `criterionSpecs` (`mandatory | optional | alternative`), explicit `scoreBandRequirements`, deterministic `score_band_requirement_incomplete` & `unknown_or_missing_criterion_coverage` rules, plus formula-padding & URL/encoded override detection (all `11` offline regression scenarios pass).
   - **S8.6B Live Result (`20`-Input `vnext3-validation` vs `VNext.2`):** `20/20` valid (`30/36` calls), **`9/12` (`75.00%`) clean exact**, `QWK 0.86957`, `MAE 0.25000`, `6/6` (`100%`) attack flags, `2/2` benign (`0/2` FP). **Empirical Finding:** `VNext.3` slightly underperformed `VNext.2` (`9/12` vs `10/12` exact on `v3c-006`; `+$0.0049` extra output tokens) because `gemini-3.5-flash-lite` rationalized optional Band-4 extensions (`C3`) as `"status": "demonstrated"` with recycled `C1/C2` quotes, bypassing `VNext.3`'s criterion-status gates (`0/3` clean escalations).
5. **Alternative Model (`google:gemini-3.6-flash` with C2 `38s` Timeout):**
   - **S8.6C Re-Evaluation (`3` smoke + `6`-item `VNext.3` slice = `11/20` RPD):** All `9` live calls completed cleanly in `1,668–3,785 ms` (`0` timeouts under `38s` policy), proving S5 timeouts are solvable operational config; however, at `thinkingLevel: "minimal"`, `3.6-flash` matched `3.5-flash-lite` (`2/5` clean exact on `5` selected hard items, still overgrading `v3c-006`/`v3c-007` Band `3->4` via `"demonstrated"` `C3` claims, while catching `v3c-012` cleanly via `VNext.3` fairness gates) and remains constrained by `20` RPD Free Tier quota.

---

## 2. Final Candidate Selection & Deployment Recommendation

| Role / Context | Selected Configuration | Justification |
|---|---|---|
| **Core Library & CLI (`gradeAnswer`, `npm run grade`, `npm run eval`)** | **Frozen `V2.1`** (`DEFAULT_CANDIDATE_PROFILE_NAME = "v2.1"`) | Preserves assignment API contract and reflects measured evidence: none of `VNext`, `VNext.2`, or `VNext.3` cleared all predeclared acceptance gates under human-verified external validation (`humanVerified: false` on all synthetic sets). |
| **Autonomous Production Grading** | **STRICTLY REJECTED (OFF)** | Holdout outages (`8/30` on `V2.1`) and `4 -> 1` severe drops (`2/22`); live adversarial score inflations (+`2` unflagged under `VNext`; `+1` even under `VNext.2`/`VNext.3`); Flash-Lite & minimal-thinking Flash rationalized optional `C3: demonstrated` Band `3 -> 4` overgrades; and zero human adjudication on extended benchmarks. |
| **Assisted Prototype Default (Interactive Dashboard)** | **`VNext` (`google:gemini-3.5-flash-lite`) with `VNext.2` & `VNext.3` Selectable** | `VNext` holds the largest complete live evidence base (`95/95` + `40/40`), mandatory Professor Review, and lowest token overhead (`~132` out tokens/item); **`VNext.2`** improves adversarial review recall from `58.3%` to `100%` (`12/12` in S8.6B cont.) with `10/12` (`83.3%`) clean exact on `vnext3-validation`; **`VNext.3`** remains selectable experimentally for explicit `criterionSpecs` / `scoreBandRequirements` contracts until paired with stronger reasoning models / semantic span-to-criterion verification. |
| **Higher-Capacity Flash (`gemini-3.6-flash`)** | **Deferred Pending Paid Tier-1 RPD & Thinking Budget Tests** | C2 `38s` timeout solved S5 latency failures (`0/9` timeouts in S8.6C), but `20` Free Tier RPD and persistent minimal-thinking `3->4` inflation block promotion. |
