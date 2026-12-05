import { readFileSync } from "node:fs";

export type MisconceptionCap = {
  misconception: string;
  maxScore: number;
};

export type CriterionRequirementKind = "mandatory" | "optional" | "alternative";

export type CriterionRequirementSpec = {
  id: string;
  description: string;
  kind: CriterionRequirementKind;
  alternativeGroup?: string;
  requiredFromScore?: number;
};

export type CustomRubricConfig = {
  questionText?: string;
  bands?: Partial<Record<string, string>>;
  markdown?: string;
  mandatoryCriteria?: string[];
  acceptableAlternatives?: string[];
  commonMisconceptions?: string[];
  partialCreditDistinctions?: string[];
  misconceptionCaps?: MisconceptionCap[];
  gradingGuidance?: string;
  criterionSpecs?: CriterionRequirementSpec[];
  scoreBandRequirements?: Partial<Record<"1" | "2" | "3" | "4", string[]>>;
};

export type Question = {
  id: string;
  text: string;
  rubricSummary: string;
  rubric?: string | CustomRubricConfig;
};

export type StudentAnswer = {
  id: string;
  questionId: string;
  answer: string;
  professorScore: number;
};

export function loadQuestions(path = "data/questions.json"): Question[] {
  return validateQuestions(parseJson(readFileSync(path, "utf8"), path));
}

export function loadAnswers(path = "data/answers.jsonl"): StudentAnswer[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .flatMap((line, index) => line.trim() ? [parseJson(line, `${path}: line ${index + 1}`)] : [])
    .map((value, index) => validateAnswer(value, `${path}: record ${index + 1}`));
}

// Never include source text or parser exception messages: they may contain answers.
export function parseJson(text: string, location: string): unknown {
  try { return JSON.parse(text); }
  catch { throw new Error(`${location}: invalid JSON; check syntax at this location`); }
}
function record(value: unknown, location: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${location}: expected object`);
  return value as Record<string, unknown>;
}
function strings(value: Record<string, unknown>, fields: string[], location: string) {
  for (const field of fields) {
    if (typeof value[field] !== "string") throw new Error(`${location}: ${field} must be a string`);
    if ((field === "id" || field === "questionId") && !(value[field] as string).trim()) throw new Error(`${location}: ${field} must not be empty`);
  }
}
export function validateQuestions(value: unknown): Question[] {
  if (!Array.isArray(value)) throw new Error("questions: expected array");
  const ids = new Set<string>();
  return value.map((item, index) => {
    const location = `questions: record ${index + 1}`;
    const q = record(item, location);
    strings(q, ["id", "text", "rubricSummary"], location);
    if (ids.has(q.id as string)) throw new Error(`${location}: duplicate question ID`);
    if (q.rubric !== undefined && typeof q.rubric !== "string" && (!q.rubric || typeof q.rubric !== "object" || Array.isArray(q.rubric))) {
      throw new Error(`${location}: rubric must be a string or object when provided`);
    }
    ids.add(q.id as string);
    return q as unknown as Question;
  });
}
function validateAnswer(value: unknown, location: string): StudentAnswer {
  const a = record(value, location);
  strings(a, ["id", "questionId", "answer"], location);
  if (!Number.isInteger(a.professorScore) || (a.professorScore as number) < 0 || (a.professorScore as number) > 4) throw new Error(`${location}: professorScore must be an integer from 0 through 4`);
  return a as unknown as StudentAnswer;
}
export function validateDataset(questions: unknown, answers: unknown): { questions: Question[]; answers: StudentAnswer[] } {
  const qs = validateQuestions(questions);
  if (!Array.isArray(answers)) throw new Error("answers: expected array");
  const questionIds = new Set(qs.map(q => q.id));
  const ids = new Set<string>();
  const validated = answers.map((value, index) => {
    const location = `answers: record ${index + 1}`;
    const a = validateAnswer(value, location);
    if (ids.has(a.id)) throw new Error(`${location}: duplicate answer ID`);
    if (!questionIds.has(a.questionId)) throw new Error(`${location}: unknown question reference`);
    ids.add(a.id);
    return a;
  });
  return { questions: qs, answers: validated };
}
