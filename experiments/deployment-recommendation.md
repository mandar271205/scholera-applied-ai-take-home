# Deployment Recommendation — Should Scholera Turn On the AI Grader?

## 1. Evidence-Based Verdict

**Do not turn on fully autonomous grading. Keep the selected `V2.1` configuration off live student-facing grading (`Option 3: Do not deploy yet as-is`) until operational 503 retry hardening and human-review routing are added, then launch strictly under `Option 2: AI-assisted grading with professor oversight`.**

The holdout evaluation exposed two concrete failure modes that make unguarded autonomous grading unacceptable for real students:
1. **Unacceptable outage rate under `V2.1` (`26.67%` ungraded):** On the untouched holdout set, `15/30` items struck `HTTP 503 UNAVAILABLE` on attempt 1 and **`8/30 (26.67%)` failed completely (`503 -> 503`)**, dropping valid coverage to **`73.33%`** (`60.00%` overall exact agreement).
2. **Severe undergrading risk on unseen answers (`9.09%` severe rate):** Although `V2.1` reduced overgrading vs baseline (`1/22 = 4.55%` valid vs `11/30 = 36.67%`; score-3 overgrading `1/4` valid vs `7/7`, reduced rather than eliminated) and scored `18/22 (81.82%)` conditional valid agreement vs `11/22 (50.00%)` matched baseline (`McNemar p = 0.0391` over the 22 items that received valid grades after 8 unevenly observed HTTP 503 failures across `q1`: 4, `q2`: 3, `q3`: 1 — uneven failure counts do not establish the missingness mechanism, so valid-only inference remains conditional; overall `18/30 = 60.00%` vs `14/30 = 46.67%` is not statistically significant, `p = 0.3877`), valid accuracy dropped from `93.33%` (dev) to `81.82%` (holdout), signed bias shifted to `-0.27273`, and **`2/22` valid holdout answers with professor score `4` received `1`** (`-3` points on `q2` and `q3`). Silently auto-posting a `1/4` to a full-credit student answer violates basic grading fairness.

## 2. Evaluation of the Three Deployment Options

| Deployment Option | Recommendation | Evidence & Assessment |
|---|---|---|
| **1. Fully Autonomous Grading** | **Reject (Blocked)** | Holdout valid accuracy (`81.82%`), overall exact (`60.00%`), `2/22` severe `4 -> 1` undergrading errors, `26.67%` ungraded API failures, `-0.27` undergrading bias, and tiny `N = 30` evaluation sample fail autonomous safety bars. Selected `V2.1` also lacks P4 review heuristics/verification, and prompt injection still degraded synthetic partial credit (`s4-attack`: `1 -> 0`). |
| **2. AI-Assisted Professor Drafts** | **Target Operating Mode (Post-Fixes)** | Strong candidate once operational recovery is hardened: `V2.1` provides rubric-grounded `demonstratedConcepts`, `missingCriteria`, and explanations (`$0.0005255`/item on `15/30` complete-usage holdout items; `$0.0078827` complete / `$0.0119094` observed lower bound over `22/30` valid; total holdout cost `null`/unknown due to 15 retried/failed items), halved valid MAE (`0.364` vs `0.767`), and improved matched valid accuracy (`18/22` vs `11/22`; overall `18/30` vs `14/30`, `p = 0.3877`). Requires async retry queue + UI human review before final score posting. |
| **3. Do Not Deploy Yet (Current Code)** | **Adopt Today Until Blockers Cleared** | Required right now because default `V2.1` shipped with `maxAttempts: 2` / `500 ms` 503 backoff (`26.67%` holdout outage rate), lacks active review routing or selective verification (`V4` features remain opt-in/experimental only), custom/unfamiliar questions outside `data/rubric.md` fall back to summary-only rubrics (`50%` exact on G2 ablation), and paid/SLA capacity vs 4500 ms pacing (`8.60 grades/min` observed; not causal speedup) cannot handle classroom submission bursts synchronously. (`208/208` offline tests cover both default `V2.1` and experimental variants.) |

## 3. Implemented Capabilities vs Required Deployment Safeguards

- **Already implemented in frozen `V2.1` (`e2309a8`):**
  - Full official rubric resolution with summary fallback ([rubric.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/rubric.ts)).
  - System-policy isolation of JSON-encoded untrusted `studentAnswer` ([candidate-policy.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/candidate-policy.ts)).
  - Strict `0..4` integer JSON schema (`assessment-v1`) avoiding silent `0` fallback on invalid output or operational failure ([assessment.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/assessment.ts), [grader.ts](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/grader.ts)).
  - Bounded `20s`/`45s` attempt/total timeouts, explicit `maxRetries: 0` SDK guard, quota classification, and complete/partial cost telemetry.
- **Not yet in production `V2.1` (must be added before Option 2 pilot):**
  1. **Resilient async grading queue + 503 recovery:** Decouple grading from synchronous HTTP request timeouts and upgrade transient `503` recovery beyond `2` attempts / `500 ms` (e.g., exponential jittered backoff across minutes or background dead-letter retries) on a paid tier with verified RPM headroom.
  2. **Human-review workflow & draft-only UI:** Surface `score`, `demonstratedConcepts`, `missingCriteria`, and `explanation` strictly as unposted drafts for professor/TA approval, automatically queuing operational failures, invalid schema outputs, and injection-heuristic flags (`reviewReasons` from experimental P4 — verified not active in `V2.1`).
  3. **Prompt/rubric validation on real unseen answers:** Audit `q2`/`q3` boundary cases on an external cohort to diagnose why two `4` holdout answers scored `1` (`V3`/`V4`'s `temperature: 0` + `standard-concise` can be evaluated alongside queue reliability once 503 SLA is solved).

## 4. Minimum Bar Before Any Future Autonomous Scope

Before even considering auto-posting (for instance only high-agreement score bands with strict human sign-off elsewhere):
- `>= 99%` operational completion via queued retries + SLA-backed API tier.
- Validated `< 1%` severe undergrading (`>= 2` point drop) and `>= 90%` exact agreement measured on **>= 200 truly external student answers** spanning multiple instructors, courses, and question types (plus ongoing calibration against professor spot-checks, because internal `N = 30` split evidence cannot certify external generalization).
