# Scholera Post-Holdout Master Roadmap

## Completed Foundations (Phases 0–5 & S0–S2 Implementation)
- **Phases 0–5 (`54b7938`)**: Reproducible evaluation harness, frozen 30/30 DP split, baseline `V0` and candidate evolution (`V1`, `V2`, `V2.1`, `V3`, `V4`), and locked Phase 5 internal holdout evaluation (`V0` `14/30 = 46.67%` vs retained `V2.1` `18/30 = 60.00%` overall / `18/22 = 81.82%` valid, `8/30` HTTP 503 outage losses, `2/22` severe `4 -> 1` undergrading errors).
- **S0 (`bbabfa2`)**: Phase 5 evidence audit and wording reconciliation.
- **S1 + S2 (Current Phase, Offline Verified Only)**: Separate experimental `VNext` candidate (`--variant vnext`, `gradeAnswerVNext`), generalized `0–4` custom rubric resolver, `GradingJobRunner` deferred retry workflow, conservative academic fairness escalations + independent selective verification, `ProfessorReviewService`, and comprehensive offline reliability/fairness tests.

## Retained Post-Holdout Master Scope (Not Yet Executed Live)
No target below is dropped or reduced; remaining phases execute only under explicit authorization:

1. **Full Fresh Cross-Domain Validation Benchmark (Live Phase S2-Live)**
   - **60** independently authored clean benchmark answers.
   - **12** new questions spanning **6** academic domains (e.g., Algorithms & Data Structures, Databases & Systems, Operating Systems & Concurrency, Applied Statistics & ML, Cell Biology / Physical Sciences, Microeconomics / Quantitative Policy).
   - **30** paired clean/adversarial variants covering manipulation, delimiter escape, role impersonation, academic quotation false-positive traps, code/JSON answers, and subtle rubric subversion.
   - **Alternative Gemini model comparison**: evaluate verified accessible alternative Gemini models (if quota/availability and official Standard pricing are confirmed cleanly without unresolved blockers).
   - *(Note: S0's `24 + 6` subset may be executed ONLY as frozen Tranche 1 within staged evaluation—never as a substitute for the full 60 clean / 12 question / 6 domain / 30 adversarial benchmark.)*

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
   - Persistent **Simple View** (professor/stakeholder) and **Technical View** (Applied AI Engineer) toggle, strictly distinguishing measured historical artifacts, live API responses, simulated fault tests, and roadmap items without exposing secrets or holdout student text.

3. **Submission & Presentation Readiness (Phase S4)**
   - Full repository hygiene audit.
   - Polished final `README.md` with exact reproducible setup & architecture guide.
   - Concise one-page assignment `REPORT.md` answering "Should Scholera turn on the AI grader?" directly from measured dev, holdout, ablation, and fresh validation evidence.
   - Final 5-minute guided live/recorded demo rehearsal and clean GitHub submission preparation.
