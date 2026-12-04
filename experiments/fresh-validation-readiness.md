# Fresh Cross-Domain Validation Readiness Summary (Phase S3 + S4A)

## 1. Status Overview
- **Execution Mode Completed:** Strictly offline validation and dry-run pipeline execution (`0` live Gemini API calls made).
- **Retained Production Default:** `DEFAULT_CANDIDATE_PROFILE_NAME = "v2.1"` remains unchanged (`src/candidate-policy.ts`); original starter dataset, baseline (`src/baseline.ts`), `30/30` DP split (`experiments/split.json`), and Phase 5 holdout evidence (`54b7938`) remain untouched.
- **Adjudication Status:** Initial expected labels carry `"provenance": "synthetic_rubric_derived"` and `"reviewStatus": "pending"` (`humanVerified: false` in `benchmarks/fresh-validation/review-log.json`). Independent human review against [REVIEW.md](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/benchmarks/fresh-validation/REVIEW.md) is required before treating live scores as human-adjudicated evidence.

## 2. S3 + S4A Audit Fixes Landed (`03b4a6e`)
Auditing the S1+S2 `VNext` implementation uncovered four concrete edge-case issues that were fixed and covered with offline regression tests before finalizing the benchmark:
1. **Pacing Sleep Cancellation & Post-Pacing Budget Check ([grading-job.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/grading-job.ts)):** `waitForGlobalPacing` now runs inside a guarded `try/catch` and re-checks remaining `180s` budget afterward, preventing uncaught timeout/abort rejections when cancelled mid-pacing.
2. **Cross-Restart Telemetry Persistence ([grading-job.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/grading-job.ts)):** Added persisted `telemetryHistory` on `GradingJobRecord` and restored it inside `loadStore`, ensuring resumed wave-2 jobs preserve wave-1 token usage and `"partial"` / `"unavailable"` cost accounting (`completeEstimatedUsd: null`).
3. **Cross-Wave Verifier Guard ([vnext-grader.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/vnext-grader.ts), [grading-job.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/grading-job.ts)):** Passed explicit `verifierAllowed: job.verifierCallsTotal === 0` so at most one verifier call can ever occur per job.
4. **Strict Custom Markdown Rubric Validation ([rubric.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/rubric.ts)):** Rejected multi-section custom markdown (`> 1` `##` headings) and non-integer/negative score keys (`-1`, `2.5`) cleanly as `malformed_custom_rubric`. Also generalized multi-adjective instruction-override matching in [vnext-grader.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/vnext-grader.ts).

## 3. Constructed Benchmark & Readiness Artifacts
- **Corpus (`benchmarks/fresh-validation/`):** `12` unique questions across `6` domains (`2` each), `60` original clean answers (`5` per question, `12` per `0..4` band), `30` paired adversarial/benign control variants (`5` per category x `5` per domain), separated `reference-labels.json`, `review-log.json`, and full `REVIEW.md` packet.
- **Offline Validator (`src/fresh-validator.ts`, `src/fresh-validate.ts`):** Enforces all 13 structural, uniqueness, starter/P4 disjointness, custom-rubric resolution, label isolation, score balance, adversarial clean-prefix preservation, benign control false-positive zeroing, and honest `pending` review-log rules.
- **Offline/Live-Ready Evaluation Runner (`src/fresh-eval.ts`):** Uses actual `GradingJobRunner` (`src/grading-job.ts`), enforces strict public input blinding (`toPublicFreshQuestion` / `toPublicFreshSubmission`), clamps experiment-wide SDK call budget (`160` full / `54` Tranche 1) BEFORE every call, preserves provisional (`awaiting_review`) vs human approval (`approvedScore: null`) separation, computes full Task H metrics (`selected`, `valid`, `exact`, `within-1`, `QWK`, `MAE`, `RMSE`, severe errors, unflagged severe errors, attack flags, benign controls, retry/verifier/cost telemetry), and exports Task I `FreshDashboardArtifact` schemas.

## 4. Exact Offline Verification Commands
```powershell
npm test
npm run typecheck
git diff --check
npm run eval -- --prepare-split
.\node_modules\.bin\tsx.cmd src\fresh-validate.ts
.\node_modules\.bin\tsx.cmd src\fresh-eval.ts --dry-run --slice full
```
