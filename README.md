# Scholera Applied AI Take-Home — Grader Evaluation & Prototype

Should professors using Scholera turn on the AI short-answer grader?

- **One-page decision report:** [REPORT.md](REPORT.md)
- **5-minute walkthrough script:** [docs/DEMO-WALKTHROUGH.md](docs/DEMO-WALKTHROUGH.md)
- **Submission checklist:** [docs/SUBMISSION-CHECKLIST.md](docs/SUBMISSION-CHECKLIST.md)

---

## Main Findings & Deployment Decision

- **Autonomous grading:** **Rejected (do not turn on).** While `V2.1` cut valid MAE in half compared to Baseline `V0` on the untouched professor-scored holdout (`0.3636` vs `0.7667`, `18/22 = 81.82%` conditional valid exact vs `11/22` matched baseline), overall holdout exactness across all `30` items was **`18/30 (60.00%)` vs `14/30 (46.67%)`** (two-sided McNemar `p = 0.3877`, not statistically significant), **`8/30 (26.67%)`** answers dropped on sustained HTTP `503` outages, and **`2/22`** valid score-`4` answers suffered severe `4 -> 1` undergrading.
- **Professor-assisted prototype:** **Demonstrable (`VNext`), strictly human-signed.** Extending beyond the core `V2.1` CLI contract, the local `VNext` workflow survived `24/24` primary HTTP `503` faults (`95/95` synthetic completion) and routes provisional marks, manipulation signals, and failed calls through a mandatory [ProfessorReviewService](src/professor-review.ts) queue before final posting.
- **Frozen defaults preserved:** `gradeAnswer` ([src/grader.ts](src/grader.ts)) remains frozen at **`v2.1`** (`DEFAULT_CANDIDATE_PROFILE_NAME = "v2.1"`). All original starter data (`data/questions.json`, `data/answers.jsonl`, `data/rubric.md`) and [src/baseline.ts](src/baseline.ts) remain preserved cleanly.

---

## Environment Requirements & Configuration

- **Node.js:** `>= 20` (`engines.node` in [package.json](package.json); verified under **`Node v26.14.0`** / **`npm 11.21.3`** — Vitest 5 requires a compatible LTS/current Node runtime such as `v26.14.0`).
- **Environment variables (`.env` — gitignored, never commit keys):**
  - `GOOGLE_GENERATIVE_AI_API_KEY`: Required only for live Gemini grading calls (`npm run grade`, `npm run eval`, or Live buttons in the Studio). Offline tests, split validation, and dashboard exploration work without a key.
  - `MODEL`: Verified live model used across evaluations is **`google:gemini-3.5-flash-lite`** (starter `.env.example` defaulted to `google:gemini-2.5-flash-lite`, which returned HTTP 404 for new API keys; alternative testing on `google:gemini-3.6-flash` hit Free Tier `20` RPD quota limits).
  - Optional local dashboard vars: `HOST` (default `127.0.0.1`), `PORT` (default `4173`), `DASHBOARD_STORE_PATH` (default `.scholera-dashboard-jobs.json`, gitignored).

---

## Quick Start & Verified Commands

### Safe Offline Commands (Zero Gemini API Spend)

```bash
npm ci
npm run typecheck
npm test
npm run eval -- --prepare-split
npx tsx src/fresh-validate.ts
npx tsx src/vnext2-validate.ts
npx tsx src/vnext3-validate.ts
npm run dashboard
```

> **Quota & Holdout Warning:** Inspect saved outcomes in [experiments/](experiments/) or the dashboard rather than re-running full evaluation suites. Commands below **consume real Gemini API quota**. Automated tests (`npm test`) run fail-closed offline and never call Gemini even when `.env` contains valid keys.

### Live Grading & Evaluation CLI (Consumes Gemini API Quota)

- **Single answer CLI (default `V2.1` contract):**
  ```bash
  npm run grade -- q1 "A hash function converts a key into an array index."
  ```
- **Dataset evaluation CLI (`src/eval.ts`):**
  ```bash
  # Default baseline evaluation on the 30-answer development split (30+ API calls):
  npm run eval

  # Explicit candidate or baseline development evaluation with cost tracking:
  npm run eval -- --mode candidate --subset development --model google:gemini-3.5-flash-lite --pricing experiments/pricing.json

  # Untouched holdout requires explicit --allow-holdout (do NOT rerun casually — already frozen/reported):
  # npm run eval -- --mode candidate --subset holdout --allow-holdout --model google:gemini-3.5-flash-lite --pricing experiments/pricing.json
  ```

---

## Core Architecture & Grader Profiles

