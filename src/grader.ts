import type { LanguageModel, Output } from "ai";
import { NoObjectGeneratedError, NoOutputGeneratedError } from "ai";
import { trackedGenerateText, finalizeCandidateTelemetry, type AttemptRecord } from "./telemetry";
import { getModel } from "./model";
import type { Question } from "./data";
import { resolveRubric, type ResolvedRubric } from "./rubric";
import {
  CANDIDATE_PROFILES,
  DEFAULT_CANDIDATE_PROFILE_NAME,
  candidateMessages,
  resolveCandidateProfile,
  type CandidateGenerationProfile,
} from "./candidate-policy";
import { assessmentOutput, isAssessment } from "./assessment";
import {
  CANDIDATE_V2_POLICY,
  CandidateTimeoutError,
  attemptUsageFromError,
  classifyRetryEligibility,
  isSafetyRefusal,
  selectRetryBackoff,
  sleepWithDeadline,
  toAttemptRecord,
  type ReliabilityPolicy,
} from "./candidate-reliability";

export type GradeResult = {
  score: number | null; // 0-4, or null if we couldn't read a score
  raw: string; // model text, or serialized assessment/safe diagnostic when unavailable
};

export type StructuredCallProfile = {
  temperature?: number;
  maxOutputTokens?: number;
  thinkingLevel?: "minimal" | "low" | "medium" | "high";
};

