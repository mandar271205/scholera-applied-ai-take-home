import type { Assessment } from "./assessment";
import type { SafeError } from "./eval-errors";
import type { Question } from "./data";
import type { ResolvedRubric } from "./rubric";
import type { AnyReviewReason, GradingJobRecord, GradingJobRunner, GradingProfile, JobTelemetrySummary } from "./grading-job";
import type { VNextVerifierStatus } from "./vnext-grader";
import type { VNext2Assessment } from "./vnext2-assessment";
import type { EvidenceSpanCheckResult } from "./vnext2-fairness";

export type InspectionView = {
  jobId: string;
  submissionId: string;
  revision: string;
  state: GradingJobRecord["state"];
  profile: GradingProfile;
  authMode: "local-prototype-unauthenticated";
  question: Question;
  answer: string;
  rubric: ResolvedRubric;
  provisionalScore: number | null;
  provisionalAssessment: Assessment | null;
  vnext2Assessment: VNext2Assessment | null;
  evidenceCheck: EvidenceSpanCheckResult | null;
  reviewReasons: AnyReviewReason[];
  reviewRecommended: boolean;
  verifierStatus: VNextVerifierStatus;
  verifierAssessment: Assessment | null;
  vnext2VerifierAssessment: VNext2Assessment | null;
  verifierScore: number | null;
  lastError: SafeError | null;
  approvedScore: number | null;
  reviewDecision: GradingJobRecord["reviewDecision"];
  reviewHistory: GradingJobRecord["reviewHistory"];
  telemetry: JobTelemetrySummary;
};

function assertValidIntegerScore(score: unknown): number {
  if (typeof score !== "number" || !Number.isInteger(score) || score < 0 || score > 4) {
    throw new Error("Approved score must be an integer from 0 through 4");
  }
  return score;
}

function assertNonEmptyText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${field} must be a non-empty string`);
  }
  return value.trim();
}

/**
 * Local prototype professor review and grade-approval backend service.
 * Explicitly NOT an authenticated multi-tenant production professor portal; `reviewerId`
 * serves only as an explicit local audit actor identifier.
 */
export class ProfessorReviewService {
  readonly authMode = "local-prototype-unauthenticated" as const;

  constructor(
    private readonly runner: GradingJobRunner,
    private readonly nowIso: () => string = () => new Date().toISOString(),
  ) {}

  listPendingAssessments(): GradingJobRecord[] {
    return this.runner
      .listJobs()
      .filter((job) => job.state === "awaiting_review" || job.state === "failed");
  }

  inspectSubmission(jobId: string): InspectionView {
    const job = this.runner.getJob(jobId);
    return {
      jobId: job.jobId,
      submissionId: job.submissionId,
      revision: job.revision,
      state: job.state,
      profile: job.profile ?? "vnext",
      authMode: this.authMode,
      question: job.questionSnapshot,
      answer: job.answerSnapshot,
      rubric: job.resolvedRubric,
      provisionalScore: job.provisionalScore,
      provisionalAssessment: job.provisionalAssessment,
      vnext2Assessment: job.vnext2Assessment ?? null,
      evidenceCheck: job.evidenceCheck ?? null,
      reviewReasons: job.reviewReasons,
      reviewRecommended: job.reviewRecommended,
      verifierStatus: job.verifierStatus,
      verifierAssessment: job.verifierAssessment,
      vnext2VerifierAssessment: job.vnext2VerifierAssessment ?? null,
      verifierScore: job.verifierScore,
      lastError: job.lastError,
      approvedScore: job.approvedScore,
      reviewDecision: job.reviewDecision,
      reviewHistory: job.reviewHistory,
      telemetry: this.runner.toTelemetrySummary(job.jobId),
    };
  }

  approveProvisionalScore(params: { jobId: string; reviewerId: string; note?: string }): GradingJobRecord {
    const reviewerId = assertNonEmptyText(params.reviewerId, "reviewerId");
    const reason = params.note?.trim() ? params.note.trim() : null;
    return this.runner._applyReviewTransition(params.jobId, (job) => {
      if (job.state !== "awaiting_review") {
        throw new Error(`Cannot approve provisional score from state "${job.state}"`);
      }
      if (job.provisionalScore === null || !job.provisionalAssessment) {
        throw new Error("Cannot approve missing provisional score; manual grading is required");
      }
      const score = assertValidIntegerScore(job.provisionalScore);
      job.reviewHistory.push({
        action: "approved_provisional",
        reviewerId,
        previousScore: job.provisionalScore,
        approvedScore: score,
        reason,
        timestamp: this.nowIso(),
      });
      job.approvedScore = score;
      job.reviewDecision = "approved_provisional";
      job.state = "approved";
    });
  }

  correctScore(params: { jobId: string; reviewerId: string; score: number; reason: string }): GradingJobRecord {
    const reviewerId = assertNonEmptyText(params.reviewerId, "reviewerId");
    const reason = assertNonEmptyText(params.reason, "reason");
    const score = assertValidIntegerScore(params.score);
    return this.runner._applyReviewTransition(params.jobId, (job) => {
      if (job.state !== "awaiting_review") {
        throw new Error(`Cannot correct provisional score from state "${job.state}"`);
      }
      job.reviewHistory.push({
        action: "corrected",
        reviewerId,
        previousScore: job.provisionalScore,
        approvedScore: score,
        reason,
        timestamp: this.nowIso(),
      });
      job.approvedScore = score;
      job.reviewDecision = "corrected";
      job.state = "approved";
    });
  }

  manualGradeFailedSubmission(params: { jobId: string; reviewerId: string; score: number; reason: string }): GradingJobRecord {
    const reviewerId = assertNonEmptyText(params.reviewerId, "reviewerId");
    const reason = assertNonEmptyText(params.reason, "reason");
    const score = assertValidIntegerScore(params.score);
    return this.runner._applyReviewTransition(params.jobId, (job) => {
      if (job.state !== "failed") {
        throw new Error(`Manual grading after operational failure requires "failed" state, got "${job.state}"`);
      }
      job.reviewHistory.push({
        action: "manual_after_failure",
        reviewerId,
        previousScore: null,
        approvedScore: score,
        reason,
        timestamp: this.nowIso(),
      });
      job.approvedScore = score;
      job.reviewDecision = "manual_after_failure";
      job.state = "approved";
    });
  }
}
