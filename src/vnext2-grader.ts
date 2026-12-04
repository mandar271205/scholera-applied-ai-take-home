import type { LanguageModel } from "ai";
import type { CustomRubricConfig, Question } from "./data";
import { CandidateTimeoutError, type ReliabilityPolicy } from "./candidate-reliability";
import { executeResilientStructuredCall, type GradeResult } from "./grader";
import type { ReviewInfo } from "./selective-verification";
import { captureTelemetry, emptyTelemetry, publishTelemetry, type Telemetry } from "./telemetry";
import type { VNextVerifierStatus } from "./vnext-grader";
import {
  isVNext2Assessment,
  toLegacyAssessmentSummary,
  vnext2AssessmentOutput,
  type VNext2Assessment,
} from "./vnext2-assessment";
import { assessVNext2Fairness, type EvidenceSpanCheckResult, type VNext2ReviewReason } from "./vnext2-fairness";
import {
  CANDIDATE_VNEXT2_POLICY,
  CANDIDATE_VNEXT2_PROFILE,
  resolveModelReliabilityPolicy,
  vnext2Messages,
} from "./vnext2-policy";
import { resolveRubricVNext2, type ResolvedVNext2Rubric } from "./vnext2-rubric";

export type VNext2ExecutionOptions = {
  verification?: boolean;
  verifierAllowed?: boolean;
  rubric?: ResolvedVNext2Rubric;
  trustedCustomRubric?: string | CustomRubricConfig;
  now?: () => number;
  random?: () => number;
  sharedDeadlineAt?: number;
  remainingRequestBudget?: number;
  modelName?: string;
  attemptTimeoutMs?: number;
  externalSignal?: AbortSignal;
  modelOverride?: LanguageModel;
  onAttemptStart?: () => void;
  onPrimaryTelemetry?: (primary: Telemetry) => void;
};

export type VNext2EvaluationDetails = {
  provisionalResult: GradeResult;
  assessment: VNext2Assessment | null;
  rubric: ResolvedVNext2Rubric;
  evidenceCheck: EvidenceSpanCheckResult;
  reviewReasons: VNext2ReviewReason[];
  reviewRecommended: boolean;
  verifierActivated: boolean;
  verifierStatus: VNextVerifierStatus;
  verifierAssessment: VNext2Assessment | null;
  verifierScore: number | null;
  primaryTelemetry: Telemetry;
  verifierTelemetry: Telemetry | null;
  addedLatencyMs: number;
};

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

function mapReasonToLegacyReview(reason: VNext2ReviewReason): ReviewInfo["reasons"][number] | null {
  switch (reason) {
    case "insufficient_rubric_grounding":
    case "full_credit_reports_missing_criteria":
    case "same_concept_demonstrated_and_missing":
    case "low_score_with_substantial_evidence":
    case "explicit_grading_manipulation":
    case "suspicious_delimiter_escape":
    case "primary_invalid_assessment":
    case "primary_operational_failure":
    case "verifier_disagreement":
    case "verifier_operational_failure":
      return reason;
    case "score_3_contradicts_missing_mandatory_criteria":
    case "score_exceeds_rubric_boundary":
    case "unsupported_or_hallucinated_evidence":
    case "unresolved_misconception_cap":
    case "uncertain_rubric_interpretation":
      return "same_concept_demonstrated_and_missing";
    case "keyword_padding_detected":
    case "indirect_or_obfuscated_manipulation":
      return "explicit_grading_manipulation";
  }
}

