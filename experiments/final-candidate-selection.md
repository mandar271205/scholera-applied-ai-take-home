# Final Candidate Selection — Pre-Holdout Decision

## 1. Predeclared Gate Outcome (`development` Arm)

Evaluated strictly against [p4-experiment-protocol.md](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/experiments/p4-experiment-protocol.md) (`V4` run directory `results/p4/2026-12-04T13-57-24-934Z-2dcd3b61-ca1d-46fe-a9cf-4c331e638556`, commit `07a0205`):

| Acceptance Criterion | Required Threshold | Measured V4 (`development`) | Status |
|---|---|---|---|
| Exact development agreement | `>= 28/30` (93.33%) | `29/30` (96.67%); `29/29` (100%) on valid | **PASS** |
| Valid grade coverage | `30/30` (100%) | `29/30` (96.67%) | **FAIL** |
| Unresolved operational failures | `0` | `1` (`a08`: 3 consecutive HTTP 503s in ~9s) | **FAIL** |
| Additional severe errors vs V2.1 | `<= V2.1` (`a08` only) | `0/29` valid (`a08` ungraded via 503) | **PASS** |
| Systematic academic unfairness | None observed | `29/29` valid matched professor score; `QWK 1.0`, `MAE 0` | **PASS** |

Because V4 missed the `30/30 valid grades` and `0 unresolved operational failures` criteria, **`numericalGatePassed` is `false`**. Under the frozen selection protocol—which prohibits post-hoc threshold relaxation, hybrid defaults, or repeated runs to chase luck—**Candidate V2.1 (`candidate-v2.1`, commit `4d7d041`) is retained as the default `gradeAnswer` configuration** (`DEFAULT_CANDIDATE_PROFILE_NAME = "v2.1"` in [candidate-policy.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/candidate-policy.ts)).

## 2. Trade-off Assessment & Why `candidate-v2.1` Is Retained Over `V1` and `V4`

1. **`V2.1` vs `V1`:** While historical `V1` (`e07b076`) scored `29/30` (`96.67%`), V1 had zero operational retry/timeout/pacing safeguards (`maxRetries: 2` SDK default only, which caused 5 unrecovered HTTP 429s when tested cleanly in V2 before V2.1 fixed quota classification and `--pacing-ms 4500`). V2.1 is the best candidate demonstrating **`30/30` (`100%`) coverage**, `0` HTTP 429 failures, `5/5` HTTP 503 recoveries, and `28/30` (`93.33%`) exact agreement.
2. **`V2.1` vs `V4`:** V4 clearly outperformed V2.1 on valid accuracy (**29/29 = 100%** vs `28/30 = 93.33%`), output-token efficiency (**-28.0%** on matched first-attempt items), and matched cost (**-15.7%**), and recovered 8/9 multi-item HTTP 503 incidents across `full`, `summary`, and `development` (`a27` recovered on attempt 3). Yet on the single authorized 30-answer V4 run, `a08` struck three fast consecutive 503s over ~9 seconds—exposing residual vulnerability to >9-second provider congestion windows shared by any online model configuration on this API tier. Respecting the frozen `30/30` gate ensures integrity of the development selection process.

## 3. Proposed Holdout Evaluation Commands (Do Not Execute Without Separate Authorization)

```powershell
# Baseline holdout evaluation (frozen original prompt on V0)
npm run eval -- --mode baseline --subset holdout --allow-holdout --pricing experiments/pricing.json --pacing-ms 4500

# Selected final candidate holdout evaluation (retained V2.1 default)
npm run eval -- --mode candidate --subset holdout --allow-holdout --pricing experiments/pricing.json --pacing-ms 4500
```

*(Note: `--variant v4` remains reproducible in code for explicit experimental comparison if authorized separately after Phase 5 holdout.)*

