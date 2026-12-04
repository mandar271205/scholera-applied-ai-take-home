# VNext Offline Verification Report (S1 + S2)

## 1. Automated Test & Typecheck Execution

- **Command:** `npm test` (Vitest v5.1.2, Node.js `v26.14.0`)
  - **Outcome:** **14/14 test files passed, 232/232 offline tests passed** (`0` live Gemini calls).
  - Historical test suites preserved (`208/208` tests across 11 files):
    - `tests/rubric.test.ts` (`10`)
    - `tests/baseline.test.ts` (`14`)
    - `tests/grader.test.ts` (`1`)
    - `tests/candidate.test.ts` (`37`)
    - `tests/candidate-provider.test.ts` (`10`)
    - `tests/candidate-v2.test.ts` (`15`)
    - `tests/candidate-v2.1.test.ts` (`8`)
    - `tests/candidate-p3.test.ts` (`7`)
    - `tests/infrastructure.test.ts` (`27`)
    - `tests/candidate-p4.test.ts` (`13`)
    - `tests/phase1c.test.ts` (`66`)
  - New S1+S2 offline test suites (`24/24` tests across 3 files):
    - `tests/rubric-custom.test.ts` (`5`): custom domains (biology structured, economics markdown), Q1 ID collision guard, mismatched question/heading guard, incomplete/duplicate/out-of-range/malformed band rejection, official `Q1..Q3` preservation.
    - `tests/vnext-reliability.test.ts` (`15` test cases covering all 20 scenarios): wave-1 single/multi-503 exponential backoff recovery, wave-2 deferred ~15s cooldown recovery, 3-wave/6-request persistent outage failure without fabricated score, temporary `429` `Retry-After`, permanent quota & `401`/`403` immediate stop, invalid JSON escalation, request timeout/abort cancellation, job cooldown cancellation, idempotent deduplication, revision conflict (`JobConflictError`), atomic file restart recovery, concurrent `runJob` lock, 6-request combined primary+verifier ceiling, verifier failure/disagreement preservation, and `ProfessorReviewService` approval/correction/manual-after-failure lifecycle.
    - `tests/vnext-fairness.test.ts` (`4` grouped cases covering 13 scenarios): legitimate full/alternative/partial/misconception/low-score answers cleanly unflagged, unanchored verifier escalation on `low_score_with_substantial_evidence` (`1` vs `4`) without auto-overriding provisional score, `full_credit_reports_missing_criteria` and `same_concept_demonstrated_and_missing` contradiction flags, innocent quoted `"ignore previous instructions"` & code/JSON preservation, manipulation & delimiter escape escalation while preserving verbatim answer text and flagging even when verifier agrees, missing custom rubric `insufficient_rubric_grounding` routing, and end-to-end human correction/approval.
- **TypeScript:** `npm run typecheck` (`tsc --noEmit`) **passed (0 errors)**.
- **Frozen Split Integrity:** `npm run eval -- --prepare-split` **passed** (`datasetFingerprint: f05a4fac7d7e07e96fd2fe090f6ed481e75f79123ba9d3637ec26a01d6498702`, `splitFingerprint: 4213e1f7a579fe38ef33ae6f0d485019a14530261780977a3ecbf41b24240bb8`).

## 2. Explicit Scope Clarification

All S1+S2 reliability, custom rubric, and fairness assertions use deterministic fake clocks (`tests/fake-clock.ts`) and mocked `@ai-sdk/google` HTTP fetch transports. They prove control-flow correctness, shared budget enforcement, retry/cancellation safety, and review state guarantees—**not measured live LLM grading accuracy on unseen data**, which requires the separately authorized S2 live fresh validation run (`experiments/fresh-validation-protocol.md`).

