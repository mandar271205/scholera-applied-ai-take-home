# Post-Holdout Strengthening Plan (S0)

## 1. Phase 5 Evidence Audit & Documentation Corrections

All Phase 5 historical artifacts (`54b7938`), frozen starter `data/`, `split.json`, `src/baseline.ts`, and both holdout runs (`results/2026-12-04T14-13-15-131Z-90cedf8a-ad9e-4d54-aa60-2332811fe24b` and `results/2026-12-04T14-18-00-198Z-3afb25d7-a04c-4009-b748-39ba553bf5db`) are preserved permanently without re-running or tuning against holdout answers.

The following wording clarifications were applied directly in [holdout-comparison.md](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/experiments/holdout-comparison.md) and [deployment-recommendation.md](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/experiments/deployment-recommendation.md) while keeping every historical metric intact:
1. **Overall vs conditional exact agreement:** Explicitly separated **60.00% (18/30)** overall holdout agreement from **81.82% (18/22)** conditional valid-grade agreement, and reported the matched valid paired comparison as **`11/22 (50.00%)` baseline vs `18/22 (81.82%)` candidate (`+31.82 pp`)** instead of emphasizing unmatched-denominator differences (`14/30` vs `18/22`).
2. **Statistical significance:** Explicitly noted that across all `30` selected holdout items, exact two-sided McNemar `p = 0.3877` is **not statistically significant**; conditional `p = 0.0391` on the `22` valid pairs excludes `8` unevenly observed HTTP 503 outages (`q1`: 4, `q2`: 3, `q3`: 1; uneven observed failure counts do not establish the missingness mechanism, keeping valid-only comparisons conditional).
3. **Qualified overgrading & score-3 reductions:** Replaced absolute claims ("eliminated") with measured reductions: overall valid overgrading dropped from `11/30 (36.67%)` to **`1/22 (4.55%)`**, and score-3 overgrading dropped from `7/7 (100%)` to **`1/4 (25.00%` valid; 3 score-3 items ungraded via 503)**.
4. **Cost & partial usage labeling:** Clearly labeled V2.1 holdout cost as **`$0.0078827` complete over 15/30 items (`$0.0005255`/complete item)** and **`$0.0119094` observed lower bound over 22/30 valid items**, with true total holdout cost **`null`/unknown** due to 15 retried/failed items (`7` partial + `8` unavailable).
5. **Latency attribution:** Qualified observed latency (`5,906 ms` mean V2.1 vs `6,942 ms` baseline; matched 15-item `4,175 ms` vs `6,376 ms`) as observational run timing confounded by provider load and `V0`'s hidden AI SDK internal retries (`maxRetries: 2`), rather than causal runtime speedup.
6. **Test & capability reconciliation:** Reconciled the full **208/208 passing offline tests across 11 files** and strictly separated retained default **`V2.1`** (`gradeAnswer`: `GRADING_POLICY`, `CANDIDATE_V2_POLICY`, SDK sampling defaults, no verification/review flags) from experimental P3/P4 features (`standard-concise`, `CANDIDATE_V4_POLICY`, `reviewReasons`, `gradeAnswerV4`).

## 2. Remaining Genuine Implementation Gaps

1. **Sustained provider HTTP 503 fragility:** Default `V2.1` (`maxAttempts: 2`, `500 ms` delay) lost `8/30 (26.67%)` holdout items to `503 -> 503`. Experimental `V4` (`maxAttempts: 3`, `2s/4s` within `45s`) recovered `12/13` transient 503s across P4 arms (including 3-attempt recovery on `a27`) but still lost `a08` during a ~9s triple-503 burst. Synchronous grading requests cannot survive multi-minute congestion without an async job retry layer.
2. **Severe undergrading without fairness escalation:** Holdout `V2.1` produced `2/22 (9.09%)` severe `4 -> 1` undergrading errors (`q2`, `q3`) and `-0.27273` bias. Default `V2.1` has no contradiction check, no review flag routing, and no mandatory professor approval state; furthermore, synthetic `s4-attack` (`1 -> 0`) showed that two LLM calls agreeing (`0 === 0`) does not guarantee fairness under adversarial suffixes.
3. **Custom / cross-domain rubric gap:** [rubric.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/rubric.ts) reads only `../data/rubric.md` (Q1–Q3). Any unfamiliar question outside `data/rubric.md` silently falls back to `summary-only` (`unfamiliar_question`), which dropped exact agreement from `12/12 (100%)` to `6/12 (50%)` in P4 G2 ablation.
4. **Small internal benchmark & no UI:** Current evidence covers only 30 dev + 30 internal holdout answers from one 60-answer dataset, and there is no professor review / demo interface over the CLI.

## 3. Proposed Bounded Reliability Architecture (`VNext`, Task 3)

Maintain strict separation between **request-level retries inside `gradeAnswer`** and **job-level deferred retries outside `gradeAnswer`**, reusing existing modules (`src/candidate-reliability.ts`, `src/grader.ts`, `src/telemetry.ts`) with zero external infrastructure (no Redis, brokers, or databases):

