# Phase 1C review corrections

The user supplied an independent Antigravity review with REQUEST CHANGES. This
phase made targeted infrastructure corrections; it did not improve grading,
inspect holdout answers, call Gemini, commit or push.

## Genuine AI-authored bug: nonportable fingerprints

The Phase 1A AI-authored `datasetFingerprint()` hashed `readFileSync(...)` bytes
directly, framing each file by its on-disk byte length. `prepareSplit()` compared
serialized manifest strings without line-ending normalization. Thus an LF clone
could reject the same data and frozen split produced on Windows CRLF. The AI's
initial tests covered input ordering but omitted line-ending portability, and its
documentation incorrectly accepted checkout-dependent fingerprints as a limitation.
The independent review identified this as a High-severity reproducibility defect.

Correction: canonicalize CRLF to LF before UTF-8 encoding, length framing and
hashing. Apply the same normalization to manifest verification and split hashes.
Do not normalize meaningful content, regenerate memberships or relax stale-data
checks. `tests/phase1c.test.ts` reproduces LF/CRLF datasets and manifests using
temporary synthetic files, verifies equal hashes, checks content mutations still
fail, and compares all frozen non-fingerprint fields to the pre-migration record.

Controlled migration evidence in `split-migration.json`:

- Old dataset hash: cf524d8e4a0d0f99b370bb266fa2a80f47e62302340fcb2ddc5d21a90368ab66
- New canonical dataset hash: f05a4fac7d7e07e96fd2fe090f6ed481e75f79123ba9d3637ec26a01d6498702
- New canonical split hash: 4213e1f7a579fe38ef33ae6f0d485019a14530261780977a3ecbf41b24240bb8
- Seed, algorithm, normalization, development IDs, holdout IDs and distributions
  exactly unchanged; 30/30 and 10 per question in each subset.
- Original data raw hashes were captured before migration. No data files were
  written. Git-filtered original data/lockfile hashes are also regression-tested.

Demo narrative: “The AI made the split deterministic but hashed platform-specific
bytes. Independent review caught that Windows and Linux could disagree. I added
a synthetic CRLF/LF regression, normalized only line endings, and proved every
frozen split field except its dataset fingerprint stayed unchanged.”

## Development diagnostics were discarded

Before: the evaluator discarded result.raw for every subset, preventing later
analysis of why development examples failed despite preserving the function's
public raw field. After: development-only `dev-diagnostics.jsonl` records text,
raw responses (including invalid replies), IDs, grades, status, valid-pair deltas,
observable score-return outcome and safe operational error metadata incrementally.
Quantitative results remain clean. Holdout/all never access result.raw and never
create diagnostics. Synthetic regressions check those boundaries, misleading
provenance fields, incremental writes, null failure scores and error-body exclusion.
No semantic error taxonomy or hidden model reasoning is invented.

## Other targeted corrections

- Added the supplied verified Standard paid-tier pricing configuration and schema
  tests. Cached input is not double-counted; total output already includes
  reasoning. Missing/inconsistent usage and unknown prices remain unknown cost.
- Added testable CLI configuration with a frozen official baseline, same-model
  initial candidate default, explicit Gemini-only model-comparison opt-in,
  pricing/model matching, and no obsolete evaluation fallback.
- Record configured and returned model identity; flag differences and leave cost
  unknown rather than assigning a potentially unrelated price.
- Classify failures only from safe status/SDK metadata, without exception bodies,
  credential serialization, invented retry counts or new retry policies.
- Document exact inspected dependency engine constraints and Node 26.14.0 as
  the sole verified runtime. Keep dependencies and lockfile unchanged.

Live performance/cost/latency remain unmeasured. The baseline prompt, parser and
generation settings remain unchanged, including their previously audited weaknesses.

## Final offline verification

- Node 26.14.0, npm 11.21.3; no dependency changes.
- `npm test`: 108/108 tests passed across four files (42 before Phase 1C).
- `npm run typecheck`: `tsc --noEmit` passed with no errors.
- `git diff --check`: passed.
- `npm run eval -- --prepare-split`: passed, 30 development / 30 holdout,
  unchanged distributions and membership.
- All original data files still match the pre-migration raw SHA-256 hashes.
  Data, package.json, package-lock.json and src/model.ts also match Git-filtered
  blobs at 0a14887. `git diff` for these original files is empty.
- Baseline and candidate source bodies match the original grader except the
  existing telemetry import. Mocked equivalence/public-contract tests pass.
- `git check-ignore results/synthetic-run/dev-diagnostics.jsonl`: confirms ignored.
- `git status --short`: only intended uncommitted infrastructure/documentation
  changes; no commit or push performed. New files remain untracked for review.

The suite uses mocked grading only. Cross-platform tests use temporary synthetic
fixtures. No real development or holdout grading was performed.
