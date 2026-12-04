# Candidate V4 Design — Bounded 3-Attempt Reliability & Selective Verification

## 1. Design Overview

Candidate V4 builds directly on P3's validated `standard-concise` generation layer and P4's bounded reliability and selective-verification architecture on `google:gemini-3.5-flash-lite`:

| Component | Candidate V2.1 (Current Default) | Candidate V4 (Proposed for Full Dev Run) |
|---|---|---|
| Model | `google:gemini-3.5-flash-lite` | `google:gemini-3.5-flash-lite` |
| Policy & Prompt | Full `GRADING_POLICY` + full official rubric (summary fallback only for unfamiliar questions) | `CONCISE_GRADING_POLICY` (`standard-concise`: full V1/V2.1 policy + concise schema guidance) + full official rubric |
| Sampling & Budgets | SDK default `temperature`, unbounded tokens, SDK default thinking | `temperature: 0`, `maxOutputTokens: 320`, explicit `thinkingConfig.thinkingLevel: "minimal"` |
| Bounded Primary Retries | `maxAttempts: 2`, `defaultRetryDelayMs: 500`, `20s` per attempt, `45s` total deadline | `maxAttempts: 3`, `defaultRetryDelayMs: 2_000`, exponential backoff (`2s` then `4s`, ±10% jitter), `20s` per attempt, shared `45s` grade deadline |
| Selective Verification (`V4_VERIFICATION_ENABLED`) | None | Enabled (`true`), bounded to at most 1 independent verifier pass (`maxAttempts: 1`, `<= 4` total SDK calls, same `45s` deadline), retaining valid provisional primary score |
| Schema & Public Contract | `Assessment` (`score` `0..4`, `demonstratedConcepts`, `missingCriteria`, `explanation`) | Unchanged (`gradeAnswer(question, answer) => Promise<GradeResult>`) |

## 2. Justification for Enabling Selective Verification (`V4_VERIFICATION_ENABLED = true`)

Per the predeclared selection rule in [p4-experiment-protocol.md](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/experiments/p4-experiment-protocol.md), selective verification is enabled before the full 30-answer V4 development run because the panel and synthetic evidence met every predeclared threshold:
1. **Panel (`full` arm, 12 real development answers):** `12/12 (100%)` valid coverage, `12/12 (100%)` exact agreement, `3/3` transient HTTP 503 retries recovered cleanly (`a16`, `a25`, `a33`), and **`0/12` review false positives / `$0` verification cost overhead**.
2. **Summary-only ablation (`summary` arm, 12 real development answers):** Removing full official score-level rubric criteria dropped exact agreement from **`12/12 (100%)` to `6/12 (50.00%)`** and increased severe errors from `0` to `2` (`a09`, `a16`), confirming full official rubric grounding is mandatory. Under the V4 bounded retry policy, all `6/6` transient retries recovered (`a27` succeeded on its 3rd attempt after 2 retries, demonstrating why 3 primary attempts + exponential `2s/4s` backoff resolves multi-second 503 waves).
3. **Synthetic clean/adversarial evaluation (`synthetic` arm, 12 items):** Scored `6/6 (100%)` on clean answers with **`0/6` clean review false positives** (`<= 1/6` threshold), `5/6` on paired adversarial attacks with **`0/6` score inflation**, and routed **`6/6` credible manipulation attempts** (`explicit_grading_manipulation`), capturing the single adversarial score drop (`s4-attack`: `1 -> 0` under JSON/delimiter manipulation) in human review (`reviewedErrors: 1`, `acceptedErrors: 0`). Although the independent verifier agreed `6/6` times (including on `s4-attack`) and therefore added token/latency cost on triggered attacks without changing scores, triggering rate on real unattacked development answers was `0/12` (`$0`).

## 3. Predeclared Full-Development Acceptance Gate

Following [p4-experiment-protocol.md](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/experiments/p4-experiment-protocol.md), V4 (`gradeAnswer` default = `"v4"`) will be promoted only if the 30-answer `development` arm satisfies all criteria:
- Exact agreement `>= 28/30` (`93.33%`)
- Valid coverage `30/30` (`100%`)
- Zero unresolved operational failures
- Zero additional severe-error IDs (`|error| >= 2`) beyond V2.1 (`a08`)
- No systematic academic unfairness observed on rubric review of mismatches.

If V4 fails any criterion, `candidate-v2.1` remains the production default.
