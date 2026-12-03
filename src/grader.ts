import { NoObjectGeneratedError, NoOutputGeneratedError } from "ai";
import { trackedGenerateText, recordStructuredOutputFailure } from "./telemetry";
import { getModel } from "./model";
import type { Question } from "./data";
import { resolveRubric } from "./rubric";
import { candidateMessages } from "./candidate-policy";
import { assessmentOutput, isAssessment } from "./assessment";

export type GradeResult = {
  score: number | null; // 0-4, or null if we couldn't read a score
  raw: string; // model text, or serialized assessment/safe diagnostic when unavailable
};

// We run this exact function on answers you haven't seen.
// Change anything inside it, but keep the name, inputs, and return shape.
export async function gradeAnswer(question: Question, answer: string): Promise<GradeResult> {
  const messages = candidateMessages(question, answer, resolveRubric(question));
  let result: Awaited<ReturnType<typeof trackedGenerateText>>;
  try {
    result = await trackedGenerateText({ model: getModel(), ...messages, output: assessmentOutput });
  } catch (error) {
    if (!NoObjectGeneratedError.isInstance(error)) throw error;
    // This is a generated-output validation failure, not an API failure. The SDK
    // throws before returning its result but retains response usage on this error.
    recordStructuredOutputFailure(error);
    return { score: null, raw: error.text ?? '{"error":"invalid_structured_output"}' };
  }

  const text = typeof result.text === "string" && result.text.length > 0 ? result.text : null;
  let assessment: unknown;
  try {
    assessment = result.output;
  } catch (error) {
    // A successful call may expose no final structured output (e.g. refusal).
    if (!NoOutputGeneratedError.isInstance(error) && !NoObjectGeneratedError.isInstance(error)) throw error;
    return { score: null, raw: text ?? '{"error":"no_structured_output"}' };
  }
  if (!isAssessment(assessment)) return { score: null, raw: text ?? '{"error":"invalid_structured_assessment"}' };
  return { score: assessment.score, raw: text ?? JSON.stringify(assessment) };
}
