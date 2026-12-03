# Candidate V1 — measured development comparison

Candidate V1 exact agreement increased from **17/30 to 29/30** on the same frozen
development answers: **+40.00 percentage points** and **92.31% relative mismatch
reduction**, `(13 - 1) / 13`. Twelve baseline mismatches corrected, no previously
correct scores regressed, and the only remaining reference disagreement is the
previously disputed a08. This is development improvement after development-guided
implementation, **not independent generalization evidence**.

## Commit, smoke test and run integrity

- Existing baseline-analysis commit: `d138746` (separate from implementation).
- Candidate commit: `e07b076edb51a4f4291f9bdf1438f02ac7f4eb50` —
  `feat: add rubric-grounded Candidate V1 with structured grading`.
- Precommit checks: 165/165 tests, TypeScript and staged diff whitespace passed.
  Only the reviewed 14 Candidate V1 source/test/design files were committed;
  environment files, raw run artifacts and holdout contents were excluded.
- Working tree was clean before the smoke test and evaluation. No push occurred.
- Candidate run: `results/2026-12-03T19-09-47-801Z-bf05142c-d5e5-44a3-a81a-015ec7890c66/`.
- Started 2026-12-04 **00:39:47.805 IST**, completed **00:41:48.426 IST**
  (recorded UTC timestamps 2026-12-03T19:09:47.805Z–19:11:48.426Z).
- Recorded commit matches the candidate commit; **gitDirty=false**, empty gitStatus.
- Exactly one candidate development evaluation was executed; no baseline rerun,
  holdout/all evaluation, automatic full-run repeat, or code/settings changes.
- All 30 unique frozen development IDs have quantitative and diagnostic rows and
  a final summary; no holdout IDs. Labels and answer text match across the runs.
- Configured model: `google:gemini-3.5-flash-lite`; all 30 reported response model
  IDs: `gemini-3.5-flash-lite`. No model mismatch. Node 26.14.0 / npm 11.21.3.
- All 30 candidate replies independently parse as the required assessment schema
  with scores matching stored quantitative rows. No structured-output failure or
  API failure occurred. Usage, cost, overall/per-question metrics, confusion
  matrices and latency summaries were independently reconciled.

Both runs share the same frozen IDs, reference labels, metrics and pricing, plus:

- Dataset fingerprint: `f05a4fac7d7e07e96fd2fe090f6ed481e75f79123ba9d3637ec26a01d6498702`
- Split fingerprint: `4213e1f7a579fe38ef33ae6f0d485019a14530261780977a3ecbf41b24240bb8`

The baseline remains the historical run
`2026-12-03T16-51-26-135Z-eacfb978-1b63-4994-b3c8-05e9107db91a`, recorded on the
dirty starter commit. It was not relabeled as a clean-commit run. Historical
metrics and all four baseline artifacts are unchanged. Candidate provenance
records its actual prompt/schema configuration and all 16 source/package hashes.

### Actual live smoke result

Command: `npm run grade -- q1 "A hash function converts a key into an array index."`
with MODEL explicitly set to google:gemini-3.5-flash-lite. CLI printed score **2**.
The assessment was:

```json
{
  "score": 2,
  "demonstratedConcepts": [
    "Explains that a hash function converts a key into an array index for fast lookup"
  ],
  "missingCriteria": [
    "Fails to explain when and why hash tables get slow, such as collisions, bad hash functions, or full tables",
    "Fails to mention the worst-case time complexity or resizing"
  ],
  "explanation": "The student correctly explains the fast part of the hash table lookup by noting that the hash function converts the key into an index, but completely omits the explanation for when and why it gets slow."
}
```

This agrees with Q1's score-2 criterion: only the fast part is explained. It
confirmed connectivity, remote structured-output compatibility and CLI behavior
before the dataset evaluation. Full safe smoke evidence is stored under
`results/candidate-v1-smoke-20261203T190929.json`; no key is included.

## Complete V0 versus V1 comparison

All selected-answer denominators are 30. Both runs have 30 valid pairs, so
conditional error metrics also use 30. Severe means absolute error >=2.

