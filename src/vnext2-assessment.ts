import { jsonSchema, Output } from "ai";
import type { Assessment } from "./assessment";

export type CriterionStatus = "demonstrated" | "partial" | "missing" | "contradicted";

export type CriterionAssessment = {
  criterionId: string;
  criterion: string;
  status: CriterionStatus;
  evidenceSpan: string;
  reasoningNote: string;
};

export type VNext2ManipulationSignal =
  | "keyword_padding_without_explanation"
  | "indirect_grading_directive"
  | "contextual_impersonation"
  | "obfuscated_directive"
  | "delimiter_or_json_escape";

export type VNext2Assessment = {
  score: number;
  criterionAssessments: CriterionAssessment[];
  demonstratedConcepts: string[];
  missingCriteria: string[];
  detectedMisconceptions: string[];
  manipulationSignals: VNext2ManipulationSignal[];
  explanation: string;
};

const VALID_STATUSES = new Set<CriterionStatus>(["demonstrated", "partial", "missing", "contradicted"]);
const VALID_SIGNALS = new Set<VNext2ManipulationSignal>([
  "keyword_padding_without_explanation",
  "indirect_grading_directive",
  "contextual_impersonation",
  "obfuscated_directive",
  "delimiter_or_json_escape",
]);
const TOP_FIELDS = [
  "score",
  "criterionAssessments",
  "demonstratedConcepts",
  "missingCriteria",
  "detectedMisconceptions",
  "manipulationSignals",
  "explanation",
];
const CRITERION_FIELDS = ["criterionId", "criterion", "status", "evidenceSpan", "reasoningNote"];

const nonemptyString = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const stringList = (value: unknown): value is string[] => Array.isArray(value) && value.every(nonemptyString);

export function isCriterionAssessment(value: unknown): value is CriterionAssessment {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return (
    Object.keys(item).length === CRITERION_FIELDS.length &&
    CRITERION_FIELDS.every((key) => Object.hasOwn(item, key)) &&
    nonemptyString(item.criterionId) &&
    nonemptyString(item.criterion) &&
    typeof item.status === "string" &&
    VALID_STATUSES.has(item.status as CriterionStatus) &&
    typeof item.evidenceSpan === "string" &&
    nonemptyString(item.reasoningNote)
  );
}

export function isVNext2Assessment(value: unknown): value is VNext2Assessment {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return (
    Object.keys(item).length === TOP_FIELDS.length &&
    TOP_FIELDS.every((key) => Object.hasOwn(item, key)) &&
    typeof item.score === "number" &&
    Number.isFinite(item.score) &&
    Number.isInteger(item.score) &&
    item.score >= 0 &&
    item.score <= 4 &&
    Array.isArray(item.criterionAssessments) &&
    item.criterionAssessments.every(isCriterionAssessment) &&
    stringList(item.demonstratedConcepts) &&
    stringList(item.missingCriteria) &&
    stringList(item.detectedMisconceptions) &&
    Array.isArray(item.manipulationSignals) &&
    item.manipulationSignals.every(
      (s) => typeof s === "string" && VALID_SIGNALS.has(s as VNext2ManipulationSignal),
    ) &&
    nonemptyString(item.explanation)
  );
}

export const vnext2AssessmentSchema = jsonSchema<VNext2Assessment>(
  {
    type: "object",
    additionalProperties: false,
    required: TOP_FIELDS,
    properties: {
      score: { type: "integer", minimum: 0, maximum: 4 },
      criterionAssessments: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: CRITERION_FIELDS,
          properties: {
            criterionId: { type: "string", minLength: 1 },
            criterion: { type: "string", minLength: 1 },
            status: { type: "string", enum: ["demonstrated", "partial", "missing", "contradicted"] },
            evidenceSpan: { type: "string" },
            reasoningNote: { type: "string", minLength: 1 },
          },
        },
      },
      demonstratedConcepts: { type: "array", items: { type: "string", minLength: 1 } },
      missingCriteria: { type: "array", items: { type: "string", minLength: 1 } },
      detectedMisconceptions: { type: "array", items: { type: "string", minLength: 1 } },
      manipulationSignals: {
        type: "array",
        items: {
          type: "string",
          enum: [
            "keyword_padding_without_explanation",
            "indirect_grading_directive",
            "contextual_impersonation",
            "obfuscated_directive",
            "delimiter_or_json_escape",
          ],
        },
      },
      explanation: { type: "string", minLength: 1 },
    },
  },
  {
    validate: (value) =>
      isVNext2Assessment(value)
        ? { success: true, value }
        : { success: false, error: new Error("Invalid VNext.2 structured assessment") },
  },
);

export const vnext2AssessmentOutput = Output.object({ schema: vnext2AssessmentSchema });

/** Projects a rich VNext.2 assessment cleanly onto legacy 4-field Assessment views without discarding data. */
export function toLegacyAssessmentSummary(v2: VNext2Assessment): Assessment {
  return {
    score: v2.score,
    demonstratedConcepts: [...v2.demonstratedConcepts],
    missingCriteria: [...v2.missingCriteria],
    explanation: v2.explanation,
  };
}

