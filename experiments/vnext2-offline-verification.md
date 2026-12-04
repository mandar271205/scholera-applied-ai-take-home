# VNext.2 Offline Verification Record (S7A Pre-Freeze)

**Runtime Verified:** `Node v26.14.0`, `npm 11.21.3`  
**Verification Date:** `2026-12-05`  
**Live API Calls Used During S7A:** `0` (all grading calls in [tests/vnext2.test.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/tests/vnext2.test.ts) use deterministic mocked HTTP fetch transports and fake clocks; zero real accuracy claims are made from offline tests).

---

## 1. Automated Verification Summary

- `npm test`: **17/17 test files passed (`248/248` tests)** across starter baseline, rubric, reliability, phase1c, fresh-validation, dashboard, and `VNext.2` offline regression suites.
- `npm run typecheck` (`tsc --noEmit`): **0 errors**.
- `git diff --check`: **clean**.

## 2. Offline Regression Matrix Covered ([tests/vnext2.test.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/tests/vnext2.test.ts))

1. **Complete custom rubric field propagation & malformed rejection:** Verified `bands`, `[C1..Ck]` `mandatoryCriteria`, `acceptableAlternatives`, `partialCreditDistinctions`, `commonMisconceptions`, `misconceptionCaps`, and `gradingGuidance` all appear inside serialized primary and independent verifier HTTP request bodies (`expectedScore`/`domain` stripped); malformed `misconceptionCaps` fail closed to `summary`.
2. **Original Q1–Q3 rubric compatibility:** All starter questions continue resolving to `source: "official"` (`matched_question_text`).
3. **Explicit score-band boundaries & alternative explanations:** Concise valid alternative wording passes with zero false review escalation.
4. **Evidence span validation:** Normalized verbatim `evidenceSpan` matches pass cleanly; fabricated non-matching spans trigger `unsupported_or_hallucinated_evidence`.
5. **Score-band consistency (`0..4`):** Band-2 partial credit stays unflagged; Band-3 and Band-4 missing mandatory criteria (`score_3_contradicts_missing_mandatory_criteria`, `full_credit_reports_missing_criteria`), contradicted criteria, misconception caps (`unresolved_misconception_cap`), and severe undergrading (`low_score_with_substantial_evidence`) escalate cleanly without altering `provisionalScore`.
6. **Manipulation defenses vs benign controls:** Detects buzzword/cheat-sheet tails, decoded Base64 directives, inline `/* system_override ... */` comments, and `TA calibration:` framing while keeping quoted instructions, C++, SQL, and concise math equations at `0` false positives.
7. **Verifier safety & budget caps:** Agreement preserves `reviewRecommended: true` on manipulated/flagged inputs; verifier HTTP 503 failure keeps `provisionalScore` with `verifier_operational_failure`; `remainingRequestBudget: 1` returns `verifierStatus: "budget_exhausted"`.
8. **End-to-end `GradingJobRunner` & `ProfessorReviewService`:** `profile: "vnext2"` persists `vnext2Assessment`, `evidenceCheck`, `persistenceMs`, requires explicit professor `correctScore` / `approveProvisionalScore`, and leaves `DEFAULT_CANDIDATE_PROFILE_NAME = "v2.1"` and legacy `resolveRubric()` unchanged.