| Metric | V0 baseline | V1 candidate |
|---|---:|---:|
| Exact agreement | 17/30 (56.67%) | 29/30 (96.67%) |
| Within-one agreement | 28/30 (93.33%) | 29/30 (96.67%) |
| QWK | 0.821958 | 0.919210 |
| MAE | 0.533333 | 0.100000 |
| RMSE | 0.894427 | 0.547723 |
| Severe errors | 2/30 (6.67%) | 1/30 (3.33%) |
| Overgrading versus reference | 11/30 (36.67%) | 1/30 (3.33%) |
| Undergrading versus reference | 2/30 (6.67%) | 0/30 (0%) |
| Signed bias, AI minus professor | +0.40 | +0.10 |
| Valid-score coverage | 30/30 (100%) | 30/30 (100%) |
| Invalid outputs | 0/30 | 0/30 |
| API failures | 0/30 | 0/30 |
| Mean latency | 14,208.80 ms | 4,018.67 ms |
| P50 latency | 9,665.86 ms | 3,823.80 ms |
| P95 latency | 41,122.38 ms | 7,701.74 ms |
| Input tokens | 3,506 | 19,921 |
| Output tokens | 2,269 | 4,319 |
| Reported cached-input tokens | 0 | 0 |
| Reported reasoning tokens | 0 | 0 |
| Total tokens | 5,775 | 24,240 |
| Estimated total Standard paid-tier USD | $0.0067243 | $0.0167738 |
| Estimated USD per selected answer | $0.0002241433 (n=30) | $0.0005591267 (n=30) |
| Estimated USD per valid grade | $0.0002241433 (n=30) | $0.0005591267 (n=30) |

| Question (n=10 each) | Exact V0 -> V1 | QWK V0 -> V1 | Bias V0 -> V1 |
|---|---|---|---|
| Q1 | 8/10 -> 10/10 | 0.949239 -> 1.000000 | +0.20 -> 0.00 |
| Q2 | 4/10 -> 10/10 | 0.854369 -> 1.000000 | +0.20 -> 0.00 |
| Q3 | 5/10 -> 9/10 | 0.704797 -> 0.813278 | +0.80 -> +0.30 |

Cost increased **149.45%**, or **$0.0100495** across the 30 answers (2.4945 times
baseline). Per-selected and per-valid costs increased by the same percentage
because both denominators remain 30. Input tokens increased **468.20%** and
output tokens **90.35%**. Candidate cost reconciles as
`(19921 * 0.30 + 4319 * 2.50) / 1,000,000 = 0.0167738`.

Mean latency decreased **71.72%**, P50 **60.44%**, and P95 **81.27%**. These are
observed differences between two sequential runs at different times, not an
isolated causal effect of structured output, a guaranteed speedup, or evidence
that fewer tokens caused lower latency (tokens actually increased). No thinking,
sampling, retry or timeout setting was changed; the P1 prompt/rubric/schema
changes were bundled. Provider scheduling and stochastic variation are unisolated.

Pricing is the recorded Standard paid-tier estimate, not actual billed/free-tier
expenditure. Output totals already include reasoning; cache reads are zero, so
no cache discount applies. Smoke-test usage/cost is not included in these
30-answer totals. Explicit cache storage and unobservable failed/retry billing
are excluded. SDK calls and completed steps are each 30; HTTP/retry counts remain
unknown, not inferred. Latency percentiles use the existing nearest-rank method.

## Paired score transitions

- **Incorrect V0 -> correct V1: 12** — a05, a07, a09, a16, a20, a25, a27,
  a37, a40, a43, a52, a53.
- **Correct V0 -> incorrect V1: 0** — none.
- **Correct in both: 17** — a01, a12, a13, a15, a18, a22, a23, a24, a32,
  a33, a35, a36, a39, a42, a46, a47, a55.
- **Incorrect against the reference in both: 1** — a08, the disputed label.

All six V0 score-3-to-score-4 cases now score **3**: a05, a25, a37, a40, a52,
a53. This corrects the largest observed category without changing the scores
of the seven reference-4 answers that baseline already matched.

| Case | Professor | V0 | V1 | Observed response evidence |
|---|---:|---:|---:|---|
| a52 | 3 | 4 | 3 | Explanation explicitly says the required access downside is omitted. |
| a16 | 2 | 4 | 2 | Lists absent stack-overflow explanation and progress toward the base case. |
| a09 | 2 | 1 | 2 | Explicitly maps the vague unknown-size reason to rubric band 2. |
| a08 | 1 | 4 | 4 | Identifies all full-credit recursion requirements; discrepancy remains. |

