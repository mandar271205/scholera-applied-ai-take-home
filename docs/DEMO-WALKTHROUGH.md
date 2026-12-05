# Five-Minute Live Demo Walkthrough

Matches Scholera's exact requested five-minute sequence using the interactive dashboard (`npm run dashboard` → `http://127.0.0.1:4173`) alongside terminal checks and live repo code. Target duration: **<= 5:00** in one continuous take.

---

## Pre-Recording Setup (Before Hitting Record)

1. Activate Node `v26.14.0` and ensure `.env` contains `GOOGLE_GENERATIVE_AI_API_KEY` and `MODEL=google:gemini-3.5-flash-lite`.
2. Start the local dashboard in Terminal 1:
   ```bash
   npm run dashboard
   ```
3. Open `http://127.0.0.1:4173` in Simple View (Light Mode), and keep Terminal 2 open in the repo root for CLI + `git diff`.

---

## Script & Cue Sheet

### `0:00 – 0:30` | Where It Started (Original Baseline Agreement, Cost & Latency)
- **Screen:** Dashboard Section `1. Project Overview` → click `6. Evaluation & Results` (`2. Original Professor Holdout` / `1. Original Development` tabs).
- **Show:** Original starter prompt (`src/baseline.ts`: `rubricSummary` + regex first-digit extraction) on `google:gemini-3.5-flash-lite`.
- **Speaking Points:**
  - On the deterministic 30-dev / 30-holdout split, the original baseline matched the professor on **`17/30 (56.67%)`** development answers and only **`14/30 (46.67%)`** untouched holdout answers (`QWK 0.6404`, `MAE 0.7667`).
  - Baseline complete holdout cost was **`$0.006999`** total (**`$0.000233` per grade**), averaging **`6,942 ms`** on holdout (`P50 6,770 ms`, `P95 17,434 ms`; dev mean `14,209 ms` due to unlogged SDK backoff).

### `0:30 – 2:00` | What Went Wrong (3 Real Failures & Underlying Causes)
- **Screen:** Dashboard Section `2. Problem Investigation` (click through tabs `1`–`3` showing verbatim dev mismatch cards + root causes).
- **Speaking Points (Real Development Examples):**
  1. **Omitted Full-Credit Boundary (`a05`, Q2, Prof `3 -> AI 4`):** Student explains pointer changes vs array index-0 shifting, omitting random-access downside. Because `src/baseline.ts` omitted official score-band text, Gemini gave full credit (even printing `"Score: 4/5"`, ignoring the `0–4` scale).
  2. **Lower-Band Partial Credit Inflation (`a16`, Q3, Prof `2 -> AI 4`):** Answer reads only *"infinite recursion. need base case"*. Without stack-overflow mechanics or progress-toward-base-case, Gemini filled in missing reasoning from pretraining and jumped `+2` points.
  3. **Withheld Rubric Partial Credit (`a09`, Q2, Prof `2 -> AI 1`):** *"when you dont know how many elements there will be"* literally matches Q2 band `2` in `data/rubric.md`, yet the baseline docked it to `1` for lacking `O(1)` insertion details. *(Briefly note `a08` had an apparent noisy reference label and was intentionally not tuned around.)*

### `2:00 – 3:00` | What We Changed & Untouched Holdout Numbers
- **Screen:** Dashboard Section `3. Our Solution` briefly, then `6. Evaluation & Results` (`2. Original Professor Holdout` tab).
- **Speaking Points:**
  - In frozen `V2.1` (`src/rubric.ts`, `src/candidate-policy.ts`, `src/assessment.ts`): resolve the full official `0–4` rubric, isolate untrusted student text as JSON inside a separate user message, and enforce a strict schema returning `null` instead of guessing `0`.
  - Development agreement rose from `17/30` to **`28/30 (93.33%)`**.
  - On the **untouched holdout (`30` items)**: conditional accuracy on valid responses rose to **`18/22 (81.82%)`** vs `11/22 (50.00%)` matched baseline, and valid MAE dropped **`0.7667 -> 0.3636`**.
  - However, overall holdout exactness was **`18/30 (60.00%)` vs `14/30 (46.67%)`** (`McNemar p = 0.3877`, not significant) because `V2.1`'s 2-attempt/`500 ms` policy lost **`8/30 (26.67%)`** to sustained `503` outages, and **`2/22`** full-credit answers fell `4 -> 1`. Cost also rose **`2.37x`** (`$0.000526`/complete item) with total holdout spend unknown due to failed-attempt telemetry gaps.

### `3:00 – 3:45` | Actual Live Grading on a Newly Authored Answer
- **Screen:** Dashboard Section `4. Live Grading Studio` (or Terminal 2 `npm run grade -- q1 "..."`) → Section `5. Professor Review Studio`.
- **Action:**
  1. In **Live Grading Studio**, select Question `q1` (Hash Tables) with **VNext** (or `VNext.2` / `VNext.3`), type an original answer missing collisions (e.g., *"A hash table maps keys to indices via a hash function in O(1) average time."*), and click **Submit VNext Grading Job (Live)** (or run `npm run grade -- q1 "A hash table maps keys via a hash function in O(1) time."` in Terminal 2).
  2. Point out structured `demonstratedConcepts`, `missingCriteria` (`collisions`), provisional `0–4` draft mark, and how it enters **Professor Review Studio** (`awaiting_review`, `approvedScore: null`) until an instructor explicitly approves or corrects it.

### `3:45 – 4:30` | Genuine AI-Generated Coding Mistake & How It Was Caught
- **Screen:** Terminal 2 running:
  ```bash
  git diff 3b132e9 4d7d041 -- src/candidate-reliability.ts
  ```
- **Speaking Points:**
  - When implementing V2 reliability (`3b132e9`), AI-generated `isHardQuotaExhausted()` treated HTTP `429` payloads containing *"exceeded your current quota"* as permanent daily quota exhaustion (`retryable: false`).
  - During the V2 live dev run (`2e3d2ae`), **five `429` answers failed cleanly at `127–259 ms`**, yet items immediately before and after (`a53`, `a55`, and all 6 Panel-2 calls) succeeded—proving Gemini emits *"exceeded your current quota"* even for **temporary per-minute RPM spikes**.
  - Commit `4d7d041` replaced that string check with structured `QuotaFailure` `quotaId` / `limit: 0` classification (`classifyGoogle429Quota`) + `RetryInfo`/jittered `2–5s` backoff, restoring **`30/30` (`100%`)** dev coverage in `V2.1`.

### `4:30 – 5:00` | Final Deployment Recommendation
- **Screen:** Dashboard Section `10. Deployment Decision`.
- **Speaking Points:**
  - **No autonomous turn-on tomorrow:** `26.67%` holdout `503` drops under `V2.1`, `2/22` severe `4 -> 1` undergrading errors, and synthetic keyword-padding vulnerabilities (`+2` inflation on `VNext`) prove autonomous grade posting is unsafe.
  - **Path forward:** `VNext`'s multi-wave queue (`95/95` synthetic survival through `24` primary `503`s) plus mandatory Professor Review shows a viable **human-in-the-loop drafting prototype**, ready for external piloting (`>= 200` instructor-verified answers) once paired with paid Tier-1 quota headroom and single-partial Band-3 review tightening.
