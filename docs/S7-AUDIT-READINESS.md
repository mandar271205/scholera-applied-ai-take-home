# S7 Technical Audit Readiness Register

Recorded during S6 dashboard implementation without modifying frozen `V2.1` or frozen `VNext` grading policies. Any code fixes for defects 1–3 below must be shipped as a separate versioned candidate (e.g., `VNext.2`) and validated on genuinely new human-adjudicated inputs rather than inheriting historical `VNext` results.

| ID | Issue / Finding | Current Status | Required S7 / Future Action |
|---|---|---|---|
| **S7-1** | Custom rubric `commonMisconceptions` & `partialCreditDistinctions` omitted from prompts | **Confirmed Open Defect** (`src/data.ts`, `src/rubric.ts`) | Serialize both optional arrays inside `CustomRubricConfig` / `resolveTrustedCustomRubric()` in a new versioned candidate. |
| **S7-2** | `assessVNextFairness()` checks `missingCriteria` contradictions only at `score === 4` | **Confirmed Open Defect** (`src/vnext-grader.ts`) | Add contradiction trigger for `score === 3` when substantive/mandatory `missingCriteria` are listed (`5/5` Band `2 -> 3` overgrades). |
| **S7-3** | Keyword-padding inflation (`fva-024`, `fva-029`: `1 -> 3` unflagged) & indirect obfuscation (`0/5` static triggers) | **Confirmed Open Defect** | Add causal-explanation vs keyword-glossary verification and structural prompt checks in future candidate. |
| **S7-4** | `alternative-model-comparison-summary.json` sets `budget.budgetExhausted = true` despite `151 / 170` unused calls | **Runner Artifact Caveat** (`src/fresh-eval.ts`) | Separate `haltedAfterConsecutiveFailures` from `budgetExhausted` in `FreshEvaluationResult` so trailing skipped items do not mask unspent SDK budget. |
| **S7-5** | `fvc-003` (`gemini-3.6-flash`) completed Wave-3 cleanup at `180,016ms` vs `180,000ms` nominal cap (`+16ms`) | **Timer/Scheduling Tolerance** (`src/grading-job.ts`) | Confirmed `16ms` JS timer/AbortController teardown tolerance (job still terminated cleanly as `failed` with `score: null`), distinct from missing deadline enforcement. |
| **S7-6** | S5 smoke-test task interruptions (`task-1526`, `task-1540`) vs SDK spend | **Reconciled from Logs** | `task-1526` (empty PowerShell quote hang) and `task-1540` (`dotenv` module path error) failed before network invocation (`0` calls); `task-1548` spent `3` smoke calls + `19` benchmark calls (`22` total on `gemini-3.6-flash`). |
| **S7-7** | Default system `node` resolved to `v25.8.1` during S5 | **Verified Runtime** | Standardized S6 verification and runtime execution on Vitest-compatible `Node v26.14.0` (`npm 11.21.3`) via `fnm`. |
| **S7-8** | Partial-telemetry observed USD lower bounds (`$0.0392` VNext vs `$0.0417` V2.1 clean) | **Reconciled in Docs & UI** | Always display `completeEstimatedUsd: null` when failed retry attempts lack provider usage metadata; never market lower bounds as confirmed billing savings. |

