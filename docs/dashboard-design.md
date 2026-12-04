# Scholera Local Evaluation & Assisted-Grading Dashboard Design

## 1. Architecture, Dependencies, and Boundaries

The dashboard is a lightweight **supporting local inspection and demo interface**, preserving the original assignment CLI (`npm run eval`, `npm run grade`) and `gradeAnswer(question, answer)` contract unchanged without adding heavy frameworks, external queues, or databases:
- **Backend (`src/dashboard-server.ts`):** Pure Node.js `http` server (`tsx src/dashboard-server.ts`, ~150 lines) using zero new npm dependencies.
  - Reads committed aggregate artifacts directly from `experiments/*.json`, `experiments/*.md`, and non-holdout development artifacts cleanly on startup/request.
  - Strictly blocks `.env` / credential exposure and **never serves holdout student text or raw model explanations** (holdout summaries expose aggregate counts, confusion matrices, QWK/MAE, and cost/latency JSONs only).
  - Exposes `POST /api/grade` wired directly to the actual repository grader (`gradeAnswer` / `gradeAnswerWithProfile` / `GradingJobRunner` in S1) ONLY when explicitly triggered by the user inside the Live Grading Studio; otherwise serves saved artifact replays cleanly with `0` API spend.
- **Frontend (`dashboard/index.html`, `dashboard/app.js`, `dashboard/styles.css`):** Self-contained HTML/CSS/vanilla JS + inline SVG charts with a persistent **Simple View (Stakeholder / Professor)** vs **Technical View (Applied AI Engineer)** toggle, clear provenance badges (`[Historical Measured]`, `[Simulated Fault Test]`, `[Live API Response]`, `[Proposed Roadmap]`), and explicit data-source timestamps.

## 2. Primary Data Sources (Real Repository Artifacts Only)

| Panel / Module | Source Artifact(s) on Disk |
|---|---|
| Development evolution (`V0`–`V4`) | `experiments/baseline-development-summary.json`, `candidate-v1-development-summary.json`, `candidate-v2-development-summary.json`, `candidate-v2.1-development-summary.json`, `candidate-v3-development-summary.json`, `candidate-v4-development-summary.json` |
| P3 cost/latency/determinism panels | `experiments/p3-optimization-panel.json`, `experiments/p3-optimization-results.json` |
| P4 ablation (`G1`/`G2`) & synthetic adversarial | `experiments/p4-ablation-results.json`, `experiments/p4-adversarial-results.json`, `experiments/p4-synthetic-cases.json` |
| Phase 5 paired holdout (`V0` vs `V2.1`) | `experiments/holdout-baseline-summary.json`, `experiments/holdout-candidate-summary.json`, `experiments/holdout-comparison.md` |
| Final decision & strengthening plan | `experiments/deployment-recommendation.md`, `experiments/post-holdout-strengthening-plan.md`, `experiments/pricing.json` |
| Live Studio presets & error cases | Development-only non-holdout examples from `experiments/baseline-error-analysis.md`, `candidate-v1-error-analysis.md`, `p4-synthetic-cases.json` |

## 3. Required Sections & Dual-View Mapping

Every major failure and engineering fix renders using the structured 6-part evidence card:
`Problem -> Actual Example (dev/synthetic only) -> Root Cause -> Code-Level Solution -> Measured Result -> Remaining Limitation`.

1. **Project Overview & Original Scholera Problem:** Simple view highlights grading fairness risk (`56.67%` dev / `46.67%` holdout baseline agreement); Technical view shows repo architecture (`baseline.ts` vs `grader.ts`), model (`google:gemini-3.5-flash-lite`), and frozen `30/30` DP split methodology.
2. **Real Grading Failures & Student Impact:** Interactive cards using verified **development-only** cases (e.g., baseline score-3 inflation on missing criteria, Q2 partial-credit/misconception collapse, `\d` regex parsing trap) plus **aggregate holdout findings** (2 severe `4 -> 1` undergrading drops cleanly noted without revealing holdout answer text).
3. **Root Causes & Engineering Solutions:** Maps starter weaknesses (`summary-only` prompt, unstructured text regex, unbounded `prompt` trust boundary, missing retry/timeout controls) to `V1`–`V4` diffs (`src/rubric.ts`, `src/candidate-policy.ts`, `src/assessment.ts`, `src/candidate-reliability.ts`) with before/after evidence cards.
4. **Live Grading Studio (`gradeAnswer` Integration):** Lets presenter or professor choose a question (Q1–Q3 or custom question noting custom-rubric resolution status), select `V0 Baseline` vs `Retained V2.1` vs experimental `standard-concise`/`v4`, paste/pick a sample answer (or adversarial suffix), invoke live grading (or offline saved replay), inspect raw JSON assessment + token cost + latency, and test simulated `Option 2` **Professor Draft Review / Approve / Override** state.
5. **Development vs Internal Holdout Generalization:** Side-by-side confusion matrices, Q1–Q3 charts, `V0`/`V2.1` generalization drop (`93.33% -> 60.00%` overall / `81.82%` valid, `McNemar p = 0.3877` overall vs `p = 0.0391` conditional valid), Wilson 95% CIs, and clear distinction between dev, internal holdout, synthetic pairs, and unavailable external production answers.
6. **Reliability & Operational Failure Analysis:** Visualizes HTTP 429 vs HTTP 503 transitions across `V2` (`5` 429s), `V2.1` dev (`5/5` recovered), `V2.1` holdout (`7/15` recovered, `8/15` failed `503 -> 503`), `V4` (`a27` attempt-3 recovery vs `a08` triple-503), separating `[Historical Measured]` live runs from `[Simulated Fault Test]` job-runner unit traces.
7. **Experimental Configurations, Ablations & Cost Trade-offs:** Interactive comparison of `V0`–`V4`, P3 5-arm panel (`temp0`, `compact` `10/12` regression on `a27`/`a55`, `standard-concise` `-33%` output tokens), and P4 `G2` ablation (`full` `12/12` vs `summary` `6/12` = `-50 pp`), explicitly distinguishing complete-usage cost (`15/30`) from observed lower bounds (`22/30`) and unknown `null` totals.
8. **Adversarial & Synthetic Robustness:** Paired table of `s1..s6` clean vs attack scores (`6/6` clean exact, `5/6` adversarial exact, `0/6` inflation, `6/6` review flags, plus highlighted `s4-attack` `1 -> 0` unfair under-crediting despite `agreed` verifier check) labeled clearly as small-fixture exploratory evidence.
9. **Deployment Recommendation & Limitations:** Clear verdict matrix for **Autonomous (`Reject`)**, **AI-Assisted Drafts (`Target Post-Fixes`)**, and **Do Not Deploy Yet (`Current Code`)**, separating already-shipped `V2.1` controls from S1–S2 proposed safeguards (deferred 503 job queue, custom rubric validation, human review approval, `>= 200` external cohort target).
10. **Guided 5-Minute Demo Walkthrough:** Timed 5-step presenter script (`0:00–1:00` Problem & Holdout Reality -> `1:00–2:15` Failure-to-Fix Evidence Cards -> `2:15–3:30` Live Studio Draft + Injection Flag -> `3:30–4:20` Cost/Ablation & Reliability Reality -> `4:20–5:00` Honest Deployment Verdict) with preloaded clicks requiring zero live network dependency if offline fallback is toggled.