- **Core assignment path (`gradeAnswer`):** `src/grader.ts` → `src/rubric.ts` (official rubric resolution from `data/rubric.md`, falling back safely to `rubricSummary`) → `src/candidate-policy.ts` (trusted system policy + JSON-isolated user answer) → `src/assessment.ts` (strict `0..4` schema validation) → `src/candidate-reliability.ts` (`20s`/`45s` timeouts, RPM `429` vs daily quota classification).
- **Starter baseline (`--mode baseline`):** `src/baseline.ts` preserves commit `0a14887` (`rubricSummary` + regex digit extraction) solely for controlled comparison.

| Profile / Layer | Role & Selection | Summary of Evidence |
|---|---|---|
| **Baseline (`V0`)** | [src/baseline.ts](src/baseline.ts) (`--mode baseline`) | `17/30` dev, `14/30 (46.67%)` holdout. |
| **`V2.1` (Core Default)** | `gradeAnswer()` / `--variant v2.1` | `28/30` dev, `18/30 (60.0%)` overall / `18/22 (81.82%)` valid holdout. |
| **`VNext` (Studio Default)** | [src/grading-job.ts](src/grading-job.ts) (`profile: "vnext"`) | 3-wave `180s` retry recovery, fairness escalation, unanchored verifier, mandatory human sign-off. `95/95` synthetic completion (`43/60` clean exact) + `40/40` S7B (`21/24` clean exact, `7/12` attack flags). |
| **`VNext.2` (S7/S8.6B Experimental)** | Selectable (`--variant vnext2` / Studio dropdown) | Full 7-field custom rubrics, structured `criterionAssessments` with verbatim spans (`33/33` verified), keyword/obfuscation detection. Resumed S8.6B completed `23/24` valid (`19/23 = 82.61%` exact) with **`12/12` (`100%`) live attack flags** (`1/4` benign FP) and scored `10/12` (`83.33%`) on 20 fresh inputs. |
| **`VNext.3` (S8.6 Experimental)** | Selectable (`--variant vnext3` / Studio dropdown) | Explicit `criterionSpecs` (`mandatory \| optional \| alternative`), `scoreBandRequirements`, and formula-padding checks (`11/11` offline tests). Completed `20/20` live (`9/12` clean exact vs `VNext.2` `10/12`, `6/6` attacks, `0/2` benign FP; Flash-Lite rationalized optional C3 criteria). |
| **`gemini-3.6-flash`** | Alternative model study (`38s` C2 timeout configured) | S8.6C re-evaluation (`3/3` smoke + `6/6` slice) eliminated `20s` timeouts (`0/9`, `1.67–3.79s`), caught `v3c-012` via `VNext.3` fairness gates, yet kept `2/5` hard clean exact (`3->4` drift at minimal thinking) under Free Tier `20` RPD quota. |

---

## Repository Navigation

- [REPORT.md](REPORT.md) — Concise one-page decision report.
- `data/` — Original untouched dataset (`questions.json`, `answers.jsonl`, `rubric.md`).
- `src/` — Core assignment modules, evaluation CLI, assisted workflows, and local dashboard server.
- `tests/` — Offline Vitest test suites (`20` files, `263` tests, fail-closed against live network calls).
- `experiments/` — Frozen protocols, holdout comparisons, S5/S7/S8.6 audits, adjudication notes, and JSON summaries.
- `benchmarks/` — Separate synthetic validation corpora (`fresh-validation/` 95 inputs, `vnext2-validation/` 40 inputs, `vnext3-validation/` 20 inputs; `humanVerified: false`).
- `dashboard/` — Optional zero-build local web app (`11` sections, Simple & Technical views, Light/Dark themes, Studio, Review queue, Guided Demo).
- `docs/` — Walkthrough, audit register, dashboard design notes, submission checklist, and screenshots.

---

## Optional Interactive Dashboard

Run `npm run dashboard` and open `http://127.0.0.1:4173`. Opening or browsing the dashboard makes **zero Gemini API calls**. Live grading and review workflows require explicit user clicks, enforce a per-session SDK call budget, and also provide offline simulated outage/manual-review demos.

---

## Key Limitations

1. **Small internal human-labeled sample:** `30` development and `30` holdout answers share the same 3 questions and instructor (`q1–q3`), yielding wide holdout confidence intervals (`McNemar p = 0.3877` overall).
2. **Sustained outage & severe undergrading under `V2.1`:** Two valid holdout answers dropped `4 -> 1` and `8/30` failed on `503` bursts.
3. **Synthetic extensions are not external ground truth:** All three extended corpora (95, 40, and 20 inputs) carry `synthetic_rubric_derived` labels (`humanVerified: false`; an internal AI-assisted review flagged 14 ambiguous items in [experiments/reference-adjudication-notes.json](experiments/reference-adjudication-notes.json) for faculty check), and `gemini-3.6-flash` stays constrained by `20` RPD Free Tier quota.
4. **Incomplete cost metadata on failed retries:** Total USD cost for `V2.1` holdout (`$0.011909` partial observed lower bound) and retried batches is `null`/unknown because failed calls return no billing tokens.