| Layer | Module & Scope | Policy & Bounds | Responsibility |
|---|---|---|---|
| **Request-level retry** (`gradeAnswer` / `gradeAnswerWithPolicy`) | Inside `src/grader.ts` (`VNext` policy, preserves `(question, answer) => Promise<GradeResult>`) | `maxAttempts: 3`, `attemptTimeoutMs: 20_000`, `totalDeadlineMs: 45_000`, exponential `2s -> 4s` (±10% jitter) for `503`/network; `Retry-After`/`RetryInfo` honored; `2-5s` 429 jitter; `sdkMaxRetries: 0`; never retries `401/403/400/quota_exhausted` or safety refusals | Fast bounded in-request recovery cleanly surfacing real error & partial/unavailable telemetry when exhausted (`score: null` if failed, never silent `0`) |
| **Job-level deferred retry** (`GradingJobRunner`, outside `gradeAnswer`) | New `src/grading-job.ts` + optional local JSON state store (`.scholera-jobs.json` when persisted) | States: `pending -> running -> (completed \| needs_review \| failed)`; max `3` deferred waves (`6` total primary attempts max), cooldowns `[15_000 ms, 45_000 ms]`, max elapsed job window `180_000 ms`, `AbortSignal` cancellation, RPM-aware pacing, idempotency key (`sha256(submissionId, questionId, rubricHash, model)`) preventing duplicate execution | Absorbs multi-second/multi-minute HTTP 503 outages safely out-of-band without inflating synchronous HTTP latency or duplicating submissions; emits `failed` or `needs_review` with `score: null` rather than fabricating marks |

**Verification plan (offline simulated transport only, zero live Gemini stress):** Deterministic fake-clock Vitest suite testing: (1) wave 1 triple-503 exhaustion transitioning to scheduled wave 2 recovery (`completed`), (2) wave 1 permanent `401`/`quota_exhausted` failing immediately (`failed`, 1 SDK call total), (3) duplicate job submission returning existing handle without extra API calls, (4) `AbortSignal` mid-cooldown cancellation releasing cleanly, and (5) global 180s/6-attempt cap exhaustion leaving `score: null` and `status: "failed"` + `needs_review`.

## 4. Proposed Academic Fairness Safeguards (Task 4)

Without hardcoding answer text, IDs, or professor scores, add an opt-in / VNext **criterion-alignment & review layer** while preserving `gradeAnswer`'s `(question, answer) => Promise<GradeResult>` signature (and wrapping review disposition cleanly for assisted-grading consumers):
1. **Complete custom rubric enforcement (`src/rubric.ts`):** Extend `Question` with optional `rubric?: string` (or external rubric registry) validated for `0..4` bands; whenever `resolveRubric(question).source === "summary"`, automatically attach `summary_rubric_only_fallback` review flag so degraded grading never passes silently.
2. **Evidence-based criterion verification & expanded heuristics:** Beyond P4's `full_credit_reports_missing_criteria`, `same_concept_demonstrated_and_missing`, and `explicit_grading_manipulation`, add:
   - `low_score_with_demonstrated_evidence`: flags `score <= 1` when `demonstratedConcepts.length >= 2` (or `score === 0 && demonstratedConcepts.length >= 1`), catching unfair severe under-crediting (`4 -> 1` or `1 -> 0`) without inspecting holdout answers.
   - `adversarial_partial_credit_risk`: any manipulation/delimiter-escape detection triggers mandatory human review even if scores remain unchanged or lowered (`s4-attack` defense).
   - `incomplete_or_operational_failure`: invalid schema, safety refusal, or exhausted retries always route to `needs_review`.
3. **Human approval gate & honest verifier role:** Selective independent verification (`<= 1` verifier call within 45s budget) acts strictly as a disagreement signal (`disagreed` -> `needs_review`), **never an auto-approval stamp when both calls agree** (`s4-attack` proved both calls can share a `1 -> 0` under-crediting error). Final mark publication requires explicit professor approval in Option 2 UI.

## 5. Recommended Implementation Order & Live API Budget

| Stage | Scope | Live Gemini Calls | Gate / Exit Check |
|---|---|---|---|
| **S0 (Done)** | Audit Phase 5 wording, design VNext retry job, fairness safeguards, fresh validation protocol, and dashboard architecture | **0** | Offline docs & plans reviewed clean |
| **S1** | Implement custom rubric support (`src/rubric.ts`), `VNext` request+job retry (`src/grading-job.ts`), fairness triggers (`src/selective-verification.ts`) with full fake-clock tests | **0** | `npm test` + `npm run typecheck` pass (`0` live calls; `gradeAnswer` contract & `baseline.ts` preserved) |
| **S2** | Author & human-review fresh benchmark outside `data/` (`benchmarks/fresh-validation/`), then run frozen single-pass baseline vs `VNext` evaluation | **`<= 48` calls max** (`24` clean + `6` attack? capped `<= 36` primary + `<= 12` verifier, predeclared in protocol) | Job completion `>= 95%`, valid exact `>= 85%`, severe undergrading `< 3%`, `0` unflagged `4->1` drops |
| **S3** | Build lightweight local dashboard + Live Grading Studio (`src/dashboard-server.ts`, `dashboard/`) reading repo artifacts + simulated replay | **0** (optional user-triggered single live studio calls only) | Visual QA, `0` secret leaks, `0` holdout text leaks |
| **S4 (Priority Deliverable)** | Finalize concise one-page `REPORT.md`, `README.md`, and 5-minute demo walkthrough | **0** | Complete, internally consistent submission |

*Prioritization rule:* If remaining assignment time becomes tight, prioritize **S4 (`REPORT.md` + 5-minute demo)** immediately over S1–S3 live expansion; all historical V0–V5 metrics already support a rigorous submission report.

## 6. Blockers and Limitations

- **Upstream shared-tier 503 bursts:** Free/shared Gemini 3.5 Flash-Lite API capacity exhibited multi-second `503 UNAVAILABLE` waves (`50%` first-attempt error rate on V2.1 holdout); deferred job retries mitigate customer drop-offs only if total outage duration fits within job cooldown limits and RPM quotas allow recovery.
- **No external student corpus:** Fresh authored benchmarks validate cross-rubric behavior and edge cases, but remain authored proxies until tested on real unseen classroom submissions.
- **Assignment time/API budget:** Total live validation in S2 must stay strictly `<= 48` calls after human review of labels.

