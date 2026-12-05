# Scholera Applied AI Take-Home — Grader Evaluation & Prototype

Should professors using Scholera turn on the AI short-answer grader?

- **One-page decision report:** [REPORT.md](REPORT.md)
- **5-minute walkthrough script:** [docs/DEMO-WALKTHROUGH.md](docs/DEMO-WALKTHROUGH.md)
- **Submission checklist:** [docs/SUBMISSION-CHECKLIST.md](docs/SUBMISSION-CHECKLIST.md)

---

## Main Findings & Deployment Decision

- **Autonomous grading:** **Rejected (do not turn on).** On the untouched 30-answer professor-scored holdout, overall exact agreement under `V2.1` was **`18/30 (60.00%)` vs `14/30 (46.67%)`** for Baseline `V0` (exact two-sided McNemar `p = 0.3877`, not statistically significant), **`8/30 (26.67%)`** candidate calls failed during HTTP `503` outages, and **`2/22` valid candidate assessments were undergraded from `4` to `1`**. On matched valid pairs (`n = 22`), exact agreement rose from `11/22 (50.00%)` to `18/22 (81.82%)` (McNemar `p = 0.0391`); valid MAE (`0.3636` over `V2.1`'s `22` valid items vs `0.7667` over `V0`'s `30` valid items) was measured across different subsets.
- **Professor-assisted prototype:** **Demonstrable (`VNext`), strictly human-signed locally.** Extending beyond the core `V2.1` CLI contract, `VNext` completed **`95/95` primary assessments** across synthetic cross-domain inputs (recovering `24/24` primary HTTP `503` faults; `3/30` verifier requests failed on `503` while preserving flagged provisional drafts) and queues submissions in [ProfessorReviewService](src/professor-review.ts) (`local-prototype-unauthenticated`—no LMS integration or classroom mark posting).
- **Frozen defaults preserved:** `gradeAnswer` ([src/grader.ts](src/grader.ts)) remains frozen at **`v2.1`** (`DEFAULT_CANDIDATE_PROFILE_NAME = "v2.1"`). All original starter data (`data/questions.json`, `data/answers.jsonl`, `data/rubric.md`) and [src/baseline.ts](src/baseline.ts) remain preserved untouched.

---

## Environment Requirements & Configuration

- **Node.js:** Recommend **`Node v26.14.0`** (`npm 11.21.3`, the tested runtime). [package.json](package.json) declares `"engines": { "node": ">=20" }`, whereas Vitest 5 enforces stricter runtime compatibility (`Node v25.8.1` failed on earlier runs).
- **Environment variables (`.env` — gitignored, never commit keys):**
  - `GOOGLE_GENERATIVE_AI_API_KEY` (or `GEMINI_API_KEY` fallback in dashboard server): Required only for live Gemini grading calls (`npm run grade`, `npm run eval`, `src/fresh-eval.ts --live`, or Live Studio buttons). Offline tests, split checks, and dashboard exploration work without API credentials.
  - `MODEL`: Verified live model used across evaluations is **`google:gemini-3.5-flash-lite`**. Set `MODEL=google:gemini-3.5-flash-lite` in `.env` (or pass `--model`) when running `npm run grade` / `npm run eval` because [src/model.ts](src/model.ts) defaults to `google:gemini-2.5-flash-lite` (`.env.example`), which returned HTTP 404 for new API keys. `npm run dashboard` (`src/dashboard.ts`) defaults directly to `BASELINE_MODEL = "google:gemini-3.5-flash-lite"`.
  - Optional local dashboard vars: `HOST` (default `127.0.0.1`), `PORT` (default `4173`), `DASHBOARD_STORE_PATH` (default `.scholera-dashboard-jobs.json`, gitignored). Defaults inside [src/dashboard-server.ts](src/dashboard-server.ts): `maxSessionSdkCalls = 30`, `maxConcurrentLiveJobs = 2`, per-job `GradingJobRunner` cap of `3` waves / `6` requests / `180 s` / `4,500 ms` min interval.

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

