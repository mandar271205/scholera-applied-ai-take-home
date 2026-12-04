import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolveRubric, resolveTrustedCustomRubric } from "../src/rubric";
import { validateQuestions, type Question } from "../src/data";
import { candidateMessages } from "../src/candidate-policy";

const officialQuestions: Question[] = JSON.parse(readFileSync(new URL("../data/questions.json", import.meta.url), "utf8"));

describe("Generalized custom rubric support", () => {
  it("supports complete 0-4 custom rubrics across multiple academic domains (structured & markdown)", () => {
    const bio: Question = {
      id: "bio-1",
      text: "Why do enzymes accelerate reactions without being consumed?",
      rubricSummary: "Lower activation energy and return unchanged.",
      rubric: {
        questionText: "Why do enzymes accelerate reactions without being consumed?",
        bands: {
          0: "Blank or unrelated claim.",
          1: "Mentions enzymes speed reactions only.",
          2: "Mentions lowering activation energy OR reusability.",
          3: "Explains both activation energy reduction and catalytic reusability cleanly.",
          4: "Full mechanistic explanation including transition-state stabilization and unchanged enzyme recovery.",
        },
        mandatoryCriteria: ["Lowering activation energy", "Catalyst remains unchanged"],
        acceptableAlternatives: ["Alternative phrasing mentioning stabilization of transition state or substrate binding"],
      },
    };
    const resolvedBio = resolveRubric(bio);
    expect(resolvedBio.source).toBe("custom");
    expect(resolvedBio.reason).toBe("matched_custom_rubric");
    for (const band of [0, 1, 2, 3, 4]) expect(resolvedBio.text).toContain(`- **${band}:**`);
    expect(resolvedBio.text).toContain("Acceptable alternative explanations");

    const econ: Question = {
      id: "econ-1",
      text: "Explain why price ceilings below equilibrium create shortages.",
      rubricSummary: "Quantity demanded exceeds quantity supplied.",
      rubric: [
        "## Econ. Explain why price ceilings below equilibrium create shortages.",
        "- **0:** No relevant economic mechanism.",
        "- **1:** Vague mention of supply/demand or low prices.",
        "- **2:** States demand rises or supply falls at lower price.",
        "- **3:** Connects binding ceiling to Qd > Qs shortage.",
        "- **4:** Explains binding cap below market-clearing price causing excess demand and persistent shortage.",
      ].join("\n"),
    };
    const resolvedEcon = resolveRubric(econ);
    expect(resolvedEcon.source).toBe("custom");
    expect(resolvedEcon.reason).toBe("matched_custom_rubric");
    expect(candidateMessages(econ, "Student response", resolvedEcon, "standard-concise").system).toContain("full custom score-level rubric");
  });

  it("handles question ID collisions without substituting an unrelated official rubric", () => {
    const colliding: Question = {
      id: "q1",
      text: "Explain osmotic pressure across a semipermeable membrane.",
      rubricSummary: "Solvent moves toward higher solute concentration.",
    };
    const resolved = resolveRubric(colliding);
    expect(resolved).toEqual({
      source: "summary",
      reason: "unfamiliar_question",
      text: colliding.rubricSummary,
    });
    expect(resolved.text).not.toContain("hash");
  });

  it("rejects mismatched question heading or questionText inside a custom rubric", () => {
    const q: Question = {
      id: "os-1",
      text: "What causes a deadlock in a mutex system?",
      rubricSummary: "Mutual exclusion, hold-and-wait, no preemption, circular wait.",
      rubric: {
        questionText: "Explain B-tree splitting.",
        bands: { 0: "a", 1: "b", 2: "c", 3: "d", 4: "e" },
      },
    };
    expect(resolveRubric(q)).toEqual({
      source: "summary",
      reason: "mismatched_question_rubric",
      text: q.rubricSummary,
    });

    const mdMismatch = resolveTrustedCustomRubric(q, "## Q9. Totally different topic\n- **0:** a\n- **1:** b\n- **2:** c\n- **3:** d\n- **4:** e");
    expect(mdMismatch).toEqual({
      source: "summary",
      reason: "mismatched_question_rubric",
      text: q.rubricSummary,
    });
  });

  it("rejects incomplete rubrics, duplicate bands, out-of-range score keys, and malformed inputs", () => {
    const base: Question = { id: "db-1", text: "Why use a B-tree index?", rubricSummary: "O(log n) search at write cost." };
    expect(resolveTrustedCustomRubric(base, { bands: { 0: "a", 1: "b", 3: "c", 4: "d" } }).reason).toBe("incomplete_score_bands");
    expect(resolveTrustedCustomRubric(base, { bands: { 0: "a", 1: "b", 2: "c", 3: "d", 4: "e", 5: "f" } }).reason).toBe("malformed_custom_rubric");
    expect(resolveTrustedCustomRubric(base, "- **0:** x\n- **1:** y\n- **1:** dup\n- **3:** z\n- **4:** w").reason).toBe("incomplete_score_bands");
    expect(resolveTrustedCustomRubric(base, "   ").reason).toBe("malformed_custom_rubric");
    expect(resolveTrustedCustomRubric(base, { bands: { 0: " ", 1: "b", 2: "c", 3: "d", 4: "e" } }).reason).toBe("incomplete_score_bands");
    expect(resolveTrustedCustomRubric(base, "## Q1. Why use a B-tree index?\n- **0:** a\n- **1:** b\n- **2:** c\n- **3:** d\n- **4:** e\n## Q2. Extra section\n- **0:** a").reason).toBe("malformed_custom_rubric");
    expect(resolveTrustedCustomRubric(base, "- **-1:** neg\n- **0:** a\n- **1:** b\n- **2:** c\n- **3:** d\n- **4:** e").reason).toBe("malformed_custom_rubric");
    expect(resolveTrustedCustomRubric(base, "- **0:** a\n- **1:** b\n- **2.5:** half\n- **3:** d\n- **4:** e").reason).toBe("malformed_custom_rubric");
  });

  it("preserves original Q1-Q3 official resolution and validates Question array schema safely", () => {
    for (const q of officialQuestions) {
      expect(resolveRubric(q).source).toBe("official");
      expect(resolveRubric(q).reason).toBe("matched_question_text");
    }
    expect(() => validateQuestions([{ id: "c1", text: "Q?", rubricSummary: "S", rubric: ["invalid-array"] }])).toThrow("rubric must be a string or object");
  });
});
