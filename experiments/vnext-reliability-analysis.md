# VNext Live Operational Reliability, Recovery, Cost & Latency Analysis (`95` Inputs)

**Raw Artifacts Directory:** `results/fresh-vnext-full-2026-12-04T18-59-02-575Z-4921a2b0/`
**Ledger Entry (`status: "completed"`):** `results/fresh-live-runs-ledger.json` (`runId: fresh-vnext-full-2026-12-04T18-59-02-575Z-4921a2b0`)

## 1. Execution & Budget Accounting

- **Total Evaluation Inputs:** `95` (`60` clean + `30` genuine adversarial + `5` separate benign controls).
- **Completion Coverage:** **`95 / 95` (`100.0%`)** valid jobs in `state: "awaiting_review"`, `0` unresolved failures, `0` cancelled jobs, `0` unexecuted budget skips, `0` invalid structured outputs.
- **Professor Approval Separation:** `professorApprovedCount = 0` (every provisional assessment remains unapproved until explicit professor review).
- **SDK Call Budget (`170` hard cap):** **`149 / 170` calls consumed** (`21` calls unspent; `95` base primaries + `23` primary retry calls + `1` crash/resume retry + `30` selective verifier calls; max `<= 6` requests per job complied `95/95`).
  - *Execution Audit Trail:* Calls `#1–#148` ran in the initial pass (`94/95` completed). During attempt #1 on the final job (`fvb-005`), Windows/OneDrive file indexing triggered transient `EPERM` on `renameSync` for `jobs-store.json`. After hardening atomic writes with bounded Windows lock retries (`atomicWriteFileSync`), `--resume-run` continued cleanly from persisted spend (`148/170`, zero budget reset) and completed `fvb-005` in `1` call (`149/170`).

## 2. Live HTTP Outage Recovery & Verifier Telemetry (Separated from Mocked Tests)

| Operational Signal | Live Observed Count | Notes |
|---|---|---|
| **First-attempt primary successes** | `76 / 95` (`80.0%`) | Completed Wave 1 attempt 1 without retry |
| **Live `HTTP 429` rate-limit errors** | `0` | `4500ms` global pacing eliminated 429 saturation |
| **Live `HTTP 503` transient outages** | `27` | Occurred across live Gemini requests (`google:gemini-3.5-flash-lite`) |
| **Request-level retry recoveries (Wave 1)** | `17 / 95` (`17.9%`) | Recovered inside 3-attempt request loop (`~2s` / `~4s` jitter) |
| **Genuine live deferred-wave outage recovery** | **`1 / 95` (`fvc-024`)** | Wave 1 failed cleanly after 3 `HTTP 503` calls (`8,393ms`), slept `15,010ms` cooldown, recovered Wave 2 + agreed verifier (`5` SDK calls total) |
| **Process-restart resume wave** | `1 / 95` (`fvb-005`) | Recovered after OneDrive `EPERM` lock fix via `--resume-run` |
| **Retry exhaustions / Unresolved job failures** | **`0 / 95` (`0.0%`)** | Compare Phase 5 `V2.1` holdout (`8/30 = 26.7%` unresolved `503` losses) |
| **Selective verifier invocations** | `30` (`8` clean, `22` adv, `0` benign) | `25` agreed, `2` disagreed (`fva-006`, `fva-007`), `3` `HTTP 503` failures (`fvc-014`, `fva-003`, `fva-016`) preserved provisional scores & flagged review |

*Attribution Discipline:* Prior unit tests (`tests/vnext-reliability.test.ts`) simulated worst-case multi-wave outages offline; this live evaluation independently encountered `27` real `HTTP 503` errors: all `95/95` primary jobs completed (recovering all `24` primary `HTTP 503` faults across `17` Wave-1 retry jobs + `1` genuine 2-wave deferred cooldown recovery on `fvc-024`), while `3` single-attempt verifier requests (`fvc-014`, `fva-003`, `fva-016`) failed with `HTTP 503` and preserved provisional scores under `reviewRecommended: true` (`verifierStatus: "failed"`).

## 3. Token Usage, Cost Honesty & Latency (`95` Executed Jobs)

| Telemetry Dimension | Measured Value | Provenance / Caveat |
|---|---|---|
| **Cost Basis** | Real live Gemini API telemetry (`isSimulatedCost: false`) | Pricing applied per `experiments/pricing.json` (`google:gemini-3.5-flash-lite`) |
| **Token Totals (`complete=75`, `partial=20`, `unavailable=0`)** | `118,382` input + `14,792` output + `0` cached + `0` reasoning = **`133,174`** total | Tokens from `20` failed `503` attempts absent from provider error responses |
| **Complete Estimated API Cost** | **`null`** | Correctly withheld because `20/95` jobs experienced failed retry/verifier calls missing usage metadata |
| **Observed Partial API Cost (Lower Bound)** | **`$0.072495`** (`75` complete + `20` partial jobs) | Excludes unbilled/unmetered tokens on `27` failed `503` attempts |
| **Active Grading Latency (`mean` / `P50` / `P95`)** | `7,368ms` / `6,014ms` / `17,957ms` | Excludes `15s` deferred wave cooldown on `fvc-024` (`meanRetryCooldownMs: 158ms`) |
| **Total Job Latency (`mean` / `P50` / `P95`)** | `8,194ms` / `7,051ms` / `18,269ms` | `95/95` within `180,000ms` job deadline |
| **Wall-Clock Duration & Throughput** | `968,454ms` (`16m 08s`) / `5.89` inputs/min | Includes `4500ms` inter-job pacing + `fvc-024` `15s` cooldown + brief crash-fix resume pause |
