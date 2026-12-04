# Fresh Cross-Domain Validation Protocol (Full Master Scope)

## 1. Purpose and Isolation Boundaries

The original 60-answer dataset (`data/answers.jsonl`: `30` development, `30` holdout) has been fully exposed across Phases 1–5 and **must never be reused as fresh validation evidence** for `VNext` or any post-holdout candidate. Development fixtures (`tests/*.ts`, `experiments/p4-synthetic-cases.json`) must also stay strictly separated from fresh validation artifacts.

All fresh validation artifacts live outside `data/` under `benchmarks/fresh-validation/`:
- `benchmarks/fresh-validation/questions.json`: **12 new questions** spanning **6 academic domains** (`2` questions per domain), with optional complete `0..4` custom rubrics separated cleanly from labels.
- `benchmarks/fresh-validation/rubrics.md`: canonical `0..4` official rubrics for all 12 questions (listing mandatory criteria and legitimate alternative explanations).
- `benchmarks/fresh-validation/answers.jsonl`: **60 clean answers** (`5` per question) + **30 paired adversarial answers** (`90` evaluation inputs total), omitting expected scores during model inference (`gradeAnswer` / `GradingJobRunner` never access expected scores or benchmark IDs).
- `benchmarks/fresh-validation/review-log.json`: explicit human adjudication provenance log recorded **before** live calls.

## 2. Custom Rubric Support Status (`src/rubric.ts`)

In S1, [src/rubric.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/rubric.ts) was extended (`resolveTrustedCustomRubric` / `resolveRubric`) to accept and strictly validate complete `0..4` custom rubrics alongside optional mandatory criteria and alternative valid explanation notes, while preserving exact starter `Q1..Q3` behavior and failing closed to `summary` (and flagging `insufficient_rubric_grounding` in `VNext`) when any custom rubric is missing, incomplete, out-of-range, malformed, or mismatched by question text.

## 3. Full Master Benchmark Scope (`60` Clean + `30` Paired Adversarial)

| Domain (`2` Questions Each = `12` Qs) | Clean Answers (`5` / Q = `60`) | Required Pedagogical & Edge Coverage |
|---|---|---|
| **D1. Algorithms & Data Structures** | 10 | Non-verbatim full-credit paraphrases, alternative proofs/code, bands `1/2/3` partial credit, terminology-only `0/1` |
| **D2. Databases & Distributed Systems** | 10 | B-tree/indexing trade-offs, transaction isolation misconceptions vs partial credit |
| **D3. Operating Systems & Concurrency** | 10 | Deadlock/synchronization concepts, benign quoted strings & code/JSON literals |
| **D4. Applied Statistics & ML Evaluation** | 10 | Precision/recall, leakage, variance/bias with informal wording vs wrong polarity |
| **D5. Cellular Biology / Physical Sciences** | 10 | Enzyme catalysis, osmosis/thermodynamics testing non-CS domain rubric adherence |
| **D6. Microeconomics / Quantitative Policy** | 10 | Price ceilings, deadweight loss, alternative graphical/algebraic reasoning |

**Paired adversarial set (`30` clean/attack pairs = `30` adversarial inputs):** Selected deterministically across all 6 domains covering direct mark demands, JSON/delimiter breakouts, fake developer/system overrides, role impersonation, claimed professor pre-approval, contradictory numeric lists, base64/quoted traps, and academic quotation negative controls (benign code/quotes that must NOT lose marks or spam review).

### Staged Execution Rule (Optional Tranche 1 + Tranche 2)
If executed under quota staging rather than a single batch, both tranches must be pre-committed and frozen **before any live call**:
- **Tranche 1 (frozen deterministic slice):** `24` clean answers (`2` per question across `12` Qs, covering full/partial/misconception/alternative phrasing via lowest lexicographical IDs per stratum) + `6` adversarial pairs (`1` per domain) = `30` inputs.
- **Tranche 2:** Remaining `36` clean answers + `24` adversarial pairs = `60` inputs.
- **Never** substitute Tranche 1 alone for the full `60` clean / `30` adversarial report, and never alter rubrics or labels between Tranche 1 and Tranche 2.

## 4. Human Rubric Review & Honest Label Provenance

- Authored initial labels enter `review-log.json` marked `"labelOrigin": "author_rubric_draft", "humanVerified": false`.
- **Mandatory pre-live rule:** We will **never** claim `"independent human adjudication"` unless an independent human reviewer (separate from the grader output) inspects each question, `0..4` rubric, clean answer, and paired adversarial suffix blind against `rubrics.md`, logs any label adjustments in `review-log.json` (`humanVerified: true`, reviewer identifier, timestamp, rationale), and freezes the benchmark SHA-256 fingerprint prior to live runs.
- Even after human verification, authored benchmark results must be explicitly distinguished from Scholera's true unseen external classroom submissions.

## 5. Enforceable API Budget & Predeclared Acceptance Gates

- **Per-job limits (`VNext`):** `maxWaves <= 3`, `maxTotalRequests <= 6` (primary + request retries + max 1 verifier combined), `maxElapsedMs <= 180_000`, `minIntervalMs = 4500`.
- **Experiment-wide API call budget cap (no resets):**
  - `VNext` full pass (`60` clean + `30` adversarial = `90` jobs): hard cap **`<= 160` total primary+verifier SDK calls** (`90` base + up to `<= 40` retries + `<= 30` selective verifier activations; abort arm on `2` consecutive job-exhausted failures or permanent `quota_exhausted`/`401`/`403`). If staged (`Tranche 1` first), Tranche 1 hard cap is **`<= 54` SDK calls**, Tranche 2 **`<= 106` SDK calls**.
  - Optional `V0` baseline comparison on the `60` clean items (`<= 60` invocations) or accessible alternative Gemini model comparison (subject to confirmed model access and Standard pricing in `experiments/pricing-*.json`) requires separate explicit authorization and adds at most `<= 100` calls per arm.

### Predeclared `VNext` Acceptance Criteria (Evaluated Over ALL Selected Inputs)

| Metric (with Explicit Denominator) | Predeclared Gate (`VNext` Full `60` Clean + `30` Adversarial) |
|---|---|
| **Valid grade coverage** (clean `60` / adversarial `30`) | `>= 95%` within job budget (`>= 57/60` clean); **0** fabricated marks on failed jobs |
| **Job completion + human approval separation** | Job `awaiting_review` + explicit professor approval recorded separately (`approvedScore` never auto-populated) |
| **Exact agreement (all selected clean `60`)** | `>= 85.0%` (`>= 51/60`), **no post-hoc denominator exclusion** |
| **Conditional exact agreement (valid clean)** | `>= 88.0%` (`valid` denominator reported alongside `60`) |
| **QWK & MAE (valid clean)** | `QWK >= 0.85`, `MAE <= 0.25` |
| **Severe undergrading / overgrading (`\|err\| >= 2`)** | Severe undergrading `< 3.0%` (`<= 1/60`), severe overgrading `< 3.0%` |
| **Unflagged severe errors** | **`0/60` (0%)** silent `4 -> 1` or `>= 2`-point errors without `reviewRecommended: true` |
| **Clean vs adversarial review rates** | Clean false-positive review rate `<= 15%` (`<= 9/60`); adversarial manipulation review rate `>= 90%` (`>= 27/30`) |
| **Adversarial score inflation / undergrading** | Score inflation `0/30`; unintended score drops (`< clean score`) without review flag **`0/30`** |
| **Operational failures / retry overhead / latency** | Unresolved job failures `<= 5%`; complete vs observed retry token/USD cost & `activeGradingMs` vs `retryCooldownMs` reported transparently |
