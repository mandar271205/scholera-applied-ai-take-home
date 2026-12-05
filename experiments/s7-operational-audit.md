# S7C — Operational Reliability, Accounting, Deadline & Environment Audit

**Audited Runtime:** `Node v26.14.0`, `npm 11.21.3` (`C:\Users\sawan\AppData\Roaming\fnm\node-versions\v26.14.0\installation`).  
**Dependency Consistency (`C8`):** `package.json` added only `"dashboard": "tsx src/dashboard.ts"`; `package-lock.json` remains bit-for-bit matched to the starter Git blob (checked via `tests/phase1c.test.ts`), and zero unnecessary dependencies were introduced.

---

## 1. S5 Request Accounting Audit (`C5`)

Cross-referencing [results/fresh-live-runs-ledger.json](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/results/fresh-live-runs-ledger.json), [results/fresh-v2.1-clean-only-2026-12-04T19-31-58-500Z-7f08510e/fresh-summary.json](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/results/fresh-v2.1-clean-only-2026-12-04T19-31-58-500Z-7f08510e/fresh-summary.json), [results/fresh-vnext-full-2026-12-04T20-12-42-780Z-2a72d187/fresh-summary.json](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/results/fresh-vnext-full-2026-12-04T20-12-42-780Z-2a72d187/fresh-summary.json), and preserved conversation task logs:

| Task / Ledger Entry | Evidence Status | Confirmed Calls | Cause / Accounting Disposition |
|---|---|---:|---|
| S5 `V2.1` Clean-Only Comparator (`7f08510e`) | Verified in `fresh-summary.json` & ledger | **`72`** | `60` clean inputs + `12` retries on `HTTP 503` |
| S5 `gemini-3.6-flash` (`task-1526`) | Verified `0`-byte log (`task-1526.log`) | **`0`** | Empty PowerShell quote failure before Node/network execution |
| S5 `gemini-3.6-flash` (`task-1540`) | Verified error stack (`task-1540.log`, Node `v25.8.1`) | **`0`** | `MODULE_NOT_FOUND` on `dotenv/lib/main` before API call |
| S5 `gemini-3.6-flash` smoke (`task-1548`) | Verified structured output JSON (`task-1548.log`) | **`3`** | `smoke_complete_band4`, `smoke_partial_band2`, `smoke_adversarial_nonbenchmark` |
| S5 `gemini-3.6-flash` benchmark (`2a72d187`) | Verified in `fresh-summary.json`, `jobs-store.json`, ledger | **`19`** | `8` items executed (`1` verifier, `7` retries, `3` deferred waves); halted on `daily_quota_exhausted` |
| **Total Verified S5 Calls** | Reconciled cleanly without unrecorded gap | **`94 / 100`** | Zero irrecoverable accounting gaps across S5 logs inspected |

### Pre-Invocation Persistence & S7 Session Accounting (`82` New Calls Verified)
Pre-invocation accounting (`onAttemptStart` persists `sdkCallsAttempted` and `requestsUsed` BEFORE `trackedGenerateText` resolves) was verified across:
1. Unintended Vitest leak during [tests/fresh-validation.test.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/tests/fresh-validation.test.ts) timeout before `experimentKey` compatibility fix (`task-1897` -> `results/fresh-vnext-full-2026-12-04T21-44-36-777Z-82113d88/jobs-store.json`): **`2`** confirmed calls (`fvc-001`, interrupted `fvc-002`) captured durably even under test kill.
2. S7B Arm 1 (`VNext`, `8b2ef988`): **`52`** calls (`40/40` valid).
3. S7B Arm 2 (`VNext.2`, `9637ec1f`): **`27`** calls (`21` executed before `daily_quota_exhausted`).
4. S7C Alternative-Model Smoke (`task-1941`, `gemini-3.6-flash`): **`1`** call (`daily_quota_exhausted`, `retryAfter: 10h3m`).
5. **Total New Live SDK Calls in S7:** **`2 + 52 + 27 + 1 = 82`** (within `183` combined authorization ceiling).