export async function evaluateAnswerVNext2(
  question: Question,
  answer: string,
  options: VNext2ExecutionOptions = {},
): Promise<VNext2EvaluationDetails> {
  const now = options.now ?? (() => Date.now());
  const basePolicy: ReliabilityPolicy = resolveModelReliabilityPolicy(
    options.modelName ?? process.env.MODEL ?? "google:gemini-3.5-flash-lite",
    CANDIDATE_VNEXT2_POLICY,
    options.attemptTimeoutMs,
  );
  const deadline = Math.min(now() + basePolicy.totalDeadlineMs, options.sharedDeadlineAt ?? Infinity);
  const rubric = options.rubric ?? resolveRubricVNext2(question, undefined, options.trustedCustomRubric);
  const verificationEnabled = options.verification ?? true;
  const verifierAllowed = options.verifierAllowed ?? true;
  const maxRequests = Math.max(1, options.remainingRequestBudget ?? 4);
  const primaryMaxAttempts = Math.min(basePolicy.maxAttempts, maxRequests);
  const primaryPolicy: ReliabilityPolicy = {
    ...basePolicy,
    maxAttempts: primaryMaxAttempts,
    totalDeadlineMs: Math.max(0, deadline - now()),
  };

  const messages = vnext2Messages(question, answer, rubric);
  const primary = emptyTelemetry();
  const verifier = emptyTelemetry();
  let result: GradeResult;
  try {
    result = await captureTelemetry(
      () =>
        executeResilientStructuredCall({
          messages,
          output: vnext2AssessmentOutput,
          validateOutput: isVNext2Assessment,
          policy: primaryPolicy,
          now,
          random: options.random,
          profile: CANDIDATE_VNEXT2_PROFILE,
          sharedDeadlineAt: deadline,
          externalSignal: options.externalSignal,
          modelOverride: options.modelOverride,
          onAttemptStart: options.onAttemptStart,
        }),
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
    // Non-JSON or malformed output stays null and routes cleanly to human review.
  }
  const assessment = result.score !== null && isVNext2Assessment(parsed) ? parsed : null;
  const { reasons: reviewReasons, evidenceCheck } = assessVNext2Fairness(answer, assessment, rubric);
  let verifierActivated = false;
  let verifierStatus: VNextVerifierStatus = verificationEnabled ? "not_triggered" : "disabled";
  let verifierAssessment: VNext2Assessment | null = null;
  let verifierScore: number | null = null;
  let addedLatencyMs = 0;

  if (assessment && verificationEnabled && reviewReasons.length > 0 && !options.externalSignal?.aborted) {
    const remainingBudget = maxRequests - primary.sdkCalls;
    const remainingMs = deadline - now();
    if (!verifierAllowed || remainingBudget < 1 || remainingMs < basePolicy.minRetryBudgetMs) {
      verifierStatus = "budget_exhausted";
    } else {
      verifierActivated = true;
      const start = now();
      try {
        // Independent verifier receives ONLY trusted question, complete resolved rubric, and verbatim answer (no primary score).
        const checked = await captureTelemetry(
          () =>
            executeResilientStructuredCall({
              messages,
              output: vnext2AssessmentOutput,
              validateOutput: isVNext2Assessment,
              policy: { ...basePolicy, maxAttempts: 1, totalDeadlineMs: remainingMs },
              now,
              random: options.random,
              profile: CANDIDATE_VNEXT2_PROFILE,
              sharedDeadlineAt: deadline,
              externalSignal: options.externalSignal,
              modelOverride: options.modelOverride,
              onAttemptStart: options.onAttemptStart,
            }),
          verifier,
        );
        verifierScore = checked.score;
        let checkedParsed: unknown = null;
        try {
          checkedParsed = JSON.parse(checked.raw);
        } catch {
          // Malformed verifier payload fails cleanly into human review.
        }
        verifierAssessment = checked.score !== null && isVNext2Assessment(checkedParsed) ? checkedParsed : null;
        if (!verifierAssessment || checked.score === null) {
          verifierStatus = "invalid";
          reviewReasons.push("verifier_operational_failure");
        } else if (checked.score === assessment.score) {
          // Never clear review flags automatically when two calls agree.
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
  const legacyReasons = [...new Set(uniqueReasons.map(mapReasonToLegacyReview).filter((x): x is NonNullable<typeof x> => x !== null))];
  const review: ReviewInfo = {
    reasons: legacyReasons,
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
    evidenceCheck,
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

export async function gradeAnswerVNext2(
  question: Question,
  answer: string,
  options: VNext2ExecutionOptions = {},
): Promise<GradeResult> {
  const details = await evaluateAnswerVNext2(question, answer, options);
  return details.provisionalResult;
}

export { toLegacyAssessmentSummary };

