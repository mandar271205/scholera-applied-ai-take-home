import { describe, expect, it } from "vitest";
import { loadQuestions } from "../src/data";
import { gradeAnswer } from "../src/grader";
import { OfflineTestNetworkGuardError } from "./setup-offline-guard";

describe("S8.5 Fail-Closed Automated Test Network-Isolation Guard", () => {
  it("blocks real Gemini API network calls even when API credentials exist in process.env", async () => {
    const prevKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    const prevModel = process.env.MODEL;
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = "AIzaSy-synthetic-offline-guard-test-key";
    process.env.MODEL = "google:gemini-3.5-flash-lite";
    try {
      const q1 = loadQuestions()[0]!;
      await expect(
        gradeAnswer(q1, "A hash table uses a hash function to map keys into buckets for O(1) average lookup."),
      ).rejects.toThrow(OfflineTestNetworkGuardError);
    } finally {
      if (prevKey === undefined) delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
      else process.env.GOOGLE_GENERATIVE_AI_API_KEY = prevKey;
      if (prevModel === undefined) delete process.env.MODEL;
      else process.env.MODEL = prevModel;
    }
  });

  it("blocks external HTTPS fetch calls directly while allowing loopback addresses", async () => {
    await expect(fetch("https://generativelanguage.googleapis.com/v1beta/models")).rejects.toThrow(
      OfflineTestNetworkGuardError,
    );
  });
});