export async function executeResilientStructuredCall<T extends { score: number }>(params: {
  messages: {
    system: string;
    messages: Array<{ role: "user"; content: string }>;
  };
  output: ReturnType<typeof Output.object<T>>;
  validateOutput: (value: unknown) => value is T;
  policy: ReliabilityPolicy;
  now?: () => number;
  random?: () => number;
  profile?: StructuredCallProfile;
  sharedDeadlineAt?: number;
  externalSignal?: AbortSignal;
  modelOverride?: LanguageModel;
  onAttemptStart?: () => void;
}): Promise<GradeResult> {
  const now = params.now ?? (() => Date.now());
  const random = params.random ?? Math.random;
  const { policy, profile, sharedDeadlineAt, externalSignal, modelOverride, onAttemptStart } = params;
  const attempts: AttemptRecord[] = [];
  let completedStepsTotal = 0;
  let anyStepsSeen = false;
  const deadlineAt = Math.min(now() + policy.totalDeadlineMs, sharedDeadlineAt ?? Infinity);

  const canRetry = (delayMs = 0) =>
    !externalSignal?.aborted &&
    attempts.length < policy.maxAttempts &&
    (deadlineAt - now() - delayMs) >= policy.minRetryBudgetMs;

  for (let attempt = 1; attempt <= policy.maxAttempts; attempt++) {
    if (externalSignal?.aborted) {
      finalizeCandidateTelemetry(attempts, anyStepsSeen ? completedStepsTotal : null);
      throw externalSignal.reason instanceof Error ? externalSignal.reason : new CandidateTimeoutError("Candidate grading cancelled");
    }
    const remainingMs = deadlineAt - now();
    if (remainingMs <= 0) {
      finalizeCandidateTelemetry(attempts, anyStepsSeen ? completedStepsTotal : null);
      throw new CandidateTimeoutError("Candidate grading total deadline exhausted");
    }

    const attemptTimeoutMs = Math.min(policy.attemptTimeoutMs, remainingMs);
    const controller = new AbortController();
    let timedOut = false;
    const onExternalAbort = () => controller.abort(externalSignal?.reason ?? new CandidateTimeoutError("Candidate grading cancelled"));
    if (externalSignal) externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort(new CandidateTimeoutError("Candidate grading attempt timed out"));
    }, attemptTimeoutMs);

    const attemptStart = performance.now();
    onAttemptStart?.();
    let result: Awaited<ReturnType<typeof trackedGenerateText>>;
    try {
      result = await trackedGenerateText({
        model: modelOverride ?? getModel(),
        ...params.messages,
        output: params.output as never,
        maxRetries: 0,
        abortSignal: controller.signal,
        ...(profile?.temperature !== undefined ? { temperature: profile.temperature } : {}),
        ...(profile?.maxOutputTokens !== undefined ? { maxOutputTokens: profile.maxOutputTokens } : {}),
        ...(profile?.thinkingLevel !== undefined
          ? { providerOptions: { google: { thinkingConfig: { thinkingLevel: profile.thinkingLevel } } } }
          : {}),
      });
    } catch (caught) {
      clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener("abort", onExternalAbort);
      const latencyMs = performance.now() - attemptStart;
      if (externalSignal?.aborted) {
        const cancelError = externalSignal.reason instanceof Error ? externalSignal.reason : new CandidateTimeoutError("Candidate grading cancelled");
        attempts.push(toAttemptRecord({
          attempt,
          outcome: "timeout",
          httpStatus: null,
          finishReason: null,
          responseModel: null,
          usage: undefined,
          latencyMs,
          retryAfterMs: null,
          retryable: false,
          reason: "cancelled",
          backoffMs: 0,
          backoffSource: "none",
        }));
        finalizeCandidateTelemetry(attempts, anyStepsSeen ? completedStepsTotal : null);
        throw cancelError;
      }
      if (NoObjectGeneratedError.isInstance(caught)) {
        const meta = attemptUsageFromError(caught);
        const refusal = isSafetyRefusal(meta.finishReason);
        attempts.push(toAttemptRecord({
          attempt,
          outcome: refusal ? "safety_refusal" : "invalid_structured_output",
          httpStatus: null,
          finishReason: meta.finishReason,
          responseModel: meta.responseModel,
          usage: meta.usage,
          latencyMs,
          retryAfterMs: null,
          retryable: !refusal,
        }));
        if (!refusal && canRetry()) continue;
        finalizeCandidateTelemetry(attempts, anyStepsSeen ? completedStepsTotal : null);
        return { score: null, raw: caught.text ?? (refusal ? '{"error":"safety_refusal"}' : '{"error":"invalid_structured_output"}') };
      }

      const effectiveError = timedOut ? new CandidateTimeoutError("Candidate grading attempt timed out") : caught;
      const decision = classifyRetryEligibility(effectiveError, now());
      const backoff = selectRetryBackoff(decision, policy, random, attempt);
      const willRetry = attempt < policy.maxAttempts && decision.retryable && canRetry(backoff.waitMs);
      const attemptRecord = toAttemptRecord({
        attempt,
        outcome: decision.reason === "timeout" ? "timeout" : "api_error",
        httpStatus: decision.httpStatus,
        finishReason: null,
        responseModel: null,
        usage: undefined,
        latencyMs,
        retryAfterMs: decision.retryAfterMs,
        retryable: decision.retryable,
        reason: decision.reason,
        backoffMs: 0,
        backoffSource: willRetry ? backoff.source : "none",
      });
      attempts.push(attemptRecord);

      if (!willRetry) {
        finalizeCandidateTelemetry(attempts, anyStepsSeen ? completedStepsTotal : null);
        throw effectiveError;
      }
      attemptRecord.backoffMs = await sleepWithDeadline(backoff.waitMs, now, deadlineAt, externalSignal);
      continue;
    } finally {
      clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener("abort", onExternalAbort);
    }

    const latencyMs = performance.now() - attemptStart;
    if (result.steps) {
      anyStepsSeen = true;
      completedStepsTotal += result.steps.length;
    }
    const usage = result.totalUsage ?? result.usage;
    const finishReason = result.finishReason ?? null;
    const responseModel = result.response?.modelId ?? null;
    const text = typeof result.text === "string" && result.text.length > 0 ? result.text : null;

    if (isSafetyRefusal(finishReason)) {
      attempts.push(toAttemptRecord({
        attempt,
        outcome: "safety_refusal",
        httpStatus: null,
        finishReason,
        responseModel,
        usage,
        latencyMs,
        retryAfterMs: null,
        retryable: false,
      }));
      finalizeCandidateTelemetry(attempts, anyStepsSeen ? completedStepsTotal : null);
      return { score: null, raw: text ?? '{"error":"safety_refusal"}' };
    }

    let assessment: unknown;
    try {
      assessment = result.output;
    } catch (error) {
      if (!NoOutputGeneratedError.isInstance(error) && !NoObjectGeneratedError.isInstance(error)) {
        finalizeCandidateTelemetry(attempts, anyStepsSeen ? completedStepsTotal : null);
        throw error;
      }
      attempts.push(toAttemptRecord({
        attempt,
        outcome: NoObjectGeneratedError.isInstance(error) ? "invalid_structured_output" : "no_structured_output",
        httpStatus: null,
        finishReason,
        responseModel,
        usage,
        latencyMs,
        retryAfterMs: null,
        retryable: true,
      }));
      if (canRetry()) continue;
      finalizeCandidateTelemetry(attempts, anyStepsSeen ? completedStepsTotal : null);
      return { score: null, raw: text ?? '{"error":"no_structured_output"}' };
    }

    if (!params.validateOutput(assessment)) {
      attempts.push(toAttemptRecord({
        attempt,
        outcome: "invalid_structured_output",
        httpStatus: null,
        finishReason,
        responseModel,
        usage,
        latencyMs,
        retryAfterMs: null,
        retryable: true,
      }));
      if (canRetry()) continue;
      finalizeCandidateTelemetry(attempts, anyStepsSeen ? completedStepsTotal : null);
      return { score: null, raw: text ?? '{"error":"invalid_structured_assessment"}' };
    }

    attempts.push(toAttemptRecord({
      attempt,
      outcome: "valid",
      httpStatus: null,
      finishReason,
      responseModel,
      usage,
      latencyMs,
      retryAfterMs: null,
      retryable: false,
    }));
    finalizeCandidateTelemetry(attempts, anyStepsSeen ? completedStepsTotal : null);
    return { score: assessment.score, raw: text ?? JSON.stringify(assessment) };
  }

  finalizeCandidateTelemetry(attempts, anyStepsSeen ? completedStepsTotal : null);
  throw new CandidateTimeoutError("Candidate grading attempt budget exhausted");
}