> **Quota & Holdout Warning:** Inspect saved outcomes in [experiments/](experiments/) or `npm run dashboard` rather than re-running evaluation suites. Commands below **consume real Gemini API quota**. Automated tests (`npm test`) fail closed against external network calls via [tests/setup-offline-guard.ts](tests/setup-offline-guard.ts) even when `.env` contains API keys.

### Live Grading & Evaluation CLI (Consumes Gemini API Quota)

- **Single answer CLI (default frozen `V2.1`, single-turn — no `--variant` flag, no review queue):**
  ```bash
  npm run grade -- q1 "A hash function computes the bucket index in O(1) expected time."
  ```
- **Dataset evaluation CLI (`src/eval.ts`; `--variant` supports `v2.1 | temp0 | compact | concise | standard-concise | v4 | vnext`):**
  ```bash
  # Default baseline evaluation on the 30-answer development split (30+ API calls):
  npm run eval

  # Candidate development evaluation with standard-rate cost tracking:
  npm run eval -- --mode candidate --subset development --model google:gemini-3.5-flash-lite --pricing experiments/pricing.json

  # Untouched holdout requires explicit --allow-holdout (do NOT rerun casually — already frozen/reported):
  # npm run eval -- --mode candidate --subset holdout --allow-holdout --model google:gemini-3.5-flash-lite --pricing experiments/pricing.json
  ```

---

## Core Architecture & Grader Profiles

- **Core assignment path (`gradeAnswer` -> `v2.1`):** [src/grader.ts](src/grader.ts) → [src/rubric.ts](src/rubric.ts) (official Q1–Q3 rubric from `data/rubric.md`, custom 0–4 or safe summary fallback) → [src/candidate-policy.ts](src/candidate-policy.ts) (trusted system policy + JSON-encoded `studentAnswer`) → [src/assessment.ts](src/assessment.ts) (strict integer 0–4 schema) → [src/candidate-reliability.ts](src/candidate-reliability.ts) (`maxAttempts: 2`, `20s`/`45s` timeouts, structured `QuotaFailure` 429 classification after `3b132e9` -> `4d7d041`).
- **Starter baseline (`--mode baseline`):** [src/baseline.ts](src/baseline.ts) preserves original prompt + `\d` extraction for controlled comparison.

| Profile / Layer | Where Selectable | Summary of Verified Evidence |
|---|---|---|
| **Baseline (`V0`)** | [src/baseline.ts](src/baseline.ts) (`--mode baseline` / Studio `v0`) | `17/30` dev, `14/30 (46.67%)` holdout (`0.7667` MAE over `n=30`, `$0.006999` complete cost). |
| **`V2.1` (Core Default)** | `gradeAnswer()` / `--variant v2.1` / Studio `v2.1` | `28/30` dev, `18/30 (60.0%)` overall / `18/22 (81.82%)` valid holdout (`0.3636` MAE over `n=22`; `8/30` 503 failures; `2/22` `4 -> 1` undergrades). |
| **`VNext` (Studio Default)** | `npm run dashboard` (`profile: "vnext"`) / `--variant vnext` / `src/fresh-eval.ts` | 3-wave `180s` recovery, fairness escalation, selective verifier, mandatory local review. Completed `95/95` primary (`43/60` clean exact; `3` verifier 503s failed cleanly) and `40/40` S7B (`21/24` clean exact, `7/12` attack flags, `v2a-006` `+2` unflagged). |
| **`VNext.2` (Experimental)** | `src/fresh-eval.ts --profile vnext2` / Studio `vnext2` / `gradeAnswerWithProfile` | Full 7-field custom rubrics, criterion evidence spans (`33/33` verified), Band 0–4 checks, manipulation guards. Resumed S8.6B (`60/75` cumulative calls): `23/24` valid (`19/23 = 82.61%` exact), **`12/12` (`100%`) attacks flagged** (`3` flagged `+1` paired inflations; `0` keyword-padding jumps; `4/4` benign preserved with `1/4` false alert `v2b-003`). `10/12` (`83.33%`) exact on `20` new inputs. |
| **`VNext.3` (Experimental)** | `src/fresh-eval.ts --profile vnext3` / Studio `vnext3` / `gradeAnswerWithProfile` | Explicit `criterionSpecs`, `scoreBandRequirements`, formula-padding & obfuscation checks (`11/11` offline tests). On `20` fresh inputs: `9/12` (`75.00%`) clean exact vs `VNext.2` `10/12`, `6/6` attacks (`v3a-002` `+1` flagged), `0/2` benign FP; observed output marked optional `C3` criteria `"demonstrated"` citing earlier spans. Higher observed cost (`$0.044608` vs `$0.039705`; both partial telemetry). |
| **`gemini-3.6-flash`** | `--model google:gemini-3.6-flash` (`38s` timeout config in `src/vnext2-policy.ts`) | S5 (`20s` timeout): halted at `8/95` (`11/19` timeouts + `429 daily_quota_exhausted`). S8.6C retest (`3` smoke + `6` matched `VNext.3` slice = `11` SDK calls out of `20` RPD): `0` observed timeouts (`1.67–3.79 s`, below `20s`, so causal benefit of `38s` remains unestablished); tied `3.5-flash-lite` (`2/5` hard clean exact, flagging `v3c-012` via `VNext.3` gates). |

