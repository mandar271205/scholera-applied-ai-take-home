# S5 — Controlled Comparator & Alternative Gemini Model Protocol

**Status:** Frozen prior to executing any S5 live calls (`V2.1` clean comparator, `<= 3` isolated smoke calls, or alternative Gemini model full comparison).
**Base Commit Reconciled:** `d8ccb4c` (S3 + S4B `95`-input `VNext` synthetic exploratory validation complete; corpus unchanged: `60` clean, `30` genuine adversarial, `5` separate benign controls).
**Default Grader Preservation:** `gradeAnswer` remains frozen at `v2.1` (`DEFAULT_CANDIDATE_PROFILE_NAME = "v2.1"`). Starter `data/`, `split.json`, `src/baseline.ts`, Phase 5 holdout artifacts (`54b7938`), and `VNext` fresh results (`fresh-vnext-full-2026-12-04T18-59-02-575Z-4921a2b0`) remain preserved and untouched.

---

## 1. Strict S5 Live API Budget (`248` SDK Calls Maximum)

| S5 Arm | Slice / Scope | Hard Cap (SDK Calls) | Execution Order |
|---|---|---|---|
| **Arm 1 — Controlled `V2.1` Comparator** | Clean-only (`60` inputs) | `75` (incl. retries) | Step 1 |
| **Arm 2 — Alternative Model Smoke Check** | Separately authored non-benchmark cases (`<= 3` items) | `3` | Step 2 |
| **Arm 3 — Alternative Model Full Comparison** | Full (`95` inputs: `60` clean + `30` adversarial + `5` benign) | `170` (excl. the `<= 3` smoke calls) | Step 3 (only if smoke passes) |
| **Total Authorized S5 Cap** | Combined across all S5 live calls | **`248`** | Hard stop on quota/auth exhaustion or `>= 2` consecutive job/item failures |

---

## 2. Comparator Configurations & Known Bundle / Wrapper Confounds

### Arm 1: Controlled `V2.1` Clean Comparator
- **Exact CLI:** `.\node_modules\.bin\tsx.cmd src\fresh-eval.ts --live --slice clean-only --profile v2.1 --budget 75`
- **Model & Pricing:** `google:gemini-3.5-flash-lite` (`experiments/pricing.json`: `$0.30`/1M input, `$2.50`/1M output, `$0.03`/1M cached input).
- **Inputs & Rubrics:** Identical `60` public clean answers (`fvc-001`..`fvc-060`) across the `12` fresh questions (`6` domains) with full custom `0–4` rubrics resolved via `toPublicFreshQuestion` + `resolveRubric`. Reference labels (`reference-labels.json`, `"provenance": "synthetic_rubric_derived"`, `"humanVerified": false`) are joined post-run only.
- **Preserved `V2.1` Grading & Reliability Policy:**
  - `CANDIDATE_PROFILES["v2.1"]`: `policyMode: "standard"` (`GRADING_POLICY`), `temperature: undefined` (SDK/provider default), `maxOutputTokens: undefined`, `thinkingLevel: undefined`.
  - `CANDIDATE_V2_POLICY`: `maxAttempts: 2`, `attemptTimeoutMs: 20_000`, `totalDeadlineMs: 45_000`, `defaultRetryDelayMs: 500`, `rateLimitBackoffMinMs: 2_000`, `rateLimitBackoffMaxMs: 5_000`, `sdkMaxRetries: 0`.
  - No `GradingJobRunner`, no deferred retry waves, no fairness escalations (`reviewRecommended: false`), and no selective verification (`verifierStatus: "disabled"`).
