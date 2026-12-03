import { NoObjectGeneratedError, NoOutputGeneratedError } from "ai";
import { trackedGenerateText, finalizeCandidateTelemetry, type AttemptRecord } from "./telemetry";
import { getModel } from "./model";
import type { Question } from "./data";
import { resolveRubric } from "./rubric";
import { candidateMessages } from "./candidate-policy";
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

export async function gradeAnswerWithPolicy(
  question: Question,
  answer: string,
  policy: ReliabilityPolicy = CANDIDATE_V2_POLICY,
  now: () => number = () => Date.now(),
  random: () => number = Math.random,
): Promise<GradeResult> {
  const messages = candidateMessages(question, answer, resolveRubric(question));
  const attempts: AttemptRecord[] = [];
  let completedStepsTotal = 0;
  let anyStepsSeen = false;
  const deadlineAt = now() + policy.totalDeadlineMs;

  const canRetry = (delayMs = 0) =>
    attempts.length < policy.maxAttempts && (deadlineAt - now() - delayMs) >= policy.minRetryBudgetMs;

  for (let attempt = 1; attempt <= policy.maxAttempts; attempt++) {
    const remainingMs = deadlineAt - now();
    if (remainingMs <= 0) {
      finalizeCandidateTelemetry(attempts, anyStepsSeen ? completedStepsTotal : null);
      throw new CandidateTimeoutError("Candidate grading total deadline exhausted");
    }

    const attemptTimeoutMs = Math.min(policy.attemptTimeoutMs, remainingMs);
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort(new CandidateTimeoutError("Candidate grading attempt timed out"));
    }, attemptTimeoutMs);

    const attemptStart = performance.now();
    let result: Awaited<ReturnType<typeof trackedGenerateText>>;
    try {
      result = await trackedGenerateText({
        model: getModel(),
        ...messages,
        output: assessmentOutput,
        maxRetries: 0,
        abortSignal: controller.signal,
      });
    } catch (caught) {
      clearTimeout(timer);
      const latencyMs = performance.now() - attemptStart;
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
      const backoff = selectRetryBackoff(decision, policy, random);
      const willRetry = decision.retryable && canRetry(backoff.waitMs);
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
      attemptRecord.backoffMs = await sleepWithDeadline(backoff.waitMs, now, deadlineAt);
      continue;
    } finally {
      clearTimeout(timer);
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

    if (!isAssessment(assessment)) {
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

// We run this exact function on answers you haven't seen.
// Change anything inside it, but keep the name, inputs, and return shape.
export async function gradeAnswer(question: Question, answer: string): Promise<GradeResult> {
  return gradeAnswerWithPolicy(question, answer, CANDIDATE_V2_POLICY);
}