export async function gradeAnswerWithPolicy(
  question: Question,
  answer: string,
  policy: ReliabilityPolicy = CANDIDATE_V2_POLICY,
  now: () => number = () => Date.now(),
  random: () => number = Math.random,
  profile: CandidateGenerationProfile = CANDIDATE_PROFILES[DEFAULT_CANDIDATE_PROFILE_NAME],
  rubric: ResolvedRubric = resolveRubric(question),
  sharedDeadlineAt?: number,
  externalSignal?: AbortSignal,
  modelOverride?: LanguageModel,
  onAttemptStart?: () => void,
): Promise<GradeResult> {
  return executeResilientStructuredCall({
    messages: candidateMessages(question, answer, rubric, profile.policyMode),
    output: assessmentOutput,
    validateOutput: isAssessment,
    policy,
    now,
    random,
    profile,
    sharedDeadlineAt,
    externalSignal,
    modelOverride,
    onAttemptStart,
  });
}

export async function gradeAnswerWithProfile(
  question: Question,
  answer: string,
  profileName?: string,
): Promise<GradeResult> {
  if (profileName === "vnext3") {
    const { gradeAnswerVNext3 } = await import("./vnext3-grader");
    return gradeAnswerVNext3(question, answer);
  }
  if (profileName === "vnext2") {
    const { gradeAnswerVNext2 } = await import("./vnext2-grader");
    return gradeAnswerVNext2(question, answer);
  }
  if (resolveCandidateProfile(profileName).name === 'vnext') {
    const { gradeAnswerVNext } = await import('./vnext-grader');
    return gradeAnswerVNext(question, answer);
  }
  if (resolveCandidateProfile(profileName).name === 'v4') {
    const { gradeAnswerV4 } = await import('./selective-verification');
    const { V4_VERIFICATION_ENABLED } = await import('./v4-config');
    return gradeAnswerV4(question, answer, { verification: V4_VERIFICATION_ENABLED });
  }
  return gradeAnswerWithPolicy(
    question,
    answer,
    CANDIDATE_V2_POLICY,
    () => Date.now(),
    Math.random,
    resolveCandidateProfile(profileName),
  );
}

// We run this exact function on answers you haven't seen.
// Change anything inside it, but keep the name, inputs, and return shape.
export async function gradeAnswer(question: Question, answer: string): Promise<GradeResult> {
  return gradeAnswerWithProfile(question, answer);
}