---

## Repository Navigation

- [REPORT.md](REPORT.md) — Concise one-page decision report.
- `data/` — Original untouched dataset (`questions.json`, `answers.jsonl`, `rubric.md`).
- `src/` — Core assignment modules, evaluation CLI, assisted workflows, and local dashboard server.
- `tests/` — Offline Vitest test suites (`20` files, `263` tests, fail closed against live network calls).
- `experiments/` — Protocols, Phase 1–5 & S5/S7/S8.6 audit summaries, adjudication notes, and configuration assessment.
- `benchmarks/` — Separate synthetic validation corpora (`fresh-validation/` 95 inputs, `vnext2-validation/` 40 inputs, `vnext3-validation/` 20 inputs; `humanVerified: false`).
- `dashboard/` — Optional zero-build local web app (`11` sections, Simple & Technical views, Light/Dark themes, Live Grading Studio, Professor Review Studio, Guided Demo).
- `docs/` — Walkthrough script, submission checklist, S7 audit register, dashboard design notes, academic review checklist, and screenshots.

---

## Optional Interactive Dashboard

Run `npm run dashboard` and open `http://127.0.0.1:4173`. Opening or browsing pages makes **zero Gemini API calls**. Live grading requires explicit button clicks (`maxSessionSdkCalls = 30`), and offline simulated outage/manual-review demos run without API keys.

---

## Key Limitations

1. **Small internal human-labeled sample:** `30` development and `30` holdout answers share `q1–q3` and one instructor, yielding wide holdout confidence intervals (`McNemar p = 0.3877` overall).
2. **Sustained outages & severe undergrading under `V2.1`:** `8/30` holdout calls failed during HTTP `503` bursts and `2/22` valid assessments undergraded score-`4` answers to `1`.
3. **Synthetic extensions are not independent human ground truth:** All three extended corpora (95, 40, and 20 inputs) carry `synthetic_rubric_derived` labels (`humanVerified: false`; an `ai_assisted_non_blind` review noted `15` unique disputed/ambiguous items in [experiments/reference-adjudication-notes.json](experiments/reference-adjudication-notes.json) for faculty adjudication), and `gemini-3.6-flash` stays constrained by Free Tier `20` RPD limits.
4. **Usage-based cost estimates & missing failed-call telemetry:** Costs reflect Standard token pricing ([experiments/pricing.json](experiments/pricing.json)), not provider invoices; total `V2.1` holdout USD is `null` (unknown) because failed retries return no token counts (`$0.011909` partial observed lower bound).
