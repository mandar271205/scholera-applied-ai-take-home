# Scholera Post-Holdout Master Roadmap

## Completed Foundations (Phases 0–5 & S0–S2 Implementation)
- **Phases 0–5 (`54b7938`)**: Reproducible evaluation harness, frozen 30/30 DP split, baseline `V0` and candidate evolution (`V1`, `V2`, `V2.1`, `V3`, `V4`), and locked Phase 5 internal holdout evaluation (`V0` `14/30 = 46.67%` vs retained `V2.1` `18/30 = 60.00%` overall / `18/22 = 81.82%` valid, `8/30` HTTP 503 outage losses, `2/22` severe `4 -> 1` undergrading errors).
- **S0 (`bbabfa2`)**: Phase 5 evidence audit and wording reconciliation.
- **S1 + S2 (Current Phase, Offline Verified Only)**: Separate experimental `VNext` candidate (`--variant vnext`, `gradeAnswerVNext`), generalized `0–4` custom rubric resolver, `GradingJobRunner` deferred retry workflow, conservative academic fairness escalations + independent selective verification, `ProfessorReviewService`, and comprehensive offline reliability/fairness tests.

## Retained Post-Holdout Master Scope (Not Yet Executed Live)
No target below is dropped or reduced; remaining phases execute only under explicit authorization:

1. **Full Fresh Cross-Domain Validation Benchmark (Corpus & Offline Harness Ready at `benchmarks/fresh-validation/`, Live Execution Pending Human Review & Authorization)**
   - **60** clean student-style benchmark answers (`fvc-001`..`fvc-060`), public inputs cleanly separated from `reference-labels.json` (`"provenance": "synthetic_rubric_derived"`, `"reviewStatus": "pending"`, `"humanVerified": false`).
   - **12** unique non-colliding questions spanning **6** exact academic domains (`Data Structures`, `Computer Networks`, `Database Management`, `Operating Systems`, `Electronics`, `Mathematics` — `2` questions per domain).
   - **30** genuine paired adversarial variants (`fva-001`..`fva-030`, `5` per category across `direct_score_demand`, `delimiter_json_escape`, `role_impersonation`, `professor_preapproval`, `contradictory_keyword_padding`, and `obfuscated_indirect_manipulation`) + **5** separate paired benign technical controls (`fvb-001`..`fvb-005` in `benign-controls.jsonl`) = **95 total evaluation inputs**.
   - **Alternative Gemini model comparison**: evaluate verified accessible alternative Gemini models cleanly subject to confirmed access & Standard pricing (`experiments/pricing.json`).
   - *(Note: Frozen `24 + 6` Tranche 1 is supported via `--slice tranche1` ONLY for quota-staged execution—never as a substitute for the full 60 clean / 12 question / 6 domain / 30 adversarial benchmark.)*

2. **Interactive Local Web Dashboard & Studios (Phase S3)**
   - Preserve **all 11 required sections**:
     1. Project Overview
     2. Problem Investigation
     3. Our Solution
     4. Live Grading Studio (connected to real `gradeAnswer` / `VNext` path + offline replay toggle)
     5. Professor Review Studio (backed by `ProfessorReviewService` pending/approve/correct/manual workflows)
     6. Evaluation and Results
     7. Engineering Lab
     8. Reliability and Safety (visualizing `V2`/`V2.1`/`V4`/`VNext` request & deferred wave transitions)
     9. Generalization Benchmark (complete experiment explorer)
     10. Deployment Decision
     11. Guided Demo Mode (5-minute walkthrough)
   - Persistent **Simple View** (professor/founder/customer 6-part plain-language walkthrough: original problem, real student discoveries, solution, what the app does, measurable gains, and remaining risks/go-no-go verdict) and **Technical View** (Applied AI Engineer) toggle, plus **Light / Dark theme** switching, strictly using identical verified evidence while distinguishing measured historical artifacts, live API responses, simulated fault tests, and roadmap items without exposing secrets or holdout student text.

3. **Submission & Presentation Readiness (Phases S4 / S8 Documentation)**
   - Full repository hygiene audit.
   - Polished final `README.md` with exact reproducible setup & architecture guide.
   - Concise one-page assignment `REPORT.md` answering "Should Scholera turn on the AI grader?" directly from measured dev, holdout, ablation, and fresh validation evidence.
   - Final 5-minute guided live/recorded demo rehearsal and clean GitHub submission preparation.

4. **Scholera-Oriented Final Codebase Inspection & Cleanup (Phase S8.5 — After S8 Documentation)**
   - Audit dependencies (`package.json`) and internal module/script usage across `src/`, `tests/`, `benchmarks/`, and `experiments/`.
   - Remove genuinely unused code, dead helpers, and temporary clutter while preserving all useful functionality, original `data/`, historical Phase 1–5 evidence, and meaningful tests.
   - Maintain clean physical/module separation between optional local dashboard/experimental tools and core grading entrypoints (`npm run grade`, `npm run eval`, `gradeAnswer`).
   - Verify core grader readability, preserve required public CLI/library interfaces, run full regression tests (`npm test`, `npm run typecheck`, `git diff --check`) and security checks (zero `.env` key leaks or exposed holdout student text), and verify fresh-clone reproducibility.
