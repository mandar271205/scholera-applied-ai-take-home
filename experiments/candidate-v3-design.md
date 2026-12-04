# Candidate V3 Design — Frozen Cost, Latency, and Determinism Optimization

## 1. Selection Summary

Candidate V3 freezes the **`standard-concise`** configuration (`version: candidate-v3`, `profile: standard-concise`) selected from five controlled 12-answer P3 panel experiments (`cbcf589` + Run 5):

| Parameter | Candidate V2.1 (Base) | Candidate V3 (Frozen) | Rationale |
|---|---|---|---|
| Model | `google:gemini-3.5-flash-lite` | `google:gemini-3.5-flash-lite` | Alt-model smoke test (`google:gemini-3.1-flash-lite-preview`) failed in ~10s (`CandidateTimeoutError` across 2 attempts); `2.5-flash` deprecated; `2.5-flash-lite` legacy-restricted |
| Policy text | Full `GRADING_POLICY` | Full `GRADING_POLICY` + concise field guidance (`CONCISE_GRADING_POLICY`) | Retains 100% of V1/V2.1 partial-credit & zero-credit boundary wording; avoids `compact` 0/1 flips seen on `a27` and `a55` |
| Sampling | SDK default (`temperature: undefined`) | `temperature: 0` | Eliminates stochastic score flips without changing prompt tokens |
| Output token cap | Unbounded (`undefined`) | `maxOutputTokens: 320` | Bounds decode length cleanly (2.69x above panel max 119 tokens; 1.55x above historical V1 max 206 tokens) with 0 truncations |
| Thinking control | SDK default (`reasoningTokens: 0` observed) | Explicit `providerOptions.google.thinkingConfig.thinkingLevel: "minimal"` | Locks minimal thinking explicitly so cost/latency remain protected across SDK updates |
| Reliability & retry wrapper | V2.1 bounded retry policy (`maxAttempts: 2`, `attemptTimeoutMs: 20_000`, `totalDeadlineMs: 45_000`) | Same V2.1 policy + attempt-loop guard fix | Fixes `attempt === maxAttempts` catch check so final retryable failure throws the real HTTP/timeout error immediately with `backoffSource: "none"` |
| Structured schema & contract | `Assessment` schema (`score: 0..4`, `demonstratedConcepts`, `missingCriteria`, `explanation`) and `gradeAnswer(q, a)` | Unchanged | Zero breaking contract or downstream consumer changes |

## 2. Why `standard-concise` Was Chosen Over `compact` and `concise`

1. **`compact` failed quality preservation on the panel (10/12 vs 12/12):** Removing nuanced wording on misconception partial credit (`a27: 1 -> 0`) and bare terminology (`a55: 0 -> 1`) introduced two avoidable boundary errors while saving only input tokens ($0.30/1M).
2. **`concise` (`compact-concise`) scored 12/12 on the panel, but inherited `compact`'s risky policy edits** for only ~$0.000033/answer in extra input savings over `standard-concise`.
3. **`standard-concise` (Candidate V3) outperformed every arm simultaneously on safety, output tokens, and latency:**
   - **12/12 (100.00%) exact accuracy**, **0 retries**, **100% first-attempt coverage** on the 12-item panel.
   - **Lowest output tokens across all 5 arms** (`1,173` total, `700` on the 7 matched first-attempt items = **-33.1% vs `v2.1`** and **-29.1% vs `temp0`**), driving the bulk of dollar savings because output tokens cost 8.33x input tokens ($2.50 vs $0.30 per 1M).
   - **Lowest median (`1,842 ms`) and P95 (`8,486 ms`) latency** across all 5 arms (`3,577 ms` mean vs `5,519 ms` for contemporary `v2.1`).
   - **-17.2% overall cost** (`$0.0054387` vs `$0.0065666` for `v2.1`) and **-19.6% matched first-attempt cost** (`$0.0032479` vs `$0.0040373`).
