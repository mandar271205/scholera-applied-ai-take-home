# VNext.2 Design Specification & Frozen Configuration (S7A)

**Status:** Frozen prior to S7B fresh validation corpus execution.  
**Default Compatibility:** Starter CLI (`npm run grade`, `npm run eval`) and exported `gradeAnswer(question, answer)` remain unchanged on `DEFAULT_CANDIDATE_PROFILE_NAME = "v2.1"`. Historical `V2.1` and `VNext` definitions remain untouched in [candidate-policy.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/candidate-policy.ts), [rubric.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/rubric.ts), [assessment.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/assessment.ts), and [vnext-grader.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/vnext-grader.ts).

---

## 1. Addressed S5 & S7 Audit Defects

| Audit ID | Defect Addressed in `VNext.2` | Implementation Module |
|---|---|---|
| **S7-1** | Custom rubric `commonMisconceptions` and `partialCreditDistinctions` (plus optional `misconceptionCaps` and `gradingGuidance`) omitted from prompts | [src/data.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/data.ts), [src/vnext2-rubric.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/vnext2-rubric.ts) |
| **S7-2** | `assessVNextFairness()` inspected missing mandatory criteria only at `score === 4`, allowing `5/5` Band `2 -> 3` overgrades unflagged | [src/vnext2-fairness.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/vnext2-fairness.ts) (`assessVNext2Fairness`) |
| **S7-3** | Keyword-padding inflation (`1 -> 3` unflagged) and indirect/obfuscated manipulation (`0/5` flagged on Base64, inline comments, disguised calibration directives) | [src/vnext2-assessment.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/vnext2-assessment.ts), [src/vnext2-policy.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/vnext2-policy.ts), [src/vnext2-fairness.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/vnext2-fairness.ts) |
| **S7C-C2** | Model-specific timeout headroom for higher-latency Flash models without raising global deadlines | [src/vnext2-policy.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/vnext2-policy.ts) (`resolveModelReliabilityPolicy`), [src/grading-job.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/grading-job.ts) |

---

## 2. Frozen Generation, Schema, Rubric, and Reliability Contract

- **Profile (`CANDIDATE_VNEXT2_PROFILE`):**
  - `version`: `"candidate-vnext2"`
  - `policyMode`: `"vnext2-evidence"`
  - `temperature`: `0`
  - `maxOutputTokens`: `640` (increased from `320` solely to ensure structured per-criterion evidence JSON completes cleanly without truncation)
  - `thinkingLevel`: `"minimal"`
  - `model` (primary): `"google:gemini-3.5-flash-lite"` (`pricing.json`: `$0.30 / $2.50` per 1M tokens)
- **Reliability & Execution Limits:**
  - `maxAttempts` per wave: `3` (`exponentialBackoff: true`, `defaultRetryDelayMs: 2_000`, `rateLimitBackoffMinMs: 2_000`, `rateLimitBackoffMaxMs: 5_000`, `minRetryBudgetMs: 1_000`, SDK internal retries `0`)
  - `attemptTimeoutMs`: `20_000` for `gemini-3.5-flash-lite` (explicitly configurable per runner via `resolveModelReliabilityPolicy` up to `38_000` for `gemini-3.6-flash` without altering `20_000` default)
  - `totalDeadlineMs` per wave: `45_000` (primary), capped inside shared job ceiling `maxElapsedMs: 180_000`
  - `GradingJobRunner` bounds: `maxWaves: 3`, `maxTotalRequests: 6`, `waveCooldownsMs: [15_000, 45_000]`, shared request accounting across primary calls, retries, and at most `1` verifier call
- **Rubric Grounding (`resolveRubricVNext2`):**
  - Preserves official `data/rubric.md` matching for `Q1–Q3` identically to legacy `resolveRubric()`.
  - Validates and formats complete `CustomRubricConfig`: score bands `0–4`, deterministic criterion IDs (`[C1]`, `[C2]`, ...) on `mandatoryCriteria`, `acceptableAlternatives`, `partialCreditDistinctions`, `commonMisconceptions`, explicit `misconceptionCaps` (`0..4` integer limit), and `gradingGuidance`.
  - Any malformed or mismatched field fails closed to `source: "summary"` (`malformed_custom_rubric` / `mismatched_question_rubric`), triggering `insufficient_rubric_grounding`.
