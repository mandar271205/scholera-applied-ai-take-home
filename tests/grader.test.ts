import { describe, expect, it, vi } from "vitest";

// Swap the real model call for a fake reply so tests don't need an API key.
vi.mock("ai", async importOriginal => ({
  ...await importOriginal<typeof import("ai")>(),
  generateText: vi.fn(async () => ({ output: { score: 3, demonstratedConcepts: ["Direct lookup"], missingCriteria: ["Collision causes"], explanation: "One required detail is missing." } })),
}));
vi.mock("../src/model", () => ({ getModel: () => "offline-mock" }));

const { gradeAnswer } = await import("../src/grader");

const question = { id: "q1", text: "Why is a hash table lookup usually fast?", rubricSummary: "hashing, collisions" };

describe("gradeAnswer", () => {
  it("preserves the public result shape with a validated structured assessment", async () => {
    const result = await gradeAnswer(question, "some answer");
    expect(result.score).toBe(3);
    expect(Object.keys(result).sort()).toEqual(["raw", "score"]);
    expect(JSON.parse(result.raw).score).toBe(3);
  });
});
