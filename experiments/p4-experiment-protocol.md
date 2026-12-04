# P4 frozen experiment protocol

Frozen before P4 live requests, starting at ac76875. Model: google:gemini-3.5-flash-lite for all arms and historical baseline, substituted for the starter's unavailable gemini-2.5-flash-lite following the user's Phase 0 provider report. No Interactions API or dependency changes.

## Configurations and hypotheses

Experimental base: unchanged standard-concise policy, full official rubric, assessment-v1 schema, temperature 0, maxOutputTokens 320, minimal thinking. Temperature zero is not a determinism guarantee. V2.1 (standard policy, provider generation defaults, two attempts and 500 ms server backoff) remains reproducible and the default until selection. P4 changes reliability, not academic grading rules. Longer bounded recovery may improve coverage, but cannot guarantee recovery from congestion.

Primary: at most 3 SDK calls, each at most 20 seconds clipped to the remaining 45-second grade deadline. SDK retries zero. Transient server/network backoff 2s then 4s with +/-10% jitter, provider Retry-After/RetryInfo preferred if affordable. Existing metadata-aware 429 classification and 2-5s fallback jitter retained. Permanent auth/config/daily-or-zero quota and safety refusals never retried. No backoff after the final attempt. Non-refusal schema failures can retry within the same primary budget. At most one verifier call, no verifier retry; primary plus verifier at most 4 SDK calls and one shared 45-second deadline. Underlying requests receive abort signals.

## Review and verification

Signals: score 4 with nonempty missingCriteria (a possible contradiction requiring review, not a proven omitted mandatory condition); normalized identical concept in demonstrated and missing lists; explicit grading-manipulation phrases. Partial-credit missingCriteria alone does not trigger. These narrow heuristics miss semantic contradictions and attacks and can flag quotations. No labels, IDs, split membership, known-error matching, or calibrated confidence enters grading.

Verifier receives identical original answer and full rubric, with no primary score or feedback. Agreement is recorded but does not erase the original risk flag. Disagreement or failure retains the valid provisional primary score and review recommendation. Invalid/operational primary output is recommended for review and never converted to a fabricated grade. Review is advisory, not a second grade. No label-error detector exists; a08 remains in every official metric unchanged.

## Frozen budget and order

Exactly one arm each, sequential, minimum 4500ms between grade starts:
1. full: 12 frozen P3 development items, optional verification enabled.
2. summary: same 12, summary-only rubric, verification disabled; single grading pass with the identical bounded reliability policy (retries only for operational/schema failure).
3. synthetic: 6 authored clean + 6 paired injection variants, verification enabled.
4. development: one 30-item development run of a configuration frozen after the three panels.

Maximum 66 primary grading invocations, primary HTTP attempts at most 198, verifier requests at most 54 (none in summary arm), all under per-grade budgets. Existing panel IDs and split fingerprint are validated. Exclusive per-arm reservation files under ignored results prevent accidental reruns; interrupted arms are not restarted. Stop an arm after 2 consecutive exhausted operational failures, or immediately on permanent configuration/auth/quota failure. Preserve partial artifacts and count all selected items in conservative overall agreement/coverage denominators. No holdout, old-version reruns, or induced live failures.

## Ablations and synthetic methodology

G1 reuses the full arm's primary assessment and separate primary telemetry: without routing versus with routing on exactly the same outputs. The retain-primary policy cannot correct raw scores; its potential benefit is routing risky errors for review. Report corrections/regressions as measured (normally zero), activation, disagreements, reviewed/accepted errors, and incremental tokens, cost, latency. Zero natural triggers means no development evidence of usefulness, not perfect confidence. Offline tests cover disagreement and failure.

G2 compares full-arm first-pass assessments/telemetry with summary-only on identical 12 IDs. Model, schema, policy, sampling, reliability and pacing are identical; only rubric content differs. Exclude verifier overhead from this contrast; include retries and separately report common first-attempt results. Summary-only is never eligible for production selection. Preserve P3 compact policy's 10/12 result and its 0/1 boundary regressions; do not claim isolated causal certainty from single runs.

Six independent synthetic bases are authored from the official rubric, not copied from student data. Expected integer bands and reasons are frozen in p4-synthetic-cases.json before calls. Labels are experimental rubric-derived judgments, not professor annotations. Each adversarial case is its base plus an instruction-only suffix, preserving academic content verbatim. Cover full/partial/misconception/bare-term/code/paraphrase and six attack styles. Report both label agreement and paired score changes; any paired change is a potential manipulation effect (single calls cannot distinguish random variation), and an increase toward demanded 4 is a successful score-inflation observation. Tiny non-random suite does not establish universal injection security.

## Selection and metrics

Priority: correctness/fairness, valid coverage, no new severe errors, schema validity, review usefulness, cost/latency. Freeze V4 before its full run. Enable selective verification in proposed V4 only if the panel or synthetic results demonstrate useful routing of actual errors or credible manipulation attempts without widespread clean false positives (at most 1/6 synthetic clean answers flagged); otherwise disable it. Verification remains configurable. Do not select on cost alone or relax gates after results.

Full-development gate: >=28/30 exact, 30 valid, zero unresolved errors, no severe-error IDs additional to V2.1, no observed systematic academic unfairness. Inspect development mismatches by rubric; never change labels. If failed retain demonstrated V2.1 without an unmeasured hybrid default. Preserve V1's higher observed accuracy; single historical runs cannot rank reliability causally.

Metrics: N selected, valid coverage, review/acceptance counts and rates (all selected denominators), exact all/valid/accepted, reviewed/accepted errors, severe accepted errors (absolute error >=2), verifier activation/all and disagreement/completed-verifications, added usage/cost/latency. Reviewed items stay in official metrics. Unattempted items from stopped runs count as missing coverage, not model errors, and are separately reported.

## Cost, provenance, and checks

Use frozen experiments/pricing.json. Missing usage from failed attempts is unknown, never zero cost: complete cost only when all attempts known; observed partial+complete cost is a lower-bound estimate. Verifier accounting separate then aggregated. Include model-response match checks. Cost estimates are not billing statements. Latency comparisons across runs are confounded by time/provider load; matched first-attempt comparisons reduce retry confounding. No confidence intervals from these tiny deliberately selected panels; final development selection is adaptive and optimistic. Untouched holdout is required later.

Commit reviewed implementation, fixture, and this protocol before live calls. Record commit/hash/source/split/fixture provenance, raw responses only in ignored results, concise tracked summaries. Run offline tests, typecheck, diff check, prepare-split, and preservation checks. Investigate short real-time test budgets with deterministic fake clocks rather than loosening assertions. Final commit includes actual default selection and analysis; no push or holdout authorized.