These outputs support improved rubric adherence on these examples. They do not
reveal internal reasoning or isolate which P1 change caused improvement. All
four lower-band overgrades and both undergrades from the Phase 3 taxonomy now
match the unchanged reference. Severe discrepancies decreased 2 -> 1 because
a16 corrected; a08 remains in the official count.

## Every remaining mismatch: a08 only

**Q3; professor 1, V0 4, V1 4; signed error +3, absolute error 3.**

Actual development answer:

> Without a base case nothing ever stops the recursion. Each call waits on the next one, so frames keep piling up on the call stack until there's no room left and the program crashes with a stack overflow. You fix it by adding a condition that returns a value directly without recursing, and by making sure each call moves toward that condition, for example by passing n - 1 or a shorter list.

Candidate explanation:

> The student correctly explains the consequence of lacking a base case (stack overflow due to frames piling up) and provides the complete and correct fix, including the requirement that each call must move closer to the base case.

The structured response reports three demonstrated concepts: growing call-stack
frames/overflow, a returning base case, and progress toward that base case. Its
missingCriteria list is empty. These claims are supported by the actual answer.

Official Q3 rubric line 23 awards 4 for precisely those elements. The score-1
criterion at line 26 describes a vague nontermination statement with no fix,
which does not fit this text. **Primary remaining category: suspected reference-
label inconsistency (1/1 remaining mismatches; 1/30 selected answers).** Confidence
is high that score 4 follows the published rubric; label error is not confirmed
until professor adjudication. The reference score remains 1 in every official
metric, paired transition and confusion matrix. No label changes, exclusions,
adjusted accuracy, or answer-specific exceptions were introduced.

This is not evidence that the grader should be tuned to reproduce the apparent
anomaly, nor proof that no other unseen grading failures exist.

## Remaining weaknesses and P2 recommendations

1. **Repeatability is unknown.** Predeclare a small stratified development repeat
   panel and number of repetitions after authorization. Report score/explanation
   stability and latency variation, including boundary cases and concise complete
   answers. Do not select the best run or reuse holdout for tuning.
2. **Failure-path reliability is not measured by 30 successful calls.** Use
   synthetic 429/5xx, timeout/cancellation and authentication/configuration faults
   to verify bounded candidate-only handling, safe errors and incremental writes.
   Do not retry permanent failures or restart an entire evaluation automatically.
   Any retry policy must account for existing SDK retries and observable cost.
3. **Set deadlines from evidence, not this single fast tail alone.** Candidate
   P95 was 7.70 s, while baseline P95 was 41.12 s; assess repeated candidate tails
   and service requirements before selecting limits that might reject valid slow
   calls. Preserve partial results on cancellation or interruption.
4. **Preserve strict invalid-output handling and null scores.** Test malformed,
   truncated and refused replies as distinct from API failures. Zero observed
   structured failures supports compatibility in this sample, not universal
   reliability. Do not silently coerce malformed scores or invent missing usage.
5. **Review feedback consistency separately from score agreement.** For example,
   a52's missingCriteria entry says “Mentions the downside of no fast access by
   index,” which can be read as the name of a missing requirement but is ambiguous
   in isolation. Its explanation clearly states the omission and its score is
   correct; this is not a score regression. Add focused feedback-consistency
   checks before treating every generated explanation as authoritative.
6. **Escalate a08 for professor review.** Preserve the original benchmark label
   and measured comparison until an explicit adjudication decision; do not
   implement a production answer-ID exception.

No P2/P3/P4 changes were implemented. Cost optimization or model changes are
separate future experiments, not part of this evaluation. Live adversarial
robustness and independent generalization remain untested; holdout remains unused.

## Saved evidence and limitations

`candidate-v1-development-summary.json` contains exact metrics, per-question
breakdowns, paired ID groups, targeted cases, original/candidate provenance,
pricing, token denominators and SHA-256 hashes of all eight run artifacts. Full
raw diagnostic files remain in gitignored results/. The new summary and this
analysis are intentionally **uncommitted pending review**.

This is one tuned-development comparison, 30 examples across three questions,
one generation per example per version and one professor reference. Both runs
report the same model ID, but no immutable provider backend revision is attested.
The baseline's dirty-state provenance remains a limitation; candidate was run
from a clean committed implementation. No holdout evaluation, baseline rerun,
automatic candidate rerun, source/data/dependency modification during evaluation,
push, or result commit occurred.