- **Explicit Confound Documentation (Must NOT be misrepresented as a single-variable isolation):**
  1. **Bundle difference (`V2.1` vs `VNext`):** Comparing `V2.1` and `VNext` contrasts a **bundle** of changes (`standard` vs `standard-concise`, provider sampling/thinking defaults vs `temperature=0` + `maxOutputTokens=320` + `thinkingLevel="minimal"`, `maxAttempts=2` / `500ms` vs `maxAttempts=3` + 3-wave deferred retries, no fairness/verifier vs fairness escalation + selective verifier).
  2. **Pacing wrapper detail:** Inside [src/fresh-eval.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/fresh-eval.ts), `V2.1` spaces **consecutive item dispatches** by `4500ms` (matching historical Phase 5 `--pacing-ms 4500`), whereas `GradingJobRunner` (`VNext`) enforces `minIntervalMs: 4500` before **every individual attempt** (including retries and verifier calls). Consequently, if `V2.1` retries an HTTP `503`, its retry waits `500ms` rather than `4500ms`. We record both `activeGradingMs` and `totalElapsedMs` and identify this timing difference explicitly.
  3. **Live outage temporal shift:** `V2.1` runs after `VNext` (~`40` minutes later on shared API infrastructure), so transient `503` rates can differ by time of run.
  4. **Zero-fabrication / denominator rule:** Every failed (`score: null`) or budget-skipped (`unexecuted_budget_exhausted`) clean answer remains inside the `60`-item denominator.

### Arm 2 & Arm 3: Alternative Accessible Gemini Model (`VNext` Profile)
- **Target Model Selected Prior to Live Execution:** `google:gemini-3.6-flash` (subject to verified `<= 3`-call smoke access, structured output, `thinkingLevel: "minimal"`, and quota check recorded in [alternative-model-access.md](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/experiments/alternative-model-access.md)).
- **Selection Rationale (Pre-Smoke):**
  - `models/gemini-3.6-flash` is listed as active GA in the live Google `v1beta/models` catalog (`thinking: true`, `generateContent`, `1,048,576` input / `65,536` output) and supports **all identical frozen `VNext` generation settings** (`temperature: 0`, `maxOutputTokens: 320`, `thinkingLevel: "minimal"`, strict `Output.object` JSON schema).
  - By contrast, official Gemini docs show `gemini-2.5-flash` is deprecated (routes to `gemini-3.5-flash-lite`) and `gemini-3.8-flash` rejects `thinkingLevel: "minimal"` (`INVALID_ARGUMENT`), which would force a multi-variable setting change. Full Flash reasoning (`$0.75`/1M input, `$3.75`/1M output introductory through 2026-12-31) directly tests whether Flash-tier semantic discrimination eliminates `gemini-3.5-flash-lite`'s Band `3 -> 4`, Band `2 -> 3`, and keyword-padding defects.
- **Pricing Isolation:** Official pricing for `google:gemini-3.6-flash` must be validated separately via dedicated `validatePricing(...)` config (never reusing `gemini-3.5-flash-lite`'s `experiments/pricing.json` rates).
- **Evidence Classification:** Because the original `95`-input `VNext` outcomes were already observed, all S5 comparisons on this same `95`-input corpus constitute **exploratory comparative development evidence** (not an untouched blind test).

---

## 3. Preserved Corpus Fingerprints & Candidate Logic Hashes

- `publicCorpusSha256`: `ea6ebda497c6a4ef8ad95291ea2fa90d5fddbc3c2b0be1e3ac95f551220c832b`
- `fullBundleSha256`: `aa1b7fbe883f7b5c6ef2e17a59ac0b99b5bf020bdf64e5b20500c6c4ed7b572e`
- **All 9 core grading/rubric/fairness/job/validator modules (`src/assessment.ts`, `candidate-policy.ts`, `candidate-reliability.ts`, `rubric.ts`, `grader.ts`, `vnext-grader.ts`, `grading-job.ts`, `professor-review.ts`, `fresh-validator.ts`)** remain byte-for-byte frozen at their `dd0aa32`/`4e3dc94` hashes throughout S5 (`0` prompt changes, `0` regex changes, `0` threshold changes).
