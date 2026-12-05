# Final Submission Readiness Checklist

## Completed Technical & Documentation Deliverables

- [x] **Original Assignment Contract Preserved:** `gradeAnswer(question, studentAnswer)` in `src/grader.ts` retains identical signature/output (`DEFAULT_CANDIDATE_PROFILE_NAME = "v2.1"`). `npm run grade`, `npm run eval`, `npm test`, and `npm run typecheck` operate as documented.
- [x] **Original Data & Baseline Preserved:** `data/questions.json`, `data/answers.jsonl`, `data/rubric.md`, `package-lock.json`, and `src/baseline.ts` logic remain intact (`tests/phase1c.test.ts` and `tests/baseline.test.ts` pass).
- [x] **Repository Readiness & Cleanup (S8.5):** Removed unused imports (`tsc --noEmit --noUnusedLocals --noUnusedParameters` passes with `0` errors), sanitized all tracked local machine paths (`0` private user paths in tracked files), and verified clean `git status` and `git diff --check`.
- [x] **Passing Tests & Offline Isolation:** All `20` test files / `263` tests pass under `Node v26.14.0`, protected by `tests/setup-offline-guard.ts` (`vitest.config.ts`) so automated tests fail closed against external network calls even if API keys exist in `.env`.
- [x] **Security & Privacy Audit:** `.env` and `results/` are gitignored; zero Gemini API keys (`AIza...`) or `.env` blobs appear in tracked files or Git history; `0` raw holdout student answers leaked outside `data/answers.jsonl`.
- [x] **One-Page Decision Report:** [REPORT.md](../REPORT.md) written (492 whitespace words, verified to fit **1 printed Letter page** at `10.5pt`) answering all 5 assignment questions with dev vs untouched holdout numbers (noting MAE subsets & `5,906 ms` over 30 selected items), synthetic summary, usage-based cost caveats, and deployment verdict.
- [x] **Repository README & Walkthrough:** [README.md](../README.md) and [docs/DEMO-WALKTHROUGH.md](DEMO-WALKTHROUGH.md) document verified commands, model config (`google:gemini-3.5-flash-lite`), explicit quota warnings, genuine AI coding mistake (`git diff 3b132e9 4d7d041`), and 5-minute cue timing.
- [x] **Optional Dashboard Ready:** `npm run dashboard` verified across all `11` sections, Simple/Technical views, Light/Dark themes, mobile viewport (`390x844`, `0` overflow), mocked `VNext.2`/`VNext.3` studio + criterion spans, Professor Review approval, and `0` automatic API calls on load.
- [x] **Fresh-Clone Reproducibility Audit:** Clean separate local `git clone` verified with `npm ci`, `npm run typecheck`, `npm test`, `--prepare-split`, `src/fresh-validate.ts`, `src/vnext2-validate.ts`, `src/vnext3-validate.ts`, `npm run grade` usage check, dashboard startup/health/artifact APIs, missing-credentials error safety, and mocked Studio/Review transition without `results/`.

## Known Limitations (Disclosed in `REPORT.md` & `README.md`)

- Autonomous AI grading remains **rejected** (`V2.1` lost `8/30` holdout items to `503` bursts, `2/22` valid assessments were undergraded from `4` to `1`, and `McNemar p = 0.3877` NS overall).
- Secondary 95-input (`VNext`), 40-input (`VNext.2`), and 20-input (`VNext.3`) benchmarks use `synthetic_rubric_derived` labels (`humanVerified: false`; an `ai_assisted_non_blind` review noted `15` unique disputed/ambiguous items in [experiments/reference-adjudication-notes.json](../experiments/reference-adjudication-notes.json) for faculty adjudication).
- Resumed S8.6B `VNext.2` flagged `12/12` (`100%`) attacks (`3` still inflated by `+1`, `19/23` exact, `1/4` benign FP `v2b-003`), while `VNext.3` hit `9/12` vs `VNext.2` `10/12` on 20 fresh inputs (observed output marked optional C3 `"demonstrated"` citing earlier spans), and `google:gemini-3.6-flash` retest (`3` smoke + `6` matched slice = `11` SDK calls out of `20` RPD) saw `0` observed timeouts in `1.67–3.79 s` (causal benefit of `38s` timeout unestablished; minimal-thinking `3->4` drift persisted).
- `V2.1` holdout total USD cost is `null`/unknown due to missing token telemetry on failed retry attempts (`$0.011909` partial observed lower bound).

## Remaining Manual Steps (Not Performed in Code Phase)

- [ ] **S9 — Record & Publish Walkthrough Video (<= 5:00):** Record continuous screen+voice walkthrough following [docs/DEMO-WALKTHROUGH.md](DEMO-WALKTHROUGH.md) (including one live grading run on a newly authored answer) and upload with link sharing (no sign-in required).
- [ ] **S10 — Make Repo Public, Push & Email Submission:**
  - Verify GitHub repo visibility is **public** and push `main` commits cleanly (`git push origin main`).
  - Double-check zero `.env` or secret files exist in the pushed remote.
  - Send one submission email to `patelharshil@scholera-inc.com` with subject `Applied AI take-home: <your name>` including the public GitHub repo URL and accessible demo video link.

