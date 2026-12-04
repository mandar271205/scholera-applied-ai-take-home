# Phase 4 P3 — Cost, Latency, and Determinism Experiment Protocol

## 1. Objective and Starting Baseline (`candidate-v2.1`)

Starting from verified **Candidate V2.1** (`4d7d041`, `google:gemini-3.5-flash-lite`):
- 30-answer development accuracy: **28/30 (93.33%) exact**, **29/30 (96.67%) within-one**, **QWK 0.91228**, **1/30 severe error (`a08`)**, **100% coverage (30/30)**, **0 invalid outputs**, **0 unresolved API failures**.
- Latency & throughput (`--pacing-ms 4500`): **4,685 ms** mean, **3,226 ms** P50, **10,211 ms** P95, **180,429 ms** total wall clock (**9.98 grades/min**).
- Tokens & cost (30 dev items): **19,921 input tokens** (~664/answer) and **4,167 output tokens** (~139/answer, max 169 in V2.1 / 206 in V1), **0 reasoning tokens**, **0 cached input tokens**; **$0.0136077** complete cost (25/30) and **$0.0163938** observed partial+complete cost (30/30) at Google AI Studio Standard pricing ($0.30/1M input, $2.50/1M output, $0.03/1M cached input).

Because output tokens cost **8.33x more per token than input tokens** ($2.50 vs $0.30 per 1M) and output token count drives decoding latency, P3 targets:
1. Sampling determinism (`temperature: 0`) to eliminate stochastic band flips (such as `a53` shifting from `3` in V1 to `4` in V2.1).
2. Trusted policy compaction (`COMPACT_GRADING_POLICY`) to trim system prompt overhead while preserving every full official rubric criterion, non-verbatim tolerance rule, and prompt-injection defense.
3. Concise structured-output guidance, conservative output token capping (`maxOutputTokens: 320`), and explicit `thinkingLevel: "minimal"` to cut output token generation and tail latency without JSON truncation.

## 2. Frozen 12-Answer Development Optimization Panel

Panel manifest: [p3-optimization-panel.json](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/experiments/p3-optimization-panel.json) (`version: p3-optimization-panel-v1`).

Deterministic blind selection rule from the frozen 30-answer development split (never inspecting holdout or prior predicted scores):
1. Keep all 6 items from `experiments/repeatability-panel.json` (`a05`, `a09`, `a12`, `a15`, `a16`, `a25`).
2. Add 1 score-`0` answer per question using the lexicographically smallest development ID in `(questionId, professorScore = 0)`: `a55` (`q1`), `a32` (`q2`), `a33` (`q3`).
3. Add 1 underrepresented non-zero band per question using the lexicographically smallest development ID in the missing `(questionId, score)` cell so every score `0..4` appears at least twice: `a01` (`q1`, score `4`), `a27` (`q2`, score `1`), `a37` (`q3`, score `3`).

Resulting distribution (12 answers total):
- By question: `q1`: 4 (`a01, a15, a25, a55`), `q2`: 4 (`a05, a09, a27, a32`), `q3`: 4 (`a12, a16, a33, a37`).
- By score: `0`: 3, `1`: 2, `2`: 2, `3`: 3, `4`: 2.
- Explicit exclusions: `a08` (`q3`, score `1`, known disputed label) and `a53` (`q1`, score `3`, observed `3 -> 4` flip between V1 and V2.1) were not selected by this rule (`(q3, 1)` was not targeted and `a25 < a53` in `(q1, 3)`). Both remain evaluated in full on the 30-answer development run.

## 3. Experimental Arms and Single-Variable Contrasts

All panel runs execute sequentially via `npm run eval -- --mode candidate --subset development --panel experiments/p3-optimization-panel.json --pricing experiments/pricing.json --pacing-ms 4500 --variant <profile>` on `google:gemini-3.5-flash-lite`:

| Run | Profile (`--variant`) | Variable Changed vs Previous | Expected Effect |
|---|---|---|---|
| 1 | `v2.1` | Contemporary V2.1 control | Baseline under identical live conditions |
| 2 | `temp0` | `temperature: 0` | Removes sampling jitter; tests score stability |
| 3 | `compact` | `COMPACT_GRADING_POLICY` (~38% shorter policy prose, all rubric & injection safeguards kept) | Reduces input tokens (~120-160/call) cleanly |
| 4 | `concise` | `COMPACT_CONCISE_GRADING_POLICY` + `maxOutputTokens: 320` + `thinkingLevel: "minimal"` | Reduces output tokens (8.33x weight) and decode latency |
| 5 | `standard-concise` | Full `GRADING_POLICY` + concise suffix + `temperature: 0` + `maxOutputTokens: 320` + `thinkingLevel: "minimal"` | Preserves full V1/V2.1 boundary wording after observing `compact` 0/1 flips on `a27`/`a55` while testing output-token savings |

### Alternative Model Pre-Check (Task G)

Official Google AI Studio docs (`ai.google.dev/gemini-api/docs/models` and `pricing`) and `@ai-sdk/google@4.0.128` were checked:
- `google:gemini-2.5-flash`: deprecated and auto-routed to `gemini-3.5-flash-lite`.
- `google:gemini-2.5-flash-lite`: documented as legacy restricted access (`$0.10` input / `$0.40` output).
- `google:gemini-3.1-flash-lite-preview`: listed in `@ai-sdk/google` and priced at `$0.25` input / `$1.50` output / `$0.025` cached input. A single smoke test (`MODEL=google:gemini-3.1-flash-lite-preview npm run grade -- q1 ...`) failed within ~10s with `CandidateTimeoutError: Candidate grading attempt budget exhausted` after two retryable attempts. Per protocol, alternative-model panel spending was halted and the blocker recorded rather than retrying or guessing behavior.

## 4. Promotion Gates and Stopping Rules

1. Budget cap: at most 5 panel runs of 12 items (`<= 60` calls) plus 1 full 30-answer development evaluation of the frozen V3 winner (`<= 90` total evaluation invocations).
2. A variant is eligible for V3 promotion only if it preserves or improves quality on the 12-item panel (zero avoidable errors, zero invalid/truncated outputs, no missed rubric bands) AND delivers measurable cost, latency, or determinism improvement over contemporary `v2.1`.
3. Full 30-answer V3 development evaluation acceptance gates: `exact >= 28/30 (93.33%)`, `coverage = 100% (30/30)`, `severeErrors <= 1/30`, `invalidOutputs = 0`, `unresolvedApiFailures = 0`. If V3 fails these gates, retain `candidate-v2.1` as the recommended production candidate.
4. Matched-ID analysis separates first-attempt (`sdkCalls === 1`) tokens/latency/cost from retried items so HTTP 503 retries do not confound token or cost deltas.

