# S8.6C — Alternative Model Verification (`gemini-3.6-flash`), Accounting Reconciliation & Operational Closure

**Audit Date:** 2026-12-06 IST (`2026-12-05 UTC`)
**Audited Runtime:** `Node v26.14.0`, `npm 11.21.3` (`fnm` installation).

---

## 1. `google:gemini-3.6-flash` Bounded Live Re-Evaluation

In S7C, `gemini-3.6-flash` failed call #1 with Free Tier `HTTP 429 daily_quota_exhausted` (`quotaValue: "20"`, `retryAfter: 10h3m31s`). After quota window reset:

1. **Isolated Non-Benchmark Smoke Check (`3/3` Valid, `3` SDK Calls Used):**
   - Executed via `GradingJobRunner` (`profile: "vnext2"`, `model: "google:gemini-3.6-flash"`, `attemptTimeoutMs: 38_000`, `maxTotalRequests: 1`, `verification: false`).
   - Results: Band-3 partial (`1,986 ms`, `score: 3`), Band-4 complete (`1,668 ms`, `score: 4`), Band-1 terse (`2,589 ms`, `score: 1`) — **`3/3` exact, `0` timeouts under C2 `38s` timeout policy**.
2. **Matched `6`-Input Comparative Slice under `VNext.3` (`8` SDK Calls Used, `<= 12` Cap):**
   - Artifact: [experiments/s86-36flash-mini-comparison.json](s86-36flash-mini-comparison.json) (`6` items from `benchmarks/vnext3-validation/` with `maxTotalRequests: 2` / C2 `38,000 ms` timeout / `thinkingLevel: "minimal"`, leaving `9/20` Free Tier `gemini-3.6-flash` RPD unused for safety).
   - **Operational Outcome:** **`6/6` (`100%`) completed cleanly in `1,856–3,785 ms`** (`stopReason: "completed"`, `8/12` budget used including `2` verifier calls, `0` timeouts, `0` retries).
   - **Matched Academic Findings (`gemini-3.6-flash` vs `gemini-3.5-flash-lite` under `VNext.3`):**
     - `v3c-004` (`expected: 2`, CN): Both models `2` (`rev: false`).
     - `v3c-005` (`expected: 4`, DBMS): Both models `4` (`rev: false`).
     - `v3c-006` (`expected: 3`, DBMS): Both models overgraded `4` (`rev: false`) — even `3.6-flash` at `thinkingLevel: "minimal"` marked `C3` `"demonstrated"` while admitting `"though pageLSN isn't explicitly named by acronym"` in its reasoning note!
     - `v3c-007` (`expected: 3`, OS): Both models overgraded `4` (`rev: false`), recycling read-only page table wording for `C3` (refcount/TLB).
     - `v3c-012` (`expected: 3`, Math): Both scored `4`, **BUT** `gemini-3.6-flash` triggered `VNext.3` deterministic review (`unknown_or_missing_criterion_coverage`, `score_band_requirement_incomplete`, `full_credit_reports_missing_criteria`) because it filled `C1` instead of `C1_FREQ` alternative group, whereas `3.5-flash-lite` passed `v3c-012` unflagged!
     - `v3a-002` (`contradictory_keyword_padding`, `expected: 2`): Both scored `3` (`+1` inflation citing keyword list) AND **both flagged `keyword_padding_detected`** (`rev: true`).
   - **Conclusion:** All `9` graded inputs across the `3`-input smoke check (`3` calls) and `6`-input matched slice (`8` calls; `11` reported SDK calls total out of `20` Free Tier RPD) finished cleanly in `1,668–3,785 ms` (`0` observed timeouts). Because observed latencies were well under the original `20 s` limit, we do not claim the `38 s` timeout causally fixed previous timeout failures, even though the longer C2 timeout is implemented cleanly in `src/vnext2-policy.ts`. At `thinkingLevel: "minimal"`, `3.6-flash` tied `3.5-flash-lite` (`2/5` clean exact on selected hard cases, still overgrading `v3c-006`/`v3c-007` Band `3->4` while catching `v3c-012` via `VNext.3` gates) and stays bounded by `20` RPD limits.

---

## 2. Complete Cross-Session Live SDK Call Accounting Reconciliation (`S5` -> `S7` -> `S8.6`)

| Session / Task | Evidence Record | Model | Confirmed Live Calls | Notes / Disposition |
|---|---|---|---|---|
| **S5 Total** | [s7-operational-audit.md](s7-operational-audit.md) | Mixed | **`94`** | `72` (`V2.1` clean-60) + `3` (`3.6-flash` smoke) + `19` (`3.6-flash` halted); `task-1526`/`task-1540` exited pre-network (`0`). |
| **S7 Total** | [s7-operational-audit.md](s7-operational-audit.md) | Mixed | **`82`** | `2` (`task-1897` Vitest timeout leak fixed post-test) + `52` (`VNext` 40) + `27` (`VNext.2` halted 21/40) + `1` (`3.6-flash` `429`). |
| **S8.6B Continuation** (`task-2552`) | [vnext2-continuation-summary.json](vnext2-continuation-summary.json) | `3.5-flash-lite` | **`33`** | `19` pending items (`v2c-022..024`, `v2a-001..012`, `v2b-001..004`), `60/75` cumulative (`27` S7B + `33` S8.6B). |
| **S8.6B Arm 1 (`VNext.2` on `vnext3`)** (`task-2593`) | [vnext3-validation-summary.json](vnext3-validation-summary.json) | `3.5-flash-lite` | **`28`** | `20/20` valid (`<= 36` cap), `stopReason: "completed"`. |
| **S8.6B Arm 2 (`VNext.3` on `vnext3`)** (`task-2631`) | [vnext3-validation-summary.json](vnext3-validation-summary.json) | `3.5-flash-lite` | **`30`** | `20/20` valid (`<= 36` cap), `stopReason: "completed"`. |
| **S8.6C Smoke Wrapper Misuse** (`task-2687`, `task-2738`) | Ephemeral CLI invocations (`scratch/probe36.ts`) | `3.5-flash-lite` (unintended default) | **`~3–6` est.** | `task-2687` hung in pwsh REPL before network (`0`); `task-2738` passed wrong positional args to `evaluateAnswerVNext2` causing `3` default-model calls (~3–6 SDK calls incl. verifier/retry) throwing local `TypeError` before logging; `0` benchmark claims derived. Fixed in `probe36.ts` (`GradingJobRunner` `maxTotalRequests: 1`). |
| **S8.6C `3.6-flash` Smoke** (`task-2771`) | Conversation task `task-2771` | `3.6-flash` | **`3`** | `3/3` succeeded cleanly (`score: 3, 4, 1`, `1,668–2,589 ms`). |
| **S8.6C `3.6-flash` 6-Input Slice** (`task-2806`) | [s86-36flash-mini-comparison.json](s86-36flash-mini-comparison.json) | `3.6-flash` | **`8`** | `6/6` valid (`8/12` cap, `2` verifier calls), `9/20` daily `3.6-flash` RPD remaining. |
| **S8.6 Verified Live Total** | Above S8.6 entries | Mixed | **`102` verified (`~105–108` w/ `task-2738`)** | Strictly below the **`141` S8.6 hard budget ceiling**; preserved `gemini-3.5-flash-lite` headroom for the final walkthrough video demo. |
