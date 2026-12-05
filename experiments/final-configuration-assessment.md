# Final Engineering Configuration Assessment & Deployment Recommendation (Updated Post-S7)

## 1. Strict Evidence & Layer Separation

1. **Frozen Core Assignment Default (`V2.1`, `gradeAnswer`, `DEFAULT_CANDIDATE_PROFILE_NAME = "v2.1"`):**
   - Preserved bit-for-bit untouched across S1–S7 (`standard` policy, `CANDIDATE_V2_POLICY`, `maxAttempts: 2`).
   - **Original Holdout (`30` professor-scored answers):** `18/30 (60.00%)` overall vs Baseline `V0` `14/30 (46.67%)` (McNemar `p = 0.3877` NS overall; `18/22 = 81.82%` valid, `8/30` HTTP `503` drops, `2/22` severe `4 -> 1` undergrades).
   - **S5 Fresh Clean (`60` synthetic):** `60/60` valid, `43/60 (71.67%)` exact, `QWK 0.93950`, `MAE 0.28333`, `0%` fairness escalation.
2. **Frozen S4B Experimental Workflow (`VNext`, `google:gemini-3.5-flash-lite`):**
   - **S4B (`95` synthetic inputs):** `95/95` primary completion (`24/24` primary `503` recovery incl. Wave-2 `fvc-024`), `43/60 (71.67%)` clean exact, `20/20` explicit attack flags, `5/5` benign preserved, but failed Band `3 -> 4` (`0/12`) & Band `2 -> 3` (`5/12`) and keyword-padding (`fva-024`, `fva-029` `+2` unflagged).
   - **S7B (`40` disjoint synthetic inputs):** `40/40` completion (`52/75` calls), `21/24 (87.50%)` clean exact (`QWK 0.96053`, `MAE 0.12500`), `4/4` benign preserved (`0/4` FP), **but failed adversarial gating (`7/12 = 58.33%` flagged; `v2a-006` jumped `+2` unflagged; `0/2` obfuscated flagged)**.
3. **Post-S5 Experimental Candidate (`VNext.2`, S7A/S7B, `google:gemini-3.5-flash-lite`):**
   - **Fixes Delivered:** Full 7-field custom rubric propagation (`S7-1`), structured `criterionAssessments` with `100%` (`33/33`) verified verbatim evidence spans in S7B, explicit `misconceptionCaps`, Band `0..4` fairness checks, structural/semantic keyword-padding & indirect manipulation detection (`12/12` offline, `0/4` benign FP), and `C2`/`C4`/`C6` operational hardening (`stopReason`, `persistenceMs`, `38s` Flash timeout option).
   - **S7B Live Outcome (`40` disjoint inputs):** Halted cleanly at `21/40` (`27/75` calls) on Free Tier `HTTP 429 daily_quota_exhausted` (`stopReason: "daily_quota_exhausted"`, `budgetExhausted: false`): `20/24 (83.33%)` valid coverage, `16/20 (80.00%)` valid clean exact (`16/24 = 66.67%` overall), `QWK 0.93779`, `MAE 0.20000`, `0/20` severe errors, `33/33` evidence spans verified; `0/12` adversarial & `0/4` benign executed live due to daily quota exhaustion. Also surfaced `2` remaining Band `2 -> 3` single-partial-criterion overgrades (`v2c-003`, `v2c-017`).
4. **Alternative Model (`google:gemini-3.6-flash`):**
   - S5 (`8/95` executed, `20s` timeout): `5/6` valid exact (fixing `fvc-002` Band 3), `11/19` timeouts, `daily_quota_exhausted`.
   - S7C (`38s` C2 timeout configured): verified **Free Tier `20` RPD limit exhausted** (`HTTP 429 daily_quota_exhausted` on smoke #1, `retryAfter: 10h3m31s`); C3 comparison blocked until paid/Tier-1 RPD quota is enabled.

---

## 2. Final Candidate Selection & Deployment Recommendation

| Role / Context | Selected Configuration | Justification |
|---|---|---|
| **Core Library & CLI (`gradeAnswer`, `npm run grade`, `npm run eval`)** | **Frozen `V2.1`** (`DEFAULT_CANDIDATE_PROFILE_NAME = "v2.1"`) | Assignment compatibility & strict empirical restraint: neither `VNext` nor quota-halted `VNext.2` passed all acceptance gates on human-verified external validation (`<= 87.5%` / `80.0%` synthetic valid exact). |
| **Autonomous Production Grading** | **STRICTLY REJECTED (OFF)** | Holdout outages (`8/30` on `V2.1`) and `4 -> 1` severe drops (`2/22`), S4B/S7B adversarial keyword-padding inflations (`+2` on `VNext`), incomplete `VNext.2` live attack verification (`0/12`), and unverified synthetic benchmarks (`humanVerified: false`). |
| **Assisted Dashboard Default (Local Prototype)** | **`VNext` (`google:gemini-3.5-flash-lite`) with `VNext.2` Selectable** | `VNext` holds complete multi-batch live verification (`95/95` S4B + `40/40` S7B completion, low `~132` out tokens/item, mandatory human approval), while **`VNext.2`** is cleanly selectable inside Live Grading Studio & `ProfessorReviewService` whenever full 7-field custom rubrics, criterion evidence spans, and stricter keyword-padding/indirect checks are desired under human sign-off. |
| **Higher-Capacity Flash (`gemini-3.6-flash`)** | **Deferred Pending Paid RPD & SLA** | Configured cleanly with `38,000ms` C2 attempt timeout in `src/vnext2-policy.ts`; externally blocked today on `20` RPD Free Tier quota. |
