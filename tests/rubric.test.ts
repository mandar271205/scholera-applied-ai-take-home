import { describe, expect, it } from "vitest";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveRubric } from "../src/rubric";
import type { Question } from "../src/data";

const questions: Question[] = JSON.parse(readFileSync(new URL("../data/questions.json", import.meta.url), "utf8"));
const markdown = readFileSync(new URL("../data/rubric.md", import.meta.url), "utf8").replace(/\r\n/g, "\n");

describe("official rubric resolution", () => {
  it.each(questions)("provides the complete, exclusive official section for $id", question => {
    const resolved = resolveRubric(question);
    const section = markdown.split(/^## /m).find(part => part.startsWith(question.id.toUpperCase() + ". "))!;
    const expected = section.slice(section.indexOf("\n") + 1).trim();
    expect(resolved).toEqual({ source: "official", reason: "matched_question_text", text: expected });
    for (const band of [0, 1, 2, 3, 4]) expect(resolved.text).toContain(`- **${band}:**`);
    for (const other of questions.filter(q => q.id !== question.id)) expect(resolved.text).not.toContain(other.text);
  });
  it("matches normalized question content rather than requiring the original ID", () => {
    const question = { ...questions[1], id: "external-id", text: `  ${questions[1].text.toUpperCase().replaceAll(" ", "\r\n ")}  ` };
    expect(resolveRubric(question).text).toBe(resolveRubric(questions[1]).text);
  });
  it("falls back for unfamiliar content even when its ID collides with a known question", () => {
    const custom = { id: "q1", text: "Explain why the sky appears blue.", rubricSummary: "Scattering of shorter wavelengths." };
    expect(resolveRubric(custom)).toEqual({ source: "summary", reason: "unfamiliar_question", text: custom.rubricSummary });
  });
  it("preserves custom summaries and refuses fuzzy subject-only matching", () => {
    const custom = { id: "custom", text: "Compare two hash functions.", rubricSummary: "Discuss distribution and computational expense." };
    expect(resolveRubric(custom).text).toBe(custom.rubricSummary);
    expect(resolveRubric(custom).source).toBe("summary");
  });
  it("reads the official rubric independently of the current working directory", () => {
    const before = process.cwd();
    try {
      process.chdir(mkdtempSync(join(tmpdir(), "scholera-rubric-cwd-")));
      expect(resolveRubric(questions[2]).source).toBe("official");
    } finally { process.chdir(before); }
  });
  it("treats CRLF and LF equivalently", () => {
    expect(resolveRubric(questions[0], () => markdown.replace(/\n/g, "\r\n"))).toEqual(resolveRubric(questions[0], () => markdown));
  });
  it("uses an explicit fallback when the official file is unavailable", () => {
    expect(resolveRubric(questions[0], () => { throw new Error("synthetic missing file"); })).toEqual({
      source: "summary", reason: "rubric_unavailable", text: questions[0].rubricSummary,
    });
  });
  it("does not misrepresent an incomplete or duplicate-band rubric as complete", () => {
    const title = `## Q1. ${questions[0].text}\n`;
    const bands = [4, 3, 2, 1, 0].map(score => `- **${score}:** Synthetic criterion.`).join("\n");
    expect(resolveRubric(questions[0], () => title + bands.replace("- **2:**", "- **1:**")).reason).toBe("incomplete_score_bands");
    expect(resolveRubric(questions[0], () => title + "- **4:** Only one band.").source).toBe("summary");
  });
});
