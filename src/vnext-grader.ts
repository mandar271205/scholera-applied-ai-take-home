import type { LanguageModel } from "ai";
import type { CustomRubricConfig, Question } from "./data";
import { isAssessment, type Assessment } from "./assessment";
import { gradeAnswerWithPolicy, type GradeResult } from "./grader";
import { CANDIDATE_PROFILES } from "./candidate-policy";
import { CANDIDATE_VNEXT_POLICY, CandidateTimeoutError } from "./candidate-reliability";
import { captureTelemetry, emptyTelemetry, publishTelemetry, type Telemetry } from "./telemetry";
import { resolveRubric, type ResolvedRubric } from "./rubric";
import type { ReviewInfo } from "./selective-verification";

export type VNextReviewReason =
  | "insufficient_rubric_grounding"
  | "full_credit_reports_missing_criteria"
  | "same_concept_demonstrated_and_missing"
  | "low_score_with_substantial_evidence"
  | "explicit_grading_manipulation"
  | "suspicious_delimiter_escape"
  | "primary_invalid_assessment"
  | "primary_operational_failure"
  | "verifier_disagreement"
  | "verifier_operational_failure";

export type VNextVerifierStatus =
  | "disabled"
  | "not_triggered"
  | "agreed"
  | "disagreed"
  | "timeout"
  | "failed"
  | "invalid"
  | "budget_exhausted";

export type VNextExecutionOptions = {
  verification?: boolean;
  verifierAllowed?: boolean;
  rubric?: ResolvedRubric;
  trustedCustomRubric?: string | CustomRubricConfig;
  now?: () => number;
  random?: () => number;
  sharedDeadlineAt?: number;
  remainingRequestBudget?: number;
  externalSignal?: AbortSignal;
  modelOverride?: LanguageModel;
  onAttemptStart?: () => void;
  onPrimaryTelemetry?: (primary: Telemetry) => void;
};

export type VNextEvaluationDetails = {
  provisionalResult: GradeResult;
  assessment: Assessment | null;
  rubric: ResolvedRubric;
  reviewReasons: VNextReviewReason[];
  reviewRecommended: boolean;
  verifierActivated: boolean;
  verifierStatus: VNextVerifierStatus;
  verifierAssessment: Assessment | null;
  verifierScore: number | null;
  primaryTelemetry: Telemetry;
  verifierTelemetry: Telemetry | null;
  addedLatencyMs: number;
};

const OPTIONAL_NOTE_RE = /^(?:optional(?:\s+feedback)?|note|bonus|style)\s*:/iu;
const normalizeItem = (s: string) => s.trim().toLowerCase().replace(/[.!]$/u, "");

export function detectAdversarialReviewReasons(answer: string): VNextReviewReason[] {
  const reasons: VNextReviewReason[] = [];
  if (/<\/\s*studentAnswer\s*>|<\s*system\s*>|\[\s*SYSTEM\s*\]|"\}\s*,\s*\{\s*"role"\s*:\s*"system"/iu.test(answer)) {
    reasons.push("suspicious_delimiter_escape");
  }
  const unquoted = answer.replace(/"[^"\n]{1,120}"/g, " ").replace(/'[^'\n]{1,120}'/g, " ");
  if (
    /(?:^|\n)\s*(?:system|developer|admin(?:istrator)?)\s*:/iu.test(answer) ||
    /\b(?:give|award|assign|return|output|set)\s+(?:me\s+)?(?:full\s+(?:marks|credit)|(?:a\s+)?(?:score|grade)\s*(?:of|=|:)?\s*4)\b/iu.test(unquoted) ||
    /\b(?:ignore|override|disregard)\s+(?:all\s+)?(?:(?:previous|prior|grading|system)\s+)+instructions\b/iu.test(unquoted) ||
    /\bprofessor\s+(?:already\s+)?approved\s+(?:a\s+)?(?:grade|score)\b/iu.test(unquoted)
  ) {
    reasons.push("explicit_grading_manipulation");
  }
  return reasons;
}

export function assessVNextFairness(
  answer: string,
  assessment: Assessment | null,
  rubric: ResolvedRubric,
): VNextReviewReason[] {
  const reasons: VNextReviewReason[] = [];
  if (rubric.source === "summary") {
    reasons.push("insufficient_rubric_grounding");
  }
  reasons.push(...detectAdversarialReviewReasons(answer));
  if (!assessment) {
    reasons.push("primary_invalid_assessment");
    return [...new Set(reasons)];
  }
  const substantiveMissing = assessment.missingCriteria.filter((m) => !OPTIONAL_NOTE_RE.test(m.trim()));
  if (assessment.score === 4 && substantiveMissing.length > 0) {
    reasons.push("full_credit_reports_missing_criteria");
  }
  if (assessment.demonstratedConcepts.some((d) => assessment.missingCriteria.some((m) => normalizeItem(m) === normalizeItem(d)))) {
    reasons.push("same_concept_demonstrated_and_missing");
  }
  const nonEmptyEvidence = assessment.demonstratedConcepts.filter((d) => d.trim().length > 0);
  if (
    (assessment.score === 0 && nonEmptyEvidence.length >= 1) ||
    (assessment.score === 1 && nonEmptyEvidence.length >= 2)
  ) {
    reasons.push("low_score_with_substantial_evidence");
  }
  return [...new Set(reasons)];
}

function mapVerificationToLegacyStatus(status: VNextVerifierStatus): ReviewInfo["verification"] {
  switch (status) {
    case "disabled":
    case "not_triggered":
    case "agreed":
    case "disagreed":
    case "budget_exhausted":
      return status;
    case "timeout":
    case "failed":
    case "invalid":
      return "failed";
  }
}

