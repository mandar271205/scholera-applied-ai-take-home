# Professor Review & Approval Workflow (`src/professor-review.ts`)

## 1. Scope & Prototype Boundary

`ProfessorReviewService` provides the backend state transitions and inspection contracts required by the future Professor Review Studio UI.
- **Explicit limitation (`authMode: "local-prototype-unauthenticated"`):** This module is a local engineering prototype for auditability and UI integration, **not an authenticated multi-tenant professor IAM/SSO system**. Caller-supplied `reviewerId` strings are recorded for local audit history without server-side cryptographic authentication.

## 2. Supported Operations

| Method | Precondition State | Validation Rules | Resulting State & Record Updates |
|---|---|---|---|
| `listPendingAssessments()` | Any | Filters jobs in `awaiting_review` or `failed` | Excludes `approved`, `cancelled`, `pending`, `grading`, `retrying` |
| `inspectSubmission(jobId)` | Any valid `jobId` | Read-only snapshot | Exposes original question, verbatim student answer, `resolvedRubric`, provisional AI assessment, `reviewReasons`, independent verifier assessment/status, `lastError`, telemetry summary, and `reviewHistory` |
| `approveProvisionalScore({ jobId, reviewerId, note? })` | `awaiting_review` | Non-empty `reviewerId`; valid integer `provisionalScore` in `0..4` | Transitions to `approved`; sets `approvedScore = provisionalScore`, `reviewDecision = "approved_provisional"`; appends timestamped `reviewHistory` entry |
| `correctScore({ jobId, reviewerId, score, reason })` | `awaiting_review` | Non-empty `reviewerId`; non-empty `reason`; integer `score` `0..4` | Transitions to `approved`; preserves immutable `provisionalAssessment`; sets `approvedScore = score`, `reviewDecision = "corrected"`; appends `reviewHistory` entry |
| `manualGradeFailedSubmission({ jobId, reviewerId, score, reason })` | `failed` | Non-empty `reviewerId`; non-empty `reason`; integer `score` `0..4` | Transitions to `approved`; sets `approvedScore = score`, `reviewDecision = "manual_after_failure"`; never infers score from student answer text |

## 3. Fairness & Integrity Invariants

1. No student submission text can approve a score (`approveProvisionalScore` / `correctScore` reject invalid source states and do not read answer text to decide approval).
2. Independent verifier agreement (`verifierStatus === "agreed"`) never auto-approves flagged items or proves correctness.
3. Unresolved failed/cancelled/pending jobs keep `approvedScore: null` and can never appear as approved zero-mark grades.
4. Once `approved`, subsequent calls to approve/correct throw state-transition errors preventing accidental silent overwrites.
