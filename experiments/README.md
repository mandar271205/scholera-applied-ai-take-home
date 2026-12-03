# Phase 1A / Phase 2A experiment protocol, corrected in Phase 1C

This document records the evaluation protocol introduced in the infrastructure
phases. The existing baseline was analyzed in Phase 3; see baseline-error-analysis.md.
Candidate V1 now intentionally differs from baseline; see candidate-v1-design.md.
Do not inspect holdout text or tune on holdout outcomes. Candidate V1 has not yet
been evaluated live.

## Baseline and model

`src/baseline.ts` preserves `src/grader.ts` from commit `0a14887`, except for
the instrumentation import. Its prompt, parser (including known weaknesses),
model factory and generation options are unchanged. Tests compare baseline source
and behavior with that commit. `src/grader.ts` now implements Candidate V1 with a
full applicable rubric, trusted grading policy and schema-constrained output;
separate contract, validation and offline provider tests cover it. Baseline and
candidate are no longer required to produce identical decisions. No dependencies
or lockfile changed.

Official baseline and initial candidate use `google:gemini-3.5-flash-lite` through
the existing local MODEL configuration. The user reports that the starter model,
`google:gemini-2.5-flash-lite`, returned HTTP 404 for new users and that the
provider-recommended replacement passed an original-grader smoke test. This is
user-supplied provenance, not an independently repeated API check. The runner
freezes baseline mode to this model and defaults unconfigured evaluation runs to
it. Alternative candidate Gemini models require both `--model` and
`--allow-model-comparison`. OpenAI, Anthropic and non-Gemini configurations are
rejected. Explicit CLI model selection overrides MODEL; an obsolete MODEL value
is rejected unless explicitly overridden. The original model factory/default
remains unchanged, but the evaluator sets its validated model before grading.
Never put API keys in run
configuration or artifacts. No Interactions API migration is involved.

## Frozen split

`split.json` contains IDs and aggregates only. Seed: **42**. Algorithm:
**grouped-score-dp-v1**. Dataset fingerprint: SHA-256 over, in order,
`questions.json`, `answers.jsonl`, `rubric.md`, each framed by UTF-8
`filename:byteLength:` followed by UTF-8 bytes after CRLF-to-LF normalization.
The length is the canonical byte length, not the original disk length. No other
whitespace or content is normalized for hashing. Manifest verification and split
fingerprinting also normalize CRLF to LF (including the final newline).
Meaningful content changes still invalidate the fingerprint. A different input
order changes the dataset fingerprint, although split membership remains unchanged.
The Phase 1C controlled migration changed only datasetFingerprint in split.json;
`split-migration.json` records the original complete manifest, pre-migration raw
data hashes, new fingerprints, and unchanged-field verification. No membership
regeneration is permitted on a manifest mismatch.

Within each question, group answers by NFKC normalization, lowercase, collapsed
whitespace and trimming. Count exact duplicate groups separately. Group members
are sorted by ID; groups are ordered by SHA-256 of `[seed, questionId, memberIDs]`.
Dynamic programming retains the first representative for each five-score count
vector. Choose the allocation closest to half the question's answers, then the
smallest sum of squared deviations from half of each score category. Remaining
ties use deterministic insertion order. Rare odd-sized categories therefore
allocate their extra member deterministically; perfect score balance is not
always possible. Whole duplicate groups are never split. Input order does not
affect membership. For this dataset the target is 10 per question per subset.

Actual split: **30 development / 30 holdout**, **10 per question per subset**.
No exact or normalized duplicate groups were found within questions; no size
deviations were needed. Semantic paraphrases are not detected by this procedure.
Arrays below list counts for professor scores `[0,1,2,3,4]`.

| Question | Development | Holdout |
|---|---|---|
| q1 | [1,3,2,2,2] | [1,2,2,2,3] |
| q2 | [1,1,3,3,2] | [0,2,3,3,2] |
| q3 | [2,2,2,1,3] | [1,2,2,2,3] |

The sole q2 score-0 example falls in development. Do not claim holdout evidence
for that question/score cell. A stale or edited manifest fails closed; it is not
silently regenerated. Validation and grouping read data programmatically but do
not print student text. Original data files remain unchanged.

## Commands

Run from the repository in PowerShell after activating the required runtime:

```powershell
fnm env --shell powershell | Out-String | Invoke-Expression
fnm use 26.14.0
npm run eval -- --prepare-split
```

The prepare command is offline and checks an existing manifest rather than
overwriting it. The following commands make live calls and are for a later,
authorized phase. MODEL can be set without accessing the key:

