# Grading Job Lifecycle & Shared Budget Guarantees (`src/grading-job.ts`)

## 1. Explicit Job State Machine

```text
  submitJob() ──> [pending]
                     │
                     ▼ runJob()
                 [grading] ◄───────────────────────┐
                  │  │  │                          │
   wave succeeded │  │  └─► transient error ──► [retrying] (cooldown ~15s / ~45s)
   (valid or      │  │                             │
    invalid JSON) │  │       permanent failure /   │ cancelled / deadline
                  ▼  │       budget exhausted      ▼
         [awaiting_review] ◄─(no; failure)──► [failed] / [cancelled]
                  │                              │
    approveProvisionalScore()                    │ manualGradeFailedSubmission()
    or correctScore()                            │ (requires score 0..4 + reason)
                  │                              │
                  └──────────► [approved] ◄──────┘
```

- **Completed AI assessment vs professor-approved mark:** `awaiting_review` holds the AI provisional assessment (`approvedScore: null`). Only explicit actions in [ProfessorReviewService](file:///c:/Users/sawan/OneDrive/Desktop/scholera-applied-ai-take-home/scholera-applied-ai-take-home/src/professor-review.ts) can transition a submission to `approved`.
- **Zero score fabrication:** `failed`, `retrying`, `pending`, and `cancelled` jobs maintain `approvedScore: null` (`provisionalScore: null` on failed/cancelled), never substituting `0`.

## 2. Hard Shared Resource & Time Limits (No Budget Multiplication)

| Parameter | Limit | Scope |
|---|---|---|
| `maxWaves` | `3` | Maximum execution waves (`1` initial + `<= 2` deferred waves) |
| `maxTotalRequests` | `6` | Hard combined ceiling over **all primary attempts, request retries, and verifier calls** |
| `maxElapsedMs` | `180_000` (180s) | Total elapsed wall time across active waves and deferred cooldowns |
| Request wave deadline | `min(jobDeadlineAt, waveStart + 45_000)` | Prevents wave retries or verifier from overshooting the job deadline |
| Primary request cap | `min(3, remainingRequests)` | Dynamically clipped before every wave; never multiplies `3 x 3 = 9` |
| Verifier cap | `1` call max | Runs only if `reviewReasons.length > 0`, `remainingRequests >= 1`, and `remainingMs >= 1_000` |
| Deferred cooldowns | `[15_000, 45_000]` ms | Preferred `max(cooldown, Retry-After)` only if `timeLeft - cooldown >= 1_000` ms |

## 3. Idempotency, Concurrency, Cancellation & Persistence

- **Deduplication & conflict detection:** Submissions compute a SHA-256 `inputFingerprint` over `(submissionId, revision, question, resolvedRubric, answer, model)`. Re-submitting identical inputs returns the existing job (`deduplicated: true`); reusing `submissionId` with modified answer, question, rubric, or revision throws `JobConflictError`.
- **Concurrent execution guard:** `activeExecutions` map returns the single in-flight promise if `runJob(jobId)` is invoked concurrently.
- **Safe cancellation:** `cancelJob(jobId)` aborts the active `AbortController`, terminates active SDK calls and `sleepWithDeadline` timers immediately, and settles state as `cancelled`.
- **Persistence boundary:** Pure in-memory `GradingJobRunner` instances do not survive process restarts. When optional `storePath` is provided, snapshots are written atomically via temp-file + `renameSync`, and interrupted `grading`/`retrying` jobs recover conservatively to `pending` (or `failed` if budgets were already exhausted).
