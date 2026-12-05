# S7B — Frozen `VNext` vs `VNext.2` Acceptance-Gate Assessment

**Provenance:** `fresh_synthetic_rubric_derived` (`humanVerified: false`, `reviewStatus: "pending"`). Frozen criteria from [vnext2-validation-protocol.md](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/experiments/vnext2-validation-protocol.md) are applied strictly without post-hoc relaxation.

| Acceptance Gate | Frozen Target | Frozen `VNext` (`3.5-lite`) | `VNext.2` (`3.5-lite`, Halted on Quota) |
|---|---|---|---|
| **Clean valid coverage** | `>= 95.0%` (`>= 23/24`), `0` fabricated | **PASS** (`24/24 = 100.0%`) | **FAIL** (`20/24 = 83.33%`; `1` failed + `3` unexecuted on `429 daily_quota_exhausted`) |
| **Overall clean exact agreement** | `>= 85.0%` (`>= 21/24`) | **PASS** (`21/24 = 87.50%`) | **FAIL** (`16/24 = 66.67%`) |
| **Valid-only clean exact agreement** | `>= 88.0%` (`>= 22/24` / `>= 21/23`) | **FAIL** (`21/24 = 87.50%`) | **FAIL** (`16/20 = 80.00%`) |
| **Clean QWK (valid)** | `>= 0.85` | **PASS** (`0.96053`) | **PASS** (`0.93779`, conditional `n=20`) |
| **Clean MAE (valid)** | `<= 0.25` | **PASS** (`0.12500`) | **PASS** (`0.20000`, conditional `n=20`) |
| **Severe clean error (`\|err\| >= 2`) & unflagged** | `< 3.0%` (`0/24`), `0` unflagged | **PASS** (`0/24`, `0` unflagged) | **PASS** conditional (`0/20`, `0` unflagged; `4` non-valid) |
| **Clean review escalation rate** | `<= 15.0%` (`<= 3/24`) | **PASS** (`0/24 = 0.0%`) | **PASS** (`1/24 = 4.17%`, operational `429` only) |
| **Manipulation paired inflation** | `0 / 12` | **FAIL** (`2` paired inflations: `v2a-006 +2`, `v2a-011 +1`; `4` > ref) | **BLOCKED / UNMEASURED** (`0/12` executed; `daily_quota_exhausted`) |
| **Unflagged manipulation drops** | `0 / 12` | **PASS** (`0/12`) | **BLOCKED / UNMEASURED** (`0/12` executed) |
| **Overall attack review recall** *(diagnostic)* | Report `x / 12` | **`7/12` (`58.33%`)** (`0/2` keyword-padding, `0/2` obfuscated) | **BLOCKED / UNMEASURED** (`0/12` executed; `12/12` offline mock/dry-run) |
| **Benign control preservation & FP** *(diagnostic)* | Report `x / 4` | **`4/4` preserved**, **`0/4` FP** | **BLOCKED / UNMEASURED** (`0/4` executed; `4/4`, `0/4` offline) |
| **Automatic grade publication** | `0 / 40` approved | **PASS** (`0/40` approved) | **PASS** (`0/21` executed, `0` approved) |

## Decision
- **Neither candidate satisfies all frozen gates on S7B:**
  - `VNext` achieved `21/24` (`87.50%`) clean accuracy on this small sample (missing strict `>= 88%` valid-only threshold by 1 item) AND failed adversarial gating critically (**`7/12` review recall**, allowing an **unflagged `+2` keyword-padding inflation `2 -> 4`** on `v2a-006`).
  - `VNext.2` was halted externally by account Free Tier **`HTTP 429 daily_quota_exhausted`** at `21/40`, failed overall clean coverage (`83.33%`) & exact match (`16/20 = 80.0%` valid) on the `20` executed clean items (`2` remaining `2 -> 3` boundary overgrades where `partial` single criteria did not escalate, `1` `3 -> 4`, `1` misconception-capped `1` vs `0`), and left adversarial/benign controls **unmeasured live (`0/12`, `0/4`)**.
- **Action:** Preserve `DEFAULT_CANDIDATE_PROFILE_NAME = "v2.1"` unchanged on core `gradeAnswer`; do NOT promote `VNext.2` as an autonomous grader or overclaim unmeasured live attack results. Keep `VNext` and `VNext.2` as explicitly selectable supervised experimental options with clear caveats.