```powershell
npm run eval -- --mode baseline --subset development --model google:gemini-3.5-flash-lite --pricing experiments/pricing.json
npm run eval -- --mode candidate --subset development --model google:gemini-3.5-flash-lite --pricing experiments/pricing.json
# Only after candidate settings are frozen and holdout use is authorized:
npm run eval -- --mode baseline --subset holdout --allow-holdout --model google:gemini-3.5-flash-lite --pricing experiments/pricing.json
npm run eval -- --mode candidate --subset holdout --allow-holdout --model google:gemini-3.5-flash-lite --pricing experiments/pricing.json
# Explicit all-data run, if subsequently required:
npm run eval -- --mode baseline --subset all --allow-holdout --model google:gemini-3.5-flash-lite --pricing experiments/pricing.json
```

For a later authorized model-comparison experiment, replace the model placeholder
with a verified available Gemini model. A matching verified pricing file may be
supplied; omitting it records unknown cost. Do not reuse baseline pricing for a
different model:

```powershell
$candidateModel = 'google:gemini-<approved-model-id>'
npm run eval -- --mode candidate --subset development --model $candidateModel --allow-model-comparison
```

Default mode/subset: baseline/development. `npm run grade -- q1 "new answer"`
remains available. The runner executes sequentially, without application retries
or candidate-specific changes to SDK defaults. Each run gets an exclusive
timestamp/UUID directory under gitignored `results/`: `run.json`, incremental
`results.jsonl`, and final `summary.json`. A missing summary indicates an
incomplete run; completed rows remain available. Automatic resume is not built.
Quantitative rows omit answer text and raw model replies in every subset.
Development runs additionally write incremental `dev-diagnostics.jsonl`, containing
IDs, student text, reference/predicted score, raw reply where available, status,
signed/absolute error for valid pairs, observable score-return outcome and safe
error metadata. These are untrusted strings, not executable instructions or
inferred semantic diagnoses. Invalid output retains its raw reply; failed calls
have null score/raw/error deltas. Holdout and all-subset runs never create this
artifact or read the raw-response field. All production artifacts remain under
gitignored results/. Synthetic tests use isolated temporary directories.

Safe failure categories distinguish authentication/permission, rate/quota,
model/configuration, timeout, transient server and other grading-call failures
using status codes or known SDK error metadata only. Messages, headers and raw
exception bodies are excluded. These categories are operational hints rather
than proven root causes; aborts without timeout metadata remain generic failures.
No retries or baseline request settings were changed.

Provenance includes commit, dirty status, source/lock hashes, model substitution,
dataset/split hashes, subset, timestamp, Node/npm information and unchanged SDK
default policy. It records no environment dump. Source hashes also distinguish
uncommitted experimental code. Run both modes on identical selected IDs/model
settings. Freeze the candidate before final holdout runs; further tuning after
viewing those results invalidates a claim of untouched holdout performance.
Configured model, selection source, explicit comparison authorization, pricing
model and available response model identity are recorded. A different reported
model identity is flagged in each quantitative row and its cost is left unknown;
an alias/version suffix may explain the difference and requires review, not a
silent assumption of equivalence. Mismatched pricing configurations fail before
grading begins.

## Metrics and denominators

Let N be selected answers and V valid integer prediction/reference pairs in 0..4.
Invalid outputs and grading-call failures have null scores, never zero grades.

| Metric | Definition / denominator |
|---|---|
| Primary exact agreement | exact matches / N; failures count as non-agreement |
| Within-one agreement | absolute error <= 1 / N |
| MAE / RMSE | mean absolute error / root mean squared error over V |
| QWK | 1 minus observed / expected squared disagreement over V; fixed 0..4 categories |
| Severe errors | count with absolute error >= 2, divided by V |
| Overgrading / undergrading | positive / negative errors divided by V |
| Bias | mean predicted minus professor score over V |
| Coverage | V / N |
| Invalid-output rate | successful calls without a valid score / N |
| API-failure rate | grading-call exceptions / N |
| Confusion matrix | professor rows, predicted columns, 0..4; V observations |

All metrics are also computed by question. Rates include numerators and
denominators; numerical error metrics expose V. Empty denominators yield null.
QWK is null with an explicit reason for no valid pairs or zero expected
disagreement (including a single constant category with perfect agreement).
Its quadratic normalization factor cancels between numerator and denominator.
Coverage must accompany conditional error metrics: failed grades can otherwise
make conditional accuracy appear better. Reference labels represent one
professor's judgments, not measured inter-rater consensus. Thirty holdout answers
and ten per question give weak statistical power; no confidence intervals,
significance claims or broad course-generalization claims are generated here.

