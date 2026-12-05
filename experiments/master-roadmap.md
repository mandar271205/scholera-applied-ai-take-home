# Scholera Post-Holdout Master Roadmap

## Completed Engineering Phases (Phases 0–5 & S0–S7)

- **Phases 0–5 (`54b7938`):** Reproducible harness, frozen `30/30` DP split, starter `V0` baseline (`17/30` dev / `14/30` holdout) -> retained default `V2.1` (`28/30` dev / `18/30` holdout overall, `18/22 = 81.82%` valid, `8/30` HTTP `503` drops, `2/22` `4 -> 1` errors).
- **S0 (`bbabfa2`):** Holdout evidence audit & statistical restraint (`McNemar p = 0.3877` overall NS vs `p = 0.0391` conditional valid).
- **S1–S4B (`5d537ea`..`d8ccb4c`):** Experimental `VNext` workflow (`GradingJobRunner` + `ProfessorReviewService` + `95`-input cross-domain synthetic benchmark: `95/95` primary completion across `24` live primary `503`s, `43/60` clean exact, `20/20` explicit flags, `5/5` benign preserved, `0` auto-approvals).
- **S5 (`710370f`):** Controlled `V2.1` vs `VNext` (`60` clean) + `gemini-3.6-flash` comparator + custom-rubric & Band-3/keyword-padding root-cause discovery.
- **S6 (`73a8547`):** Complete 11-section interactive local dashboard (`npm run dashboard`), Simple View (default) & Technical View, Light/Dark theme, Working Live Grading Studio, Professor Review Studio, and Guided 5-Min Demo Mode.
- **S7 (`381d1f0`, `d2b22b5`, `3b4cc35`, S7D):** Implemented versioned **`VNext.2`** fixing `S7-1` custom rubric propagation, criterion evidence spans (`33/33` verified live), `0–4` fairness checks, keyword-padding & indirect manipulation detection (`12/12` offline), `C4` stop-state reporting (`stopReason`), `C6` timer/persistence audit, and `C2` `38,000ms` model timeout; benchmarked `40` disjoint fresh inputs (`VNext` `40/40` / `21/24` clean / `7/12` attacks; `VNext.2` `20/24` valid clean halted on Free Tier `HTTP 429 daily_quota_exhausted`), documented external `gemini-3.6-flash` `20` RPD blocker, resolved S7 audit register in [docs/S7-AUDIT-RESULTS.md](../docs/S7-AUDIT-RESULTS.md), and synchronized all dashboard views cleanly.
- **S8–S8.6 (`47612b9`..`7067ba5`, Final Docs):** Completed concise [REPORT.md](../REPORT.md), [README.md](../README.md), walkthrough, fail-closed test network isolation, `ai_assisted_non_blind` consistency notes for `15` unique disputed/ambiguous items ([reference-adjudication-notes.json](reference-adjudication-notes.json)), versioned `VNext.3` (`criterionSpecs` + `scoreBandRequirements` + formula-padding checks) with 20-input benchmark (`10/12` `VNext.2` vs `9/12` `VNext.3`), resumed S7B `VNext.2` continuation (`19` pending -> `12/12` attacks flagged with `3` flagged `+1` paired inflations, `19/23 = 82.61%` exact, `1/4` benign FP `v2b-003`), retested `gemini-3.6-flash` (`3` smoke + `6` slice = `11` SDK calls out of `20` RPD; `0` observed timeouts in `1.67–3.79 s`), and synchronized the 11-section dashboard cleanly.

---

## Remaining Final Scope (Subsequent Manual Steps Only)

1. **Human Professor Adjudication (Pending External Faculty Review):**
   - Collect blind independent professor sign-offs via [docs/ACADEMIC-REVIEW-CHECKLIST.md](../docs/ACADEMIC-REVIEW-CHECKLIST.md) on [benchmarks/fresh-validation/REVIEW.md](../benchmarks/fresh-validation/REVIEW.md), [benchmarks/vnext2-validation/REVIEW.md](../benchmarks/vnext2-validation/REVIEW.md), and [benchmarks/vnext3-validation/REVIEW.md](../benchmarks/vnext3-validation/REVIEW.md), and evaluate paid Tier-1 RPD quota + higher thinking budgets on external classroom answers (`>= 200`).
2. **S8 — Assignment Documentation (`README.md` & `REPORT.md`):**
   - Polish `README.md` with clear reproduction instructions and write concise `REPORT.md` answering *"Should Scholera turn on the AI grader?"* directly from measured dev, holdout, S5, S6, and S7 evidence.
3. **S8.5 — Final Scholera-Oriented Codebase Cleanup & Verification:**
   - Final dead-code/dependency/hygiene inspection after S8 documentation, preserving all original `data/`, historical Phase 1–5 evidence, frozen CLI contracts (`npm run grade`, `npm run eval`, `gradeAnswer`), zero leaked secrets/holdout answers, and full clone verification.
