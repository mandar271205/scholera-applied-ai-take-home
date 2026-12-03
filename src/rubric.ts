import { readFileSync } from "node:fs";
import type { Question } from "./data";

export type ResolvedRubric = {
  source: "official" | "summary";
  reason: "matched_question_text" | "unfamiliar_question" | "rubric_unavailable" | "incomplete_score_bands";
  text: string;
};

const normalizeQuestion = (text: string) => text.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();
const readOfficialRubric = () => readFileSync(new URL("../data/rubric.md", import.meta.url), "utf8");

// Match trusted question content, never the ID alone. Reads no answers or labels.
// Reader injection is for offline fixtures; the production path is module-relative.
export function resolveRubric(question: Question, readRubric = readOfficialRubric): ResolvedRubric {
  const fallback = (reason: ResolvedRubric["reason"]): ResolvedRubric => ({
    source: "summary", reason, text: question.rubricSummary,
  });
  let markdown: string;
  try {
    markdown = readRubric().replace(/\r\n/g, "\n");
  } catch {
    return fallback("rubric_unavailable");
  }
  const sections = [...markdown.matchAll(/^##[ \t]+Q\d+\.[ \t]+(.+)$/gm)];
  const index = sections.findIndex(section => normalizeQuestion(section[1]) === normalizeQuestion(question.text));
  if (index < 0) return fallback("unfamiliar_question");
  const section = sections[index];
  const text = markdown.slice(section.index! + section[0].length, sections[index + 1]?.index ?? markdown.length).trim();
  const bands = [...text.matchAll(/^- \*\*(\d+):\*\*/gm)].map(match => match[1]).sort();
  if (bands.join(",") !== "0,1,2,3,4") return fallback("incomplete_score_bands");
  return { source: "official", reason: "matched_question_text", text };
}