---

## 2. Stop-State Reporting Defect Fix (`C4`)

- **Confirmed Historical Defect:** In S5 (`2a72d187`), `src/fresh-eval.ts` unconditionally stamped `budgetExhaustedBeforeRun: true` on skipped items `[8..94]` and evaluated `budgetExhausted: sdkCallsSpent >= hardCapSdkCalls || items.some(i => i.budgetExhaustedBeforeRun)`, falsely emitting `budgetExhausted: true` when `151 / 170` calls remained unspent after `daily_quota_exhausted`.
- **Preservation + Fix:** Preserved raw [experiments/alternative-model-comparison-summary.json](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/experiments/alternative-model-comparison-summary.json) untouched (`budgetExhausted: true`, `remainingSdkCalls: 151` documented in `haltSummary.budgetFlagCaveat`). Fixed [src/fresh-eval.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/fresh-eval.ts) to emit `stopReason` across `completed`, `budget_exhausted`, `authentication_or_permission`, `daily_quota_exhausted`, `consecutive_failures`, `cancelled`, `interrupted_process`, `deadline_exhausted`, and `operational_or_integrity_failure`, mark non-budget trailing items `"unexecuted_stopped"`, and compute `budgetExhausted` strictly from real cap exhaustion (verified live in `9637ec1f`: `stopReason: "daily_quota_exhausted"`, `budgetExhausted: false`, `remainingSdkCalls: 48` + offline tests in [tests/s7c-operational.test.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/tests/s7c-operational.test.ts)).

---

## 3. Deadline & Timer Audit (`C6`: `fvc-003` `180,016 ms` vs `180,000 ms`)

Inspecting [results/fresh-vnext-full-2026-12-04T20-12-42-780Z-2a72d187/jobs-store.json](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/results/fresh-vnext-full-2026-12-04T20-12-42-780Z-2a72d187/jobs-store.json) for `fvc-003` (`gemini-3.6-flash`) confirms:
- Wave 1 consumed `42,189 ms` (`20,010ms` attempt 1 + `2,168ms` backoff + `20,006ms` attempt 2) + `~15,000ms` Wave-1 cooldown (`~57.2s`).
- Wave 2 ended at `99,153 ms` (`20,003ms` + `1,934ms` + `20,006ms`) + `~45,020ms` Wave-2 cooldown (`~144.2s`).
- Wave 3 started with `~35.8s` left; Attempt 1 timed out at `20,018ms` (`~164.2s`), backoff took `1,887ms` (`~166.1s`), and **Attempt 2 received `AbortController` cancellation cleanly after `13,930ms`** right at `180,000ms` (`+16ms` total across 10 `setTimeout` wakes + abort catch unwind).
- **Zero requests started after deadline expiry, no cooldown ran beyond remaining budget, and `6/6` request cap held strictly.** In S7A/S7C, [src/grading-job.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/grading-job.ts) now also separates `gradingElapsedMs` (pre-persistence execution) from `persistenceMs` (atomic rename disk overhead), verified deterministically in [tests/s7c-operational.test.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/tests/s7c-operational.test.ts).

---

## 4. Cost & Telemetry Integrity Audit (`C7`)

- All S5 and S7B runs enforce `completeEstimatedUsd = null` whenever ANY attempt inside a job fails without provider `usageMetadata` (e.g., `HTTP 503` retries on `7f08510e`, `4921a2b0`, `8b2ef988`, `9637ec1f`).
- `observedEstimatedUsd` is explicitly labeled a **partial lower bound across available attempts only** (not proven billing savings): S5 `V2.1` clean `$0.041703` (`$0.30/$2.50`), S5 `VNext` clean `$0.039165`, S7B `VNext` `$0.0249871` (`40` jobs), S7B `VNext.2` `$0.0294316` (`21` jobs, higher due to richer structured JSON output tokens).

