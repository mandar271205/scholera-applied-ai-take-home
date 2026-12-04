import { readFileSync } from "node:fs";
import type { CustomRubricConfig, Question } from "./data";

export type ResolvedRubric = {
  source: "official" | "custom" | "summary";
  reason:
    | "matched_question_text"
    | "matched_custom_rubric"
    | "unfamiliar_question"
    | "rubric_unavailable"
    | "incomplete_score_bands"
    | "malformed_custom_rubric"
    | "mismatched_question_rubric";
  text: string;
};

const normalizeQuestion = (text: string) => text.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();
const readOfficialRubric = () => readFileSync(new URL("../data/rubric.md", import.meta.url), "utf8");
const REQUIRED_BANDS = ["0", "1", "2", "3", "4"] as const;

function parseMarkdownRubric(question: Question, raw: string, fallback: (reason: ResolvedRubric["reason"]) => ResolvedRubric): ResolvedRubric {
  const normalized = raw.replace(/\r\n/g, "\n").trim();
  if (!normalized) return fallback("malformed_custom_rubric");
  const headingMatches = [...normalized.matchAll(/^##[ \t]+(?:[A-Za-z0-9_-]+\.[ \t]+)?(.+)$/gm)];
  if (headingMatches.length > 1) {
    return fallback("malformed_custom_rubric");
  }
  const headingMatch = headingMatches[0] ?? null;
  if (headingMatch && normalizeQuestion(headingMatch[1]) !== normalizeQuestion(question.text)) {
    return fallback("mismatched_question_rubric");
  }
  const bandMatches = [...normalized.matchAll(/^[ \t]*(?:[-*][ \t]+)?(?:\*\*([-+]?\d+(?:\.\d+)?):\*\*|([-+]?\d+(?:\.\d+)?):)[ \t]*(.+)$/gm)];
  if (bandMatches.length === 0) return fallback("incomplete_score_bands");
  const seen: string[] = [];
  for (const m of bandMatches) {
    const scoreKey = m[1] ?? m[2];
    const body = m[3]?.trim() ?? "";
    if (!REQUIRED_BANDS.includes(scoreKey as (typeof REQUIRED_BANDS)[number])) {
      return fallback("malformed_custom_rubric");
    }
    if (!body) return fallback("incomplete_score_bands");
    seen.push(scoreKey);
  }
  if (seen.length !== 5 || [...seen].sort().join(",") !== "0,1,2,3,4") {
    return fallback("incomplete_score_bands");
  }
  const stripped = headingMatch
    ? normalized.slice(normalized.indexOf(headingMatch[0]) + headingMatch[0].length).trim()
    : normalized;
  return { source: "custom", reason: "matched_custom_rubric", text: stripped };
}

export function resolveTrustedCustomRubric(question: Question, customInput: string | CustomRubricConfig): ResolvedRubric {
  const fallback = (reason: ResolvedRubric["reason"]): ResolvedRubric => ({
    source: "summary", reason, text: question.rubricSummary,
  });
  if (typeof customInput === "string") {
    return parseMarkdownRubric(question, customInput, fallback);
  }
  if (!customInput || typeof customInput !== "object" || Array.isArray(customInput)) {
    return fallback("malformed_custom_rubric");
  }
  if (customInput.questionText !== undefined) {
    if (typeof customInput.questionText !== "string" || !customInput.questionText.trim()) {
      return fallback("malformed_custom_rubric");
    }
    if (normalizeQuestion(customInput.questionText) !== normalizeQuestion(question.text)) {
      return fallback("mismatched_question_rubric");
    }
  }
  if (customInput.markdown !== undefined) {
    if (typeof customInput.markdown !== "string") return fallback("malformed_custom_rubric");
    return parseMarkdownRubric(question, customInput.markdown, fallback);
  }
  if (!customInput.bands || typeof customInput.bands !== "object" || Array.isArray(customInput.bands)) {
    return fallback("incomplete_score_bands");
  }
  const bandKeys = Object.keys(customInput.bands);
  for (const key of bandKeys) {
    if (!REQUIRED_BANDS.includes(key as (typeof REQUIRED_BANDS)[number])) {
      return fallback("malformed_custom_rubric");
    }
  }
  const lines: string[] = [];
  for (const band of REQUIRED_BANDS) {
    const criterion = customInput.bands[band];
    if (typeof criterion !== "string" || !criterion.trim()) {
      return fallback("incomplete_score_bands");
    }
    lines.push(`- **${band}:** ${criterion.trim()}`);
  }
  if (customInput.mandatoryCriteria?.length) {
    const clean = customInput.mandatoryCriteria.filter((c): c is string => typeof c === "string" && c.trim().length > 0).map(c => c.trim());
    if (clean.length > 0) lines.push(`Mandatory criteria: ${clean.join("; ")}`);
  }
  if (customInput.acceptableAlternatives?.length) {
    const clean = customInput.acceptableAlternatives.filter((c): c is string => typeof c === "string" && c.trim().length > 0).map(c => c.trim());
    if (clean.length > 0) lines.push(`Acceptable alternative explanations: ${clean.join("; ")}`);
  }
  return { source: "custom", reason: "matched_custom_rubric", text: lines.join("\n") };
}

// Match trusted question content, never the ID alone. Reads no answers or labels.
// Reader injection is for offline fixtures; the production path is module-relative.
export function resolveRubric(
  question: Question,
  readRubric = readOfficialRubric,
  trustedCustomRubric?: string | CustomRubricConfig,
): ResolvedRubric {
  const fallback = (reason: ResolvedRubric["reason"]): ResolvedRubric => ({
    source: "summary", reason, text: question.rubricSummary,
  });
  let markdown: string;
  let officialMatched = false;
  let officialFailureReason: ResolvedRubric["reason"] | null = null;
  try {
    markdown = readRubric().replace(/\r\n/g, "\n");
    const sections = [...markdown.matchAll(/^##[ \t]+Q\d+\.[ \t]+(.+)$/gm)];
    const index = sections.findIndex(section => normalizeQuestion(section[1]) === normalizeQuestion(question.text));
    if (index >= 0) {
      const section = sections[index];
      const text = markdown.slice(section.index! + section[0].length, sections[index + 1]?.index ?? markdown.length).trim();
      const bands = [...text.matchAll(/^- \*\*(\d+):\*\*/gm)].map(match => match[1]).sort();
      if (bands.join(",") !== "0,1,2,3,4") {
        officialFailureReason = "incomplete_score_bands";
      } else {
        officialMatched = true;
        return { source: "official", reason: "matched_question_text", text };
      }
    }
  } catch {
    officialFailureReason = "rubric_unavailable";
  }

  const customSource = trustedCustomRubric ?? (readRubric === readOfficialRubric ? question.rubric : undefined);
  if (!officialMatched && customSource !== undefined) {
    return resolveTrustedCustomRubric(question, customSource);
  }
  return fallback(officialFailureReason ?? "unfamiliar_question");
}
