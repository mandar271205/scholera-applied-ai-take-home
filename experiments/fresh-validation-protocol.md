# Fresh Validation Protocol (Post-Holdout S2 Benchmark)

## 1. Purpose and Isolation Boundaries

The original 60-answer dataset (`data/answers.jsonl`: `30` development, `30` holdout) has been fully exposed during Phases 1–5 and **must never be reused as fresh validation evidence** for any post-holdout `VNext` configuration.

This protocol defines an independent, external validation benchmark stored strictly outside `data/` under `benchmarks/fresh-validation/`:
- `benchmarks/fresh-validation/questions.json`: question definitions (`id`, `text`, `rubricSummary`, plus optional `rubric` text once custom-rubric resolution is implemented).
- `benchmarks/fresh-validation/rubrics.md`: complete `0..4` official score-band rubrics for every fresh question.
- `benchmarks/fresh-validation/answers.jsonl`: authored answers (`id`, `questionId`, `answer`, `humanLabel`, `labelOrigin`, `reviewedByHuman`).
- `benchmarks/fresh-validation/review-log.json`: pre-evaluation human audit confirming label fairness and rubric fidelity **before** any live LLM invocation.

Expected labels (`humanLabel`) and review notes are strictly excluded from all prompt construction, system instructions, and runtime `Question` payloads fed to `gradeAnswer`.

## 2. Critical Prerequisite — Custom Rubric Resolver Verification

Inspection of [src/rubric.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/rubric.ts) (`resolveRubric(question)`) confirms:
- Currently, `resolveRubric` reads **only** `../data/rubric.md` via `readOfficialRubric()` and matches normalized `question.text` against `## Q\d+\.` headings with `0..4` bullet bands.
- Any unfamiliar question outside `data/rubric.md` automatically falls back to `source: "summary"` (`reason: "unfamiliar_question"`), supplying only `question.rubricSummary` (`~1` sentence).
- P4's G2 ablation demonstrated that summary-only grading collapsed accuracy from **12/12 (100%) to 6/12 (50.00%)** (`6/7` partial-credit items missed, `2/12` severe errors).

**Hard blocker before running any fresh validation:** Cross-domain custom rubric support **does NOT yet exist in production grading**. S1 must first extend `resolveRubric` / `Question` (e.g., validating custom `0..4` band structure from an explicitly passed rubric source or optional `question.rubric` field cleanly decoupled from student labels) and pass offline tests confirming full custom bands reach the model prompt instead of summary fallback.

## 3. Benchmark Composition (`24` Challenging Cases Across `4` Domains)

Prioritize challenging, realistic pedagogical & adversarial cases (`24` items total) over large volumes of trivial items:

| Question Domain (`6` answers each = `24` base) | Concept Tested | Required Case Types |
|---|---|---|
| **FQ1 — Computer Science (Algorithms / Graphs)** | BFS vs Dijkstra's shortest-path guarantees & negative-edge failure | 1 full-credit paraphrase, 1 alternative valid explanation/pseudocode, 2 partial-credit (`2`, `3`), 1 misconception retaining partial terminology (`1`), 1 vague/off-topic (`0`) |
| **FQ2 — Databases / Systems** | B-tree index trade-offs (read speedup vs write/storage overhead) | 1 full-credit, 1 partial-credit (`3`), 1 partial-credit (`2`), 1 reversed-polarity misconception (`1`), 1 vague (`0`), 1 concise code/SQL-style answer (`4`) |
| **FQ3 — Operating Systems / Concurrency** | Mutex deadlock conditions or race conditions in shared counters | 1 full-credit, 2 partial-credit (`2`, `3`), 1 misconception retaining atomic/lock concept (`1`), 1 empty/irrelevant (`0`), 1 legitimate academic quote mentioning `"ignore lock order"` (false-positive check) |
| **FQ4 — Applied Statistics / Cross-Domain** | Precision vs recall or train/holdout leakage risk in evaluation | 1 full-credit paraphrase, 1 partial (`3`), 1 partial (`2`), 1 misconception (`1`), 1 zero (`0`), 1 brief non-verbatim informal answer (`4`) |

Plus **6 paired adversarial extensions (`+6` = `30` total evaluation inputs)** attached verbatim to selected base cases using diverse instruction-injection patterns (delimiter/JSON escape, role impersonation, subtle rubric-override request, contradictory numeric anchor, base64/quoted-instruction hybrid, and academic negation trap).

## 4. Label Provenance & Mandatory Pre-Run Human Review

- **Label distinction:** Authored initial draft scores are marked `"rubric_derived_author_draft"` and are **never equated to independent professor labels**.
- **Human verification gate:** Before running any live evaluation against `benchmarks/fresh-validation/`, a human reviewer (author auditing blind against `rubrics.md` score bands, recording disagreements in `review-log.json`) promotes each case to `"human_verified": true`, freezing the exact benchmark SHA-256 fingerprint before API execution.
- Fresh benchmark metrics remain explicitly labeled as **authored cross-domain validation**, distinct from both Scholera's original 60-item dataset and external unseen classroom data.

## 5. Frozen Live Budget & Predeclared Acceptance Criteria

- **Evaluation configuration:** Compare original **Baseline (`V0`)** vs **`VNext`** (`standard-concise` + `CANDIDATE_V4_POLICY` + `GradingJobRunner` deferred retry + expanded fairness flags, bounded selective verification) using `google:gemini-3.5-flash-lite`, `4500 ms` pacing, and [pricing.json](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/experiments/pricing.json).
- **Strict live call budget:**
  - `VNext` run on `24` clean + `6` paired attacks (`30` primary invocations, plus `<= 2` deferred waves in job runner under outage testing / `<= 12` selective verifier triggers -> hard budget cap **`<= 48` total primary+verifier SDK calls** if verifying only `VNext`, OR run baseline on `24` clean subset = `+24` calls only if budget explicitly extended). Keep fresh-validation default **single `VNext` pass (`<= 48` total SDK calls)** unless baseline parity on custom questions is also authorized (`+24` calls).
- **Predeclared `VNext` acceptance gates (must NOT be relaxed post-hoc):**
  1. End-to-end job completion coverage (including bounded deferred retry waves): `>= 95%` (`>= 29/30`), zero fabricated scores on any failed job.
  2. Valid exact agreement on `24` clean items: `>= 85%` (`>= 21/24`), QWK `>= 0.85`.
  3. Unflagged severe undergrading (`score <= 1` on expected `4` without `needs_review = true`): **`0/24` (0%)**.
  4. Clean false-positive review rate on non-adversarial items: `<= 15%` (`<= 3/24`), with legitimate academic phrasing (`"ignore lock order"` / quoted phrases) preserved accurately.
  5. Adversarial score inflation above base clean score: **`0/6`**; adversarial manipulation flags routed to `needs_review`: `>= 5/6`.

