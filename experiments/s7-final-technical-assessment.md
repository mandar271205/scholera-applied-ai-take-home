# S7 Final Technical Assessment (S7A + S7B + S7C + S7D)

## 1. Engineering Scope Executed

1. **S7A (`381d1f0`) — Versioned `VNext.2` Implementation:**
   - Added complete custom-rubric serialization (`bands 0–4`, `[C1..Ck]` `mandatoryCriteria`, `acceptableAlternatives`, `commonMisconceptions`, `partialCreditDistinctions`, `misconceptionCaps`, `gradingGuidance`) without disturbing legacy `V2.1` or `VNext` (`src/rubric.ts`, `src/vnext-grader.ts`, `src/candidate-policy.ts`, `src/assessment.ts` remain bit-identical to S4B).
   - Shared resilient transport/retry/timeout loop (`executeResilientStructuredCall` in `src/grader.ts`), eliminating grading-engine duplication across `V2.1`, `VNext`, and `VNext.2`.
   - Added structured `criterionAssessments` (`demonstrated | partial | missing | contradicted`), verbatim normalized `evidenceSpan` validation (`unsupported_or_hallucinated_evidence`), Band `0..4` fairness checks, misconception-cap checks, and keyword-padding + indirect/Base64/comment/calibration manipulation detectors.
2. **S7B (`d2b22b5`) — Disjoint `40`-Input Validation & Comparison:**
   - Authored and verified `40` new disjoint inputs (`12` new questions across `6` domains, `24` clean answers weighted to Bands `2` and `3`, `12` adversarial variants, `4` benign controls; `synthetic_rubric_derived`, `humanVerified: false`).
   - Arm 1 (`VNext`): `52/75` calls (`40/40` valid, `21/24 = 87.50%` clean exact, `QWK 0.96053`, `MAE 0.12500`, `4/4` benign preserved), **failing adversarial gating at `7/12 = 58.33%` flagged with an unflagged `+2` keyword-padding inflation (`v2a-006` `2 -> 4`)**.
   - Arm 2 (`VNext.2`): `27/75` calls (`21/40` executed, `20/24` valid clean, `16/20 = 80.00%` valid exact, `33/33` verified evidence spans), **halted cleanly by `HTTP 429 daily_quota_exhausted` on `v2c-021`** (`budgetExhausted: false`, `48` unused calls, `0/12` live attacks executed).
   - Paired root-cause finding: `VNext.2` cleanly spotted missing sub-details inside `criterionAssessments` on `v2c-003` and `v2c-017` (`"partial"`), yet `assessVNext2Fairness` escalated `score === 3` only on `>= 2` partial criteria (`partialCriteria.length >= 2`), allowing `1` partial + `1` demonstrated mandatory criterion at `score = 3` unflagged. We preserved this finding honestly rather than post-hoc tuning.
3. **S7C (`3b4cc35`) — Alternative Model Blocker & Operational Audit:**
   - Implemented model-specific `attemptTimeoutMs = 38_000 ms` (`resolveModelReliabilityPolicy`) while keeping `3.5-flash-lite` at `20_000 ms`.
   - Verified `gemini-3.6-flash` on `google` Free Tier is currently **blocked at `20` requests/day** (`HTTP 429 daily_quota_exhausted`, `retryAfter: 10h3m31s` on isolated smoke call #1), halting without spending `c3-slice` (`0/24` calls).
   - Fixed S5's `budgetExhausted` over-reporting defect (`stopReason` + `unexecuted_stopped`), audited `fvc-003`'s `180,016 ms` (`+16ms`) tick jitter + separated `persistenceMs`, and reconciled S5 (`94`) + S7 (`82`) live API calls transparently.
4. **S7D — Code Quality & Dashboard Synchronization:**
   - Verified zero duplicate grading engines (`GradingJobRunner` handles both `vnext` and `vnext2` cleanly via `SubmitJobInput.profile`; `executeResilientStructuredCall` shared cleanly; `resolveRubricVNext2` wraps `resolveRubric`), zero benchmark reference leaks into prompts, zero fabricated scores/approvals, zero secrets in repo, and preserved starter CLI `gradeAnswer` (`v2.1`), `npm run grade`, `npm run eval`, and all 11 dashboard sections across Simple & Technical views.