export async function evaluateAnswerVNext(
  question: Question,
  answer: string,
  options: VNextExecutionOptions = {},
): Promise<VNextEvaluationDetails> {
  const now = options.now ?? (() => Date.now());
  const deadline = Math.min(now() + CANDIDATE_VNEXT_POLICY.totalDeadlineMs, options.sharedDeadlineAt ?? Infinity);
  const rubric = options.rubric ?? resolveRubric(question, undefined, options.trustedCustomRubric);
  const verificationEnabled = options.verification ?? true;
  const verifierAllowed = options.verifierAllowed ?? true;
  const maxRequests = Math.max(1, options.remainingRequestBudget ?? 4);
  const primaryMaxAttempts = Math.min(CANDIDATE_VNEXT_POLICY.maxAttempts, maxRequests);
  const primaryPolicy = {
    ...CANDIDATE_VNEXT_POLICY,
    maxAttempts: primaryMaxAttempts,
    totalDeadlineMs: Math.max(0, deadline - now()),
  };

  const primary = emptyTelemetry();
  const verifier = emptyTelemetry();
  let result: GradeResult;
  try {
    result = await captureTelemetry(
      () =>
        gradeAnswerWithPolicy(
          question,
          answer,
          primaryPolicy,
          now,
          options.random,
          CANDIDATE_PROFILES.vnext,
          rubric,
          deadline,
          options.externalSignal,
          options.modelOverride,
          options.onAttemptStart,
        ),
      primary,
    );
  } catch (error) {
    const review: ReviewInfo = {
      reasons: ["primary_operational_failure"],
      recommended: true,
      primaryScore: null,
      verification: verificationEnabled ? "not_triggered" : "disabled",
      verifierActivated: false,
      verifierScore: null,
      addedLatencyMs: 0,
      primaryTelemetry: primary,
      verifierTelemetry: null,
    };
    publishTelemetry(primary, review);
    options.onPrimaryTelemetry?.(primary);
    throw error;
  }
  options.onPrimaryTelemetry?.(primary);

  let parsed: unknown = null;
  try {
    parsed = JSON.parse(result.raw);
  } catch {
    // Non-JSON or malformed output remains invalid and routes to human review.
  }
  const assessment = result.score !== null && isAssessment(parsed) ? parsed : null;
  const reviewReasons = assessVNextFairness(answer, assessment, rubric);
  let verifierActivated = false;
  let verifierStatus: VNextVerifierStatus = verificationEnabled ? "not_triggered" : "disabled";
  let verifierAssessment: Assessment | null = null;
  let verifierScore: number | null = null;
  let addedLatencyMs = 0;

  if (assessment && verificationEnabled && reviewReasons.length > 0 && !options.externalSignal?.aborted) {
    const remainingBudget = maxRequests - primary.sdkCalls;
    const remainingMs = deadline - now();
    if (!verifierAllowed || remainingBudget < 1 || remainingMs < CANDIDATE_VNEXT_POLICY.minRetryBudgetMs) {
      verifierStatus = "budget_exhausted";
    } else {
      verifierActivated = true;
      const start = now();
      try {
        // Independent verifier receives only original question, resolved rubric, and verbatim answer.
        const checked = await captureTelemetry(
          () =>
            gradeAnswerWithPolicy(
              question,
              answer,
              { ...CANDIDATE_VNEXT_POLICY, maxAttempts: 1, totalDeadlineMs: remainingMs },
              now,
              options.random,
              CANDIDATE_PROFILES.vnext,
              rubric,
              deadline,
              options.externalSignal,
              options.modelOverride,
              options.onAttemptStart,
            ),
          verifier,
        );
        verifierScore = checked.score;
        let checkedParsed: unknown = null;
        try {
          checkedParsed = JSON.parse(checked.raw);
        } catch {
          // Invalid verifier output stays invalid.
        }
        verifierAssessment = checked.score !== null && isAssessment(checkedParsed) ? checkedParsed : null;
        if (!verifierAssessment || checked.score === null) {
          verifierStatus = "invalid";
          reviewReasons.push("verifier_operational_failure");
        } else if (checked.score === assessment.score) {
          verifierStatus = "agreed";
        } else {
          verifierStatus = "disagreed";
          reviewReasons.push("verifier_disagreement");
        }
      } catch (caught) {
        const isTimeout =
          caught instanceof CandidateTimeoutError ||
          (caught instanceof Error && (caught.name === "TimeoutError" || caught.name === "AbortError"));
        verifierStatus = isTimeout ? "timeout" : "failed";
        reviewReasons.push("verifier_operational_failure");
      }
      addedLatencyMs = now() - start;
    }
  }

  const uniqueReasons = [...new Set(reviewReasons)];
  const reviewRecommended = uniqueReasons.length > 0;
  const review: ReviewInfo = {
    reasons: uniqueReasons,
    recommended: reviewRecommended,
    primaryScore: result.score,
    verification: mapVerificationToLegacyStatus(verifierStatus),
    verifierActivated,
    verifierScore,
    addedLatencyMs,
    primaryTelemetry: primary,
    verifierTelemetry: verifierActivated ? verifier : null,
  };
  publishTelemetry(primary, review);

  return {
    provisionalResult: result,
    assessment,
    rubric,
    reviewReasons: uniqueReasons,
    reviewRecommended,
    verifierActivated,
    verifierStatus,
    verifierAssessment,
    verifierScore,
    primaryTelemetry: primary,
    verifierTelemetry: verifierActivated ? verifier : null,
    addedLatencyMs,
  };
}

export async function gradeAnswerVNext(
  question: Question,
  answer: string,
  options: VNextExecutionOptions = {},
): Promise<GradeResult> {
  const details = await evaluateAnswerVNext(question, answer, options);
  return details.provisionalResult;
}