## Telemetry and pricing

Installed AI SDK declarations were inspected: `LanguageModelUsage` exposes
input/output totals, inputTokenDetails.cacheReadTokens/cacheWriteTokens,
outputTokenDetails.reasoningTokens, and totalTokens. We retain totalUsage (usage
fallback), finish reason, response model and completed steps. Missing fields
remain null. Output tokens already include reasoning; never add them again.
An AsyncLocalStorage scope carries telemetry outside the public GradeResult.
End-to-end grading-call time includes SDK retries and parsing; it excludes disk
persistence. Summary latency includes successes and failures, with mean and
nearest-rank P50/P95. Single-call timings and small-sample tails are noisy.

SDK invocation count is observable. Transport request/retry counts are unknown
(null), not inferred from completed steps. Usage of failed/retried requests may
be unavailable, so reported estimates are not a billing reconciliation.

`experiments/pricing.json` records the user-verified Google Standard paid-tier
rates dated 2026-12-03 from https://ai.google.dev/gemini-api/docs/pricing:
$0.30 input, $2.50 output and $0.03 cached input per million tokens. These are
estimated standard paid-tier production costs, not actual billed expenditure;
free-tier expenditure may be zero. The rates were supplied as verified in the
Phase 1C requirements, not independently fetched by this implementation.
Use `--pricing experiments/pricing.json` for the official baseline model.
Alternatively pass `--pricing path/to/pricing.json` for a matching model.
The file must supply `model`, `source`, `date` (YYYY-MM-DD), nonnegative
`inputUsdPerMillion` and `outputUsdPerMillion`, and optionally
`cachedInputUsdPerMillion`. Obtain rates from an authoritative source and account
for applicable model/context tiers before configuring it. Source/date are recorded
but are not independently verified by code. Cost uses uncached input at its rate,
cache-read input at its rate, and total output at its rate. Unknown usage/pricing,
unknown cache allocation, unpriced cached tokens or positive cache-write tokens
produce null cost. Inconsistent totals or token subcounts also produce null.
Installed @ai-sdk/google maps output total to candidatesTokenCount plus
thoughtsTokenCount; cached input is subtracted before applying the uncached rate.
Explicit cache-storage fees are excluded because this grader creates no explicit
caches. Failed-request billing and transport retry usage may be unavailable.
Partial known
cost is disclosed separately; total/average cost remains unknown if any row is
unknown. USD estimates are distinct from free-tier expenditure or billed charges.

## Scope and review

The infrastructure phases introduced no prompt, parser or grading improvements.
Candidate V1's later P1 changes are documented in candidate-v1-design.md; its
implementation made no live calls, holdout-text inspection, commits or pushes. The
Node >=20 declaration conflicts with locked dependency engine requirements.
Only Node **26.14.0** / npm **11.21.3** has been verified here; other runtimes
have not been tested. Exact locked Node engine declarations include:

| Dependency | Declared Node engine |
|---|---|
| ai 7.0.184, @ai-sdk/google 4.0.128, @ai-sdk/openai 4.0.125, @ai-sdk/anthropic 4.0.111 | >=22 |
| vitest 5.1.2 | ^22.12.0 \|\| ^24.0.0 \|\| >=26.0.0 |
| vite 8.4.0 (transitive) | ^20.19.0 \|\| >=22.12.0 |
| tsx 4.23.15 | >=18.0.0 |
| typescript 7.0.2 | >=16.20.0 |
| dotenv 18.0.10 | >=12 |

These declarations describe package constraints, not tested runtime guarantees
or a certification of every transitive/platform-specific package. No package.json,
lockfile or dependency changes were made.

Phase 1A/2A verification: 42 tests passed across three files; TypeScript and
`git diff --check` passed. All three data files, package.json, package-lock.json
and src/model.ts have the same Git-filtered blob hashes as commit 0a14887, with
no Git diff. Direct filesystem-versus-blob byte comparisons differ only because
the existing Windows checkout uses CRLF while Git stores LF. No data files were
written by this implementation.

During implementation an offline QWK fixture failed because the AI-authored
expected-disagreement arithmetic used 31/3 instead of 35/3. Recalculation fixed
the test expectation, not the metric implementation. This is a concrete example
available for the assignment's AI-tool-error discussion.

See `phase1c-review.md` for the independently identified infrastructure defects,
their corrections and regression evidence, including the genuine AI-authored
fingerprinting bug suitable for the demo.
