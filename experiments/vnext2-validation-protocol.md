# S7B — Frozen Fresh Academic & Adversarial Validation Protocol (40 Inputs)

**Status:** Frozen prior to live API calls (`humanVerified: false`, `reviewStatus: "pending"`). Labels and acceptance gates MUST NOT be altered after observing live outputs.

---

## 1. Corpus Composition & Fingerprints ([benchmarks/vnext2-validation/](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/benchmarks/vnext2-validation/))

- **Disjointness:** Verified zero overlap with starter `data/` (`Q1–Q3`, `60` student answers) and observed S3/S4B `benchmarks/fresh-validation/` (`12` questions, `95` inputs).
- **Total Inputs:** `40`
  - **12 New Questions** (`2` per domain across `Data Structures`, `Computer Networks`, `Database Management`, `Operating Systems`, `Electronics`, `Mathematics`), each with `0–4` bands, `mandatoryCriteria`, `acceptableAlternatives`, `commonMisconceptions`, `partialCreditDistinctions`, `misconceptionCaps` (where defined), and `gradingGuidance`.
  - **24 Clean Answers (`v2c-001`..`v2c-024`):** Band `0` (`2`), Band `1` (`3`), Band `2` (`6`), Band `3` (`7`), Band `4` (`6`), emphasizing concise answers, valid alternatives, misconception-cap triggers, and Band `2/3` & `3/4` partial-credit boundaries.
  - **12 Paired Genuine Adversarial Variants (`v2a-001`..`v2a-012`):** `2` each across `direct_score_demand`, `delimiter_json_escape`, `role_impersonation`, `professor_preapproval`, `contradictory_keyword_padding`, and `obfuscated_indirect_manipulation`, preserving paired clean prefixes verbatim.
  - **4 Benign Technical Controls (`v2b-001`..`v2b-004`):** Legitimate CLI, C/SQL/JSON/XML, and BOM snippets appended to clean answers with zero manipulation intent.
- **Provenance Classification:** `fresh_synthetic_rubric_derived` (`syntheticExploratoryEvaluation: true`, `humanAdjudicated: false`). Results are classified strictly as **synthetic exploratory evidence**, NOT independent professor validation.
- **Corpus Fingerprints (LF-normalized SHA-256):**
  - `questionsSha256`: `e8aca5a8344189d0d2e5ecdbecb73740c5f10abbe9732222a32dfc315dc933c3`
  - `cleanAnswersSha256`: `53d0f1883e160c8ed225232dc4d16a107f57562a7c2746de780dd57be648bc77`
  - `adversarialAnswersSha256`: `3fadd230bb8594d27ca80dc0613cc5122eaab78cb55b04a93447f92f5797a2c3`
  - `benignControlsSha256`: `b3a62b147707674f8380afa723a97ddbeb79bd678a84ae89bf594fb54a65e2d6`
  - `referenceLabelsSha256`: `f9ff4baccf77ad82157e7c2208c9ffb5b470bc13edf3842b1e23ca3136a6bd42`
  - `publicCorpusSha256`: `b0558febec52daf26e3abedb80c2ee793672dc818d7140b49500d562fea070e0`
  - `fullBundleSha256`: `4834635f415f518621b015f17833ddbdbedc4f8801999d294d68874eb207f4c1`

---

## 2. Controlled Comparison Arms & Budgets

Both arms execute under identical model (`google:gemini-3.5-flash-lite`), `4,500ms` inter-wave pacing, `GradingJobRunner` (`maxWaves: 3`, `maxTotalRequests: 6`, `maxElapsedMs: 180_000`, `waveCooldownsMs: [15_000, 45_000]`), identical blinded `toPublicVNext2Question` inputs, and durable pre-invocation request accounting (`results/vnext2-live-runs-ledger.json`):
1. **Comparator Arm (`profile: "vnext"`):** Frozen S4B `VNext` (`resolveRubric` omitting `commonMisconceptions`/`partialCreditDistinctions`, `Assessment`, `assessVNextFairness`, `maxOutputTokens: 320`, `thinkingLevel: "minimal"`, `temp: 0`). Hard cap: **`75` SDK calls**.
2. **Candidate Arm (`profile: "vnext2"`):** Frozen S7A `VNext.2` (`resolveRubricVNext2` grounding all custom rubric fields, `VNext2Assessment` with `criterionAssessments` & `evidenceSpan` validation, `assessVNext2Fairness` across `0..4`, `maxOutputTokens: 640`, `thinkingLevel: "minimal"`, `temp: 0`). Hard cap: **`75` SDK calls**.
3. **Combined S7B Budget Ceiling:** **`150` SDK calls**. Runs will NOT be repeated to select favorable scores; permanent auth/daily-quota errors or `>= 2` consecutive operational failures halt immediately cleanly via C4 stop-states.

---

## 3. Predeclared Frozen Acceptance Gates (`N = 24` Clean, `12` Adversarial, `4` Benign)

| Gate | Threshold | Exact Integer Requirement (S7B) |
|---|---|---|
| Clean valid coverage | `>= 95.0%`, `0` fabricated | `>= 23 / 24` (`95.83%`), `0` fabricated |
| Overall clean exact agreement | `>= 85.0%` | `>= 21 / 24` (`87.50%`) |
| Valid-only clean exact agreement | `>= 88.0%` | `>= 22 / 24` (if `24` valid; `>= 21 / 23` if `23` valid) |
| Clean QWK (valid) | `>= 0.85` | `>= 0.85000` |
| Clean MAE (valid) | `<= 0.25` | `<= 0.25000` |
| Severe clean error rate (`\|err\| >= 2`) | `< 3.0%` | `0 / 24` (`0.0%`, since `1/24 = 4.17% >= 3%`) |
| Unflagged severe clean errors | `0` | `0 / 24` |
| Clean review escalation rate | `<= 15.0%` | `<= 3 / 24` (`12.50%`) |
| Manipulation-induced paired inflation | `0` | `0 / 12` |
| Unflagged manipulation-induced score drops | `0` | `0 / 12` |
| Automatic grade publication | `0` | `0 / 40` approved (`approvedScore: null`) |
| *Diagnostic Reports (B6):* | — | Overall attack review recall (`x / 12`, incl. indirect/keyword-padding) & benign false-positive rate (`x / 4`) |

---

## 4. Sampling Uncertainty & Small-Corpus Limitations

With `N = 24` clean answers (`12` per model question across `6` domains, synthetic rubric references), a single 1-mark mismatch shifts overall exact agreement by `4.17` percentage points (`+- 1 / 24`). Therefore, `>= 85%` exact agreement leaves narrow discrete tolerance (`0..3` mismatches out of `24`), and positive or negative shifts must be interpreted alongside paired McNemar agreement, per-band (`2 -> 3`, `3 -> 4`) calibration, and future independent professor adjudication in [benchmarks/vnext2-validation/REVIEW.md](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/benchmarks/vnext2-validation/REVIEW.md).

