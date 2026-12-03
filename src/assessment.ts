import { jsonSchema, Output } from "ai";

export type Assessment = {
  score: number;
  demonstratedConcepts: string[];
  missingCriteria: string[];
  explanation: string;
};

const fields = ["score", "demonstratedConcepts", "missingCriteria", "explanation"];
const nonemptyString = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const stringList = (value: unknown): value is string[] => Array.isArray(value) && value.every(nonemptyString);

export function isAssessment(value: unknown): value is Assessment {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return Object.keys(item).length === fields.length && fields.every(key => Object.hasOwn(item, key)) &&
    typeof item.score === "number" && Number.isFinite(item.score) && Number.isInteger(item.score) && item.score >= 0 && item.score <= 4 &&
    stringList(item.demonstratedConcepts) && stringList(item.missingCriteria) && nonemptyString(item.explanation);
}

export const assessmentSchema = jsonSchema<Assessment>({
  type: "object",
  additionalProperties: false,
  required: fields,
  properties: {
    score: { type: "integer", minimum: 0, maximum: 4 },
    demonstratedConcepts: { type: "array", items: { type: "string", minLength: 1 } },
    missingCriteria: { type: "array", items: { type: "string", minLength: 1 } },
    explanation: { type: "string", minLength: 1 },
  },
}, {
  validate: value => isAssessment(value)
    ? { success: true, value }
    : { success: false, error: new Error("Invalid candidate assessment structure") },
});

export const assessmentOutput = Output.object({ schema: assessmentSchema });