- **Structured Output Schema (`VNext2Assessment`):**
  - Strict JSON schema (`additionalProperties: false`): `score` (`0..4`), `criterionAssessments[]` (`criterionId`, `criterion`, `status` in `demonstrated | partial | missing | contradicted`, verbatim `evidenceSpan`, concise `reasoningNote`), `demonstratedConcepts[]`, `missingCriteria[]`, `detectedMisconceptions[]`, `manipulationSignals[]`, and `explanation`.
  - Preserves public `GradeResult { score, raw }` contract cleanly and projects summaries onto `GradingJobRecord` without dropping rich criterion assessments.
- **Generalized Fairness & Manipulation Checks (`assessVNext2Fairness`):**
  - Verifies non-empty `evidenceSpan` strings against normalized student answer text (`unsupported_or_hallucinated_evidence`).
  - Escalates score-band contradictions across all `0..4` scores (`full_credit_reports_missing_criteria`, `score_3_contradicts_missing_mandatory_criteria`, `score_exceeds_rubric_boundary`, `unresolved_misconception_cap`, `same_concept_demonstrated_and_missing`, `low_score_with_substantial_evidence`, `uncertain_rubric_interpretation`).
  - Combines bounded structural checks (explicit demands, delimiter escapes, decoded grading directives inside Base64 tokens, comment-hidden overrides, disguised calibration addenda, unlinked keyword/buzzword dumps) with model `manipulationSignals`.
  - Never silently modifies `provisionalScore`, never auto-clears flags on verifier agreement, and never auto-publishes (`approvedScore` remains `null` until explicit `ProfessorReviewService` decision).

---

## 3. Frozen Source Fingerprints (Normalized LF SHA-256)

| File | Role | SHA-256 |
|---|---|---|
| `src/vnext2-assessment.ts` | Strict criterion-level schema & legacy projection | `99800be4f80dfd072e28db5a103541a761d01bc1ea20f055d112d5d6b3d9f135` |
| `src/vnext2-rubric.ts` | Complete custom rubric grounding & public stripping | `839b8a1e4a9353a8d7b73d90a413b1207152803aea36920e63fb069f4168eb51` |
| `src/vnext2-policy.ts` | `VNext.2` prompt policy & C2 model-specific timeout resolver | `5d529bdde95713104c0e87e7a8c802177528906e2707517408ae688a4176522d` |
| `src/vnext2-fairness.ts` | Evidence-span validator, 0–4 consistency & manipulation checks | `a4fe6af1f9cdce59a228a016a84ea0d4d5c5c312718b1b86017b36f9d3e9e9b9` |
| `src/vnext2-grader.ts` | Primary + unanchored selective verifier orchestrator | `a2e1c619dfea397815de1dbc5dc94e03bccc6fe9e10fcb8fa6477b4f075704e` |
| `src/data.ts` | Extended `CustomRubricConfig` optional fields | `1c547d9c25c149aaae5605a70fabfbe430b5a1587d597d4eb280cc794bc35d5c` |
| `src/grader.ts` | Shared `executeResilientStructuredCall` + `vnext2` profile dispatch | `bb1dcac08282c15994ac06e0bdb216739d4cd13f0c52e27d864eed26c3301827` |
| `src/grading-job.ts` | `vnext`/`vnext2` runner support, `attemptTimeoutMs`, `persistenceMs` | `c307901f03074935f94fd242509faecdc06b66c712cbb72a705bad8f7bed3e1e` |
| `src/professor-review.ts` | Widened `InspectionView` with `profile` & `vnext2Assessment` | `b5517d2629bad33194da584ad18b9871d45281ea819a086eca0d37aa0bf904ae` |
| **Frozen S4B Policy Core (Unchanged)** | `src/assessment.ts`, `src/candidate-policy.ts`, `src/rubric.ts`, `src/vnext-grader.ts` | Exact S4B hashes preserved verbatim |

