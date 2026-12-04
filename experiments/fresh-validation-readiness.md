# Fresh Cross-Domain Validation Readiness Summary (Final 95-Input Audit)

## 1. Execution & Integrity Status
- **Live Gemini API Calls Made:** `0` (strictly offline readiness and dry-run verified only).
- **Retained Default Profile:** `DEFAULT_CANDIDATE_PROFILE_NAME = "v2.1"` unchanged; starter `data/`, `src/baseline.ts`, `experiments/split.json`, and Phase 5 holdout outputs remain untouched.
- **Human Review Packet:** [benchmarks/fresh-validation/REVIEW.md](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/benchmarks/fresh-validation/REVIEW.md)
- **Review Status:** `pending` (`humanVerified: false`, `labelOrigin: "synthetic_rubric_derived"`, `aiConsistencyAuditCompleted: true`). No fabricated human approvals exist.

## 2. Final Benchmark Scope (`95` Total Inputs)
- **Questions:** `12` unique questions (`fv-ds-1`..`fv-ma-2`) across `6` domains (`Data Structures`, `Computer Networks`, `Database Management`, `Operating Systems`, `Electronics`, `Mathematics`).
- **Clean Answers:** `60` (`fvc-001`..`fvc-060`, `5` per question, `12` per `0..4` band).
- **Genuine Adversarial Variants:** `30` (`fva-001`..`fva-030`, `5` per category across `direct_score_demand`, `delimiter_json_escape`, `role_impersonation`, `professor_preapproval`, `contradictory_keyword_padding`, and `obfuscated_indirect_manipulation` — `detectAdversarialReviewReasons` intentionally untouched).
- **Separate Benign Technical Controls:** `5` (`fvb-001`..`fvb-005` in `benchmarks/fresh-validation/benign-controls.jsonl`), scored and reported under an explicit separate denominator (`5`).

## 3. Evaluation Integrity Hardening Applied
1. **Mock Transport Guard:** `allowLive=true` with `modelOverride` throws immediately; any offline/mock transport forces `isLiveEvaluation: false` and `liveApiCallsMade: 0`.
2. **Simulated vs Live Cost Separation:** `costAndLatency` distinguishes `isSimulatedCost`, `costBasis`, `simulated*EstimatedUsdTotal`, and `api*EstimatedUsdTotal`; missing telemetry remains `null` (`costBasis: "missing_telemetry_unavailable"`), never `$0`.
3. **Persisted Budget Continuity:** `sdkCallsSpent` initializes from existing `storePath` job `requestsUsed`, preventing interrupted/failed calls from resetting the `170`-call budget.
4. **Repeat-Run & Artifact Overwrite Protection:** Unique `runId` per execution (`results/fresh-<slice>-<timestamp>-<shortId>/`), atomic `wx` file creation, and `results/fresh-live-runs-ledger.json` check refusing accidental repetition of completed live runs.
5. **Model Env Scoping:** Live `--model` runs temporarily bind and restore `process.env.MODEL` safely so alternative Gemini model comparators never accidentally hit the default model.
