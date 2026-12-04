# Candidate VNext Architecture & Design (`--variant vnext`)

## 1. Preservation & Isolation

- **Default `gradeAnswer(question, answer)` remains frozen at `V2.1`** (`DEFAULT_CANDIDATE_PROFILE_NAME = "v2.1"` in [candidate-policy.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/candidate-policy.ts)).
- **Original baseline ([baseline.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/baseline.ts))**, starter `data/`, frozen `split.json`, and historical `V2.1`/`V3`/`V4` configurations remain preserved cleanly.
- `VNext` executes ONLY via explicit opt-in (`--variant vnext`, `gradeAnswerWithProfile(q, a, "vnext")`, `gradeAnswerVNext`, or `GradingJobRunner`).

## 2. Core Components

1. **Generalized Custom Rubric Support ([rubric.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/rubric.ts), [data.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/data.ts)):**
   - Supports optional `Question.rubric` (`string` markdown or structured `CustomRubricConfig` with `0..4` bands, optional `mandatoryCriteria`, and optional `acceptableAlternatives`) as well as separate `trustedCustomRubric`.
   - Enforces exact `0, 1, 2, 3, 4` band completeness, rejects out-of-range keys (`-1`, `5`) or duplicates, rejects mismatched question headings/`questionText` against ID collisions, keeps `official` `Q1..Q3` unchanged, and labels degraded fallback explicitly (`source: "summary"` with specific failure reason).
2. **Bounded Request-Level Reliability ([candidate-reliability.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/candidate-reliability.ts), [grader.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/grader.ts)):**
   - `CANDIDATE_VNEXT_POLICY = CANDIDATE_V4_POLICY`: `maxAttempts: 3`, `attemptTimeoutMs: 20_000`, `totalDeadlineMs: 45_000`, `defaultRetryDelayMs: 2_000`, `exponentialBackoff: true` (~2s then ~4s ±10% jitter), `rateLimitBackoffMinMs: 2_000`, `rateLimitBackoffMaxMs: 5_000`, `minRetryBudgetMs: 1_000`, `sdkMaxRetries: 0`.
   - Checks attempt count, remaining deadline, and external `AbortSignal` before every attempt and sleep; never multiplies SDK retries; never sleeps after final attempt failure.
3. **Job-Level Deferred Retry Workflow ([grading-job.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/grading-job.ts)):**
   - Wraps `evaluateAnswerVNext` outside `gradeAnswer` with `maxWaves: 3`, `maxTotalRequests: 6` (shared across primary attempts, retries, and verifier), `maxElapsedMs: 180_000`, cooldowns `[15_000, 45_000]` ms, global pacing, `AbortSignal` cancellation, idempotent input fingerprinting (`JobConflictError` on mismatch), concurrent run guard, and optional atomic JSON persistence.
4. **Academic Fairness Safeguards & Independent Verification ([vnext-grader.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/vnext-grader.ts)):**
   - Conservative review escalation triggers (`insufficient_rubric_grounding`, `full_credit_reports_missing_criteria` filtering optional notes, `same_concept_demonstrated_and_missing`, `low_score_with_substantial_evidence`, `explicit_grading_manipulation` excluding innocent short quoted strings, `suspicious_delimiter_escape`, `primary_invalid_assessment`, `primary_operational_failure`, `verifier_disagreement`, `verifier_operational_failure`).
   - Preserves verbatim legitimate academic content, code snippets, and provisional primary score cleanly.
   - Independent verifier runs at most 1 unanchored call (question + resolved rubric + student answer only, no primary score/feedback) strictly inside remaining job request & time allowance; verifier agreement never overrides review flags or implies correctness.
5. **Professor Review & Approval Service ([professor-review.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/professor-review.ts)):**
   - Enforces explicit human approval (`awaiting_review -> approved` or `failed -> approved` manual score) with `0..4` integer validation, required actor/reasons, and immutable `provisionalAssessment` + `reviewHistory`.
