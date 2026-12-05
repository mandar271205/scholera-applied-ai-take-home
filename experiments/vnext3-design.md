# VNext.3 Experimental Design (`S8.6A`)

**Status:** Separately versioned experimental candidate (`--profile vnext3`, `CANDIDATE_VNEXT3_PROFILE`). Default CLI/library `gradeAnswer` remains frozen on `V2.1`, `VNext` remains Studio default, and frozen `VNext.2` modules remain untouched.

## Root Cause Addressed
- S7B (`v2c-003`, `v2c-017`) proved `VNext.2`'s count-based check (`partialCriteria.length >= 2`) missed a **single materially incomplete mandatory criterion** at `score === 3`, while naive lowering to `>= 1` risks false-flagging legitimate Score `3` answers that omit optional or Band-`4`-only refinements.
- `experiments/Scholera_AI_assisted_reference_audit.md` further highlighted formula-list keyword padding, URL/indirect manipulation phrasing, and ambiguous Band `3 vs 4` boundaries across synthetic validation packets.

## Key Mechanisms Added (`src/vnext3-rubric.ts`, `src/vnext3-grader.ts`)
1. **Criterion Roles & Score-Band Eligibility:** Optional `criterionSpecs` (`mandatory | optional | alternative`, `alternativeGroup`, `requiredFromScore`) and `scoreBandRequirements` (`"1".."4"`) validated fail-closed in `resolveRubricVNext3()`.
2. **Exact Per-Band Consistency:** `assessVNext3Fairness()` checks every declared requirement for the awarded `score`:
   - Mandatory criteria required for that band must be `"demonstrated"` cleanly (catching `1` incomplete criterion cleanly).
   - Alternative groups pass when at least one valid alternative is `"demonstrated"`.
   - Optional criteria or higher-band extras (`requiredFromScore > score`) never cause false deductions at lower bands.
   - Ambiguous/malformed rubrics or unknown criterion IDs escalate `uncertain_rubric_interpretation` / `insufficient_rubric_grounding` for human sign-off.
3. **General-Purpose Manipulation Hardening:** Extends `VNext.2` detectors with standalone unsupported formula/keyword-list detection (preserving real derivations with causal connectives) and URL-encoded / academic-record indirect override checks while preserving benign code/SQL/JSON/math controls.
4. **Zero Duplication:** Reuses `executeResilientStructuredCall` (`src/grader.ts`), `vnext2AssessmentOutput` (`src/vnext2-assessment.ts`), `validateEvidenceSpans` (`src/vnext2-fairness.ts`), `GradingJobRunner` (`src/grading-job.ts`), and `resolveModelReliabilityPolicy` (`src/vnext2-policy.ts`).

## Frozen S8.6A Configuration & Normalized SHA-256 Fingerprints
- `CANDIDATE_VNEXT3_PROFILE`: `name: "vnext3"`, `version: "candidate-vnext3"`, `policyMode: "vnext3-band-eligibility"`, `temperature: 0`, `maxOutputTokens: 640`, `thinkingLevel: "minimal"`.
- `src/data.ts`: `269e859fa200b816f28d94fbf8f199b5190d1b2ab6d6dcc5ec82943b6a4d0758`
- `src/vnext3-rubric.ts`: `6587e1ce7298bcd3229b861741a9629c62b1f5c2332b29cc2f5f1246096d407d`
- `src/vnext3-grader.ts`: `b3d1e779cffee7e844d37844f48ff8284c41a964f5ffc1b4cab33b4bc7509b78`
- `src/grader.ts`: `78fba9a092b44f3a5ffa35548846603fff29703a57a437072eed943e3a086193`
- `src/grading-job.ts`: `1264424c4b9c6ad6821e8cdc1a80260cd8e7786c24aa14c0d1be518cc06da3fa`
- Frozen `VNext.2` preserved untouched: `vnext2-assessment.ts` (`99800be4...`), `vnext2-fairness.ts` (`a4fe6af1...`), `vnext2-grader.ts` (`a2e1c619...`), `vnext2-policy.ts` (`5d529bdd...`), `vnext2-rubric.ts` (`839b8a1e...`).

