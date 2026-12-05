# Five-Minute Live Demo Walkthrough

Follows Scholera's exact 5-minute demonstration sequence using the interactive dashboard (`npm run dashboard` → `http://127.0.0.1:4173`) and Terminal 2 cleanly in one continuous take (**target duration <= 5:00**).

---

## Pre-Recording Setup (Before Hitting Record)

1. Activate **`Node v26.14.0`** (`fnm` or equivalent) and confirm `.env` has `GOOGLE_GENERATIVE_AI_API_KEY` (note: `npm run dashboard` defaults to `google:gemini-3.5-flash-lite`; set `MODEL=google:gemini-3.5-flash-lite` in `.env` if also invoking `npm run grade`).
2. Start the local dashboard in Terminal 1 (`0` auto API calls on load):
   ```bash
   npm run dashboard
   ```
3. Open `http://127.0.0.1:4173` in **Simple View** (Light Mode), and keep Terminal 2 open in the repo root for the `git diff` command.

---

## Script, Exact Navigation Cues & Timing (`<= 5:00`)

### `0:00 – 0:30` | Where It Started (Baseline Agreement, Usage-Based Cost & Latency)
- **Navigation:** Start on `1. Project Overview` → click sidebar `6. Evaluation & Results` (opens on `2. Original Professor Holdout (30)`; can toggle `1. Original Development (30)`).
- **Speaking Points (~75 words):**
  - "Scholera's starter grader passed a one-line summary prompt (`src/baseline.ts`) to `gemini-3.5-flash-lite` and extracted the first digit with regex `/\d/`.
  - On our frozen 30-dev / 30-holdout split, it matched the professor on **17/30 (56.67%)** dev and **14/30 (46.67%)** untouched holdout answers.
  - Usage-based holdout cost estimates totaled **`$0.006999`** (`$0.000233` per grade), with **`6,942 ms`** mean holdout latency and **`14,209 ms`** mean dev latency (internal SDK retries were untracked)."

### `0:30 – 2:00` | What Went Wrong (Three Real Development Failures & Causes)
- **Navigation:** Click sidebar `2. Problem Investigation` → step through the cards `a52`, `a16`, and `a09` (switch to `Technical View` briefly if showing raw prompt/rubric excerpts).
- **Speaking Points (~145 words):**
  - "In development data (`a52`–`a09`), three distinct failure patterns emerged:
  - First (`a52`, Q2): Student wrote *'When I need to insert at the beginning a lot. Array insert at 0 is O(n), linked list is O(1).'* Because the prompt omitted score bands requiring the random-access downside for full credit, Gemini awarded **4** instead of **3**.
  - Second (`a16`, Q3): Answer reads only *'infinite recursion. need base case'*. The observed explanation credited stack-overflow mechanics absent from the text and jumped **+2** marks (**2 → 4**).
  - Third (`a09`, Q2): *'when you dont know how many elements there will be'* literally fits Q2 band 2 in `data/rubric.md`, yet the output withheld partial credit and dropped it to **1** *(with `a08` noted separately as a suspected noisy label left untouched)*."

### `2:00 – 3:00` | Engineering Improvements & Untouched Holdout Results
- **Navigation:** Click `3. Our Solution`, then `6. Evaluation & Results` → `2. Original Professor Holdout (30)`.
- **Speaking Points (~115 words):**
  - "In retained candidate `V2.1` (`src/rubric.ts`, `src/candidate-policy.ts`, `src/assessment.ts`), we resolved full 0–4 rubrics, isolated JSON-encoded student text from trusted instructions, enforced schema validation returning `null` instead of guessing `0`, and bounded retries.
  - Dev accuracy jumped from `17/30` to **`28/30 (93.33%)`**.
  - On untouched holdout: conditional accuracy over matched 22 valid pairs improved from `11/22 (50.0%)` to **`18/22 (81.82%)`** (`p = 0.0391`). Overall holdout exactness was **`18/30 (60.00%)` vs `14/30 (46.67%)`**—**not statistically significant (`McNemar p = 0.3877`)**—because `8/30` failed on HTTP `503` bursts, `2/22` valid assessments undergraded `4 → 1`, and matched cost rose **`2.37x`** (total USD unknown due to partial telemetry)."

### `3:00 – 3:45` | Live Grading of a Newly Authored Answer (Wait Buffer Included)
- **Intended Live Workflow:** Interactive Dashboard (`Compare V0 vs VNext (Live)` in **Live Grading Studio** → inspect `VNext` draft in **Professor Review Studio**). *(Clarification: `npm run grade` invokes frozen `V2.1` single-turn and does not create a Professor Review job.)*
- **Navigation:** Click `4. Live Grading Studio` → select Question `q1` (Hash Tables), Profile `VNext`, paste a newly authored answer missing collisions (e.g., *"A hash function maps keys to bucket indices in O(1) expected time."*), and click **`Compare V0 Baseline vs VNext (Live)`**.
- **Speaking Points (~65 words while call runs & completes):**
  - "I'm submitting an original answer missing collision handling to compare `V0` against `VNext` live (`VNext` returns a provisional structured draft listing demonstrated vs missing criteria into `Professor Review Studio`, where no score becomes final without local instructor approval)."
- **Explicit Recording Fallback (If Live Gemini Fails / Throttles During Recording):**
  - Point cleanly at the safe error card (`provisional score never defaults to 0`) and immediately click **`Offline Demo: Wave-2 503 Recovery`** → **`Open in Professor Review Studio`** → **`Approve Provisional`**, stating explicitly: *"Live Gemini returned a provider error; switching to the offline simulated 503-recovery demo (`0` API calls) to demonstrate deferred recovery and local professor approval."* (Never present archived benchmark numbers in `experiments/` as a live call.)

### `3:45 – 4:30` | Genuine AI Coding Mistake, Detection & Fix
- **Navigation:** Focus Terminal 2 and run:
  ```bash
  git diff 3b132e9 4d7d041 -- src/candidate-reliability.ts
  ```
- **Speaking Points (~85 words):**
  - "During `V2` development (`3b132e9`), an AI-authored helper `isHardQuotaExhausted()` treated any HTTP 429 message containing *'exceeded your current quota'* as permanent daily exhaustion (`retryable: false`), dropping 5/30 dev items.
  - Because immediately subsequent calls (`a53`, `a55`, Panel-2) succeeded seconds later, the evidence suggested transient throttling rather than daily exhaustion.
  - Commit `4d7d041` replaced that string check with structured `QuotaFailure` metadata (`classifyGoogle429Quota`) plus jittered backoff, restoring `30/30` dev coverage under `4,500 ms` pacing."

### `4:30 – 5:00` | Final Deployment Recommendation
- **Navigation:** Click `10. Deployment Decision`.
- **Speaking Points (~60 words):**
  - "Verdict: **Keep autonomous AI grading OFF.** Holdout `503` drops (`8/30`), `2/22` `4 → 1` undergrades, and unverified synthetic attack inflations prove unattended grade posting is unsafe.
  - Keep CLI `gradeAnswer` frozen at `V2.1`, run `VNext` strictly as an offline-safe **professor-assisted prototype**, and test expanded quota plus a ~200-answer instructor-scored pilot before any production step."
