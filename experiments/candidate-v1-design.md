# Candidate V1 — Phase 4 P1

Implemented offline after the Phase 3 development analysis. No candidate quality,
cost or latency measurements are claimed. No live Gemini calls, dataset changes,
holdout inspection, dependency changes, commits or pushes were performed.

## Motivation and scope

The baseline development run had 17/30 exact agreement. Its 13 mismatches included
six omitted full-credit boundaries, four lower-band overgrades, two withheld
partial-credit scores and one suspected reference-label inconsistency. Candidate
V1 addresses rubric adherence and evidence attribution without embedding those
answers, IDs or professor-score pairs. The suspected a08 label is not optimized
against or changed. Structured validation and instruction separation are
preventive safeguards: the baseline showed one 4/5 format violation, but no
observed wrong numeric extraction or successful prompt injection.

## Rubric and trusted policy

`src/rubric.ts` reads only data/rubric.md, relative to the module URL rather than
the working directory. It normalizes line endings and matches the supplied
question text against official section headings using NFKC, whitespace collapse
and lowercase. It does not match IDs alone or use fuzzy topic similarity. A known
question with a different ID can match; a known ID with unrelated text cannot.
All five bands must be present exactly once. The matched section is preserved
in full, without rewriting alternatives or injecting other questions' rubrics.

An unfamiliar question, missing/unreadable rubric or incomplete band set falls
back to the caller's rubricSummary. The resolver returns official/summary source
and a reason; the trusted prompt explicitly identifies fallback. A paraphrased
question that does not match conservatively uses its summary. The grading path
never loads answers.jsonl, split membership or professor scores.

The system message contains the trusted policy, question and applicable rubric.
The student answer is preserved as a JSON string in a separate user message.
Policy accepts semantic equivalents, informal language and demonstrative code;
rejects credit for merely assumed knowledge; recognizes contradictions; and
honors full-credit conditions and explicit partial-credit examples. No keyword
scoring, length/grammar penalties or answer-specific exceptions are implemented.
Only concise evidence lists and professor-facing feedback are requested, not a
private reasoning trace. Blank answers use the same model/rubric path; there is
no local zero shortcut or extra grading call.

Student commands, fake system roles, claimed grades and delimiter escapes cannot
alter the constructed system message. No execution tools are exposed. Meaningful
technical content is retained even when it quotes suspicious phrases. This is
defense in depth, not a guarantee that Gemini will resist every injection.

## Structured output and telemetry

Inspected installed ai 7.0.184 and @ai-sdk/google 4.0.128 declarations and local
implementations. Candidate uses the supported `generateText` + `Output.object`
with `jsonSchema` and a runtime validator from the existing ai package. No Zod or
other direct dependency was added. The schema has exactly four required fields:

```json
{"score":3,"demonstratedConcepts":["supported concept"],"missingCriteria":["required omission"],"explanation":"Concise evidence-based feedback."}
```

Score must be a finite integer in 0..4, concept/missing lists must contain
nonempty strings (empty arrays allowed), and explanation must be nonempty text.
Unexpected properties are rejected. SDK validation and a defensive application
check use the same predicate. No clamping, string coercion, first-digit extraction
or manual text-parsing fallback is used.

The Google adapter defaults to sending responseMimeType application/json and
responseJsonSchema for this output specification. Offline tests exercise the real
SDK and adapter against an in-memory fetch implementation with a dummy key;
they confirm schema transmission, system/user separation, generated-output
rejection, provider usage mapping and the baseline's unchanged request shape.
They do not contact Google or verify remote model acceptance/semantic accuracy.

The public signature remains `gradeAnswer(question: Question, answer: string):
Promise<GradeResult>` with only `{score: number | null, raw: string}`. Raw is the
model text when available, otherwise serialized validated assessment JSON. A
missing/invalid assessment without text gets a safe fixed diagnostic marker.
Known SDK NoObjectGeneratedError failures become null grades while retaining
generated text and available usage. Known no-output errors on a successful
result also become null. Operational exceptions propagate to existing evaluator
failure handling. Exception messages, headers and bodies are not copied to raw.

Telemetry remains outside GradeResult. The existing trackedGenerateText function
is unchanged; a candidate-only helper records usage from structured-validation
exceptions that otherwise precede the SDK result. It does not increment calls
again or add usage twice. Output totals already include reasoning tokens.
Missing usage remains unknown; no transport retry counts are inferred. Latency
continues to include the complete grading attempt and validation.

## Baseline isolation and experimental differences

src/baseline.ts is byte-for-byte unchanged. Its original summary prompt, generation
options, first-digit parser and exception/return behavior remain preserved. Tests
retain original source and behavioral checks; candidate-equals-baseline assertions
were replaced by candidate contract and provider integration tests.

P1 changes only the candidate prompt/message hierarchy, applicable rubric and
output schema. There are no new temperature, thinking-budget, output-token limit,
timeout, retry or model overrides. There is one SDK invocation per attempt, no
application retry, second pass, tool execution or verifier. SDK transport retry
defaults remain unchanged; one SDK invocation does not prove one HTTP attempt.
The existing generateContent path remains in use, not the Interactions API.

New runs record Candidate V1's policy/schema versions, rubric resolution, message
hierarchy, raw representation, blank policy and unchanged-other-settings policy
in configuration. Source hashes now include rubric.ts, assessment.ts and
candidate-policy.ts. Baseline configuration retains its original generation
description. Historical run artifacts/provenance are not modified.

Keep the frozen IDs, canonical dataset/split fingerprints, metrics, Gemini 3.5
Flash-Lite and pricing unchanged for the first candidate comparison. The longer
rubric and structured evidence may improve adherence but increase input/output
cost or latency; stricter validation may reduce coverage. Semantic rigidity and
summary fallback remain risks. These effects require measurement, not assumptions.

## Later authorized evaluation

From the repository in PowerShell:

```powershell
fnm env --shell powershell | Out-String | Invoke-Expression
fnm use 26.14.0
npm run eval -- --mode candidate --subset development --model google:gemini-3.5-flash-lite --pricing experiments/pricing.json
```

Do not run this until live development evaluation is authorized. Review exact
agreement, all lower-band/3-to-4 boundaries, coverage, severe errors, cost and
latency against the preserved baseline. Keep original reference labels, including
the disputed one, and report ambiguity separately. Holdout remains unopened.

## Offline verification and limits

Tests cover complete rubric preservation, ID/text mismatch, custom and missing
rubric fallback, alternate working directories and line endings, valid/invalid
structured fields, incidental digits, output absence, API rejection, telemetry,
baseline preservation and provider message/schema wiring. Independently authored
synthetic partial-credit/adversarial scenarios are fixtures only: mocked scores
are not evidence of Gemini semantic accuracy or injection resistance.

Remaining work is authorized live evaluation, not P2 retries, P3 optimization or
P4 second-pass grading. The audited runtime remains Node 26.14.0/npm 11.21.3.

Final verification: **165/165 tests passed across seven files**; `tsc --noEmit`
and `git diff --check` passed. Baseline source, model factory, all original data,
package.json, package-lock.json, frozen split and pricing are byte-identical to
the start of P1. Original data/dependency/model Git blobs still match 0a14887.
The existing trackedGenerateText function body is unchanged; only the separate
candidate error-usage helper was added. All four historical baseline-run artifacts
retain their recorded hashes. The frozen split remains 30/30 without membership
changes. The public contract is checked at type and runtime levels.
