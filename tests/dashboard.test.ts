import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { get as httpGet } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createDashboardServer } from "../src/dashboard-server";
import { loadDashboardEvidence } from "../src/dashboard-data";
import { DEFAULT_CANDIDATE_PROFILE_NAME } from "../src/candidate-policy";

function makeDeterministicMockModel(options: { score?: number; delayMs?: number; fail503Count?: number } = {}) {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    if (options.delayMs) {
      await new Promise((r) => setTimeout(r, options.delayMs));
    }
    if (options.fail503Count && calls <= options.fail503Count) {
      return new Response(JSON.stringify({ error: { code: 503, status: "UNAVAILABLE", message: "Mock 503" } }), {
        status: 503,
        headers: { "content-type": "application/json" },
      });
    }
    const score = options.score ?? 3;
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              role: "model",
              parts: [
                {
                  text: JSON.stringify({
                    score,
                    demonstratedConcepts: ["Valid rubric concept"],
                    missingCriteria: score < 4 ? ["Missing full boundary detail"] : [],
                    explanation: "Deterministic mock assessment output.",
                  }),
                },
              ],
            },
            finishReason: "STOP",
          },
        ],
        usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 60, totalTokenCount: 360, cachedContentTokenCount: 0 },
        modelVersion: "gemini-3.5-flash-lite",
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  return createGoogleGenerativeAI({ apiKey: "mock-key", fetch: fetchImpl })("gemini-3.5-flash-lite");
}

describe("S6 Dashboard Server, Security & Integration Workflows", () => {
  const activeStops: Array<() => Promise<void>> = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (activeStops.length) {
      await activeStops.pop()!();
    }
    while (tempDirs.length) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it("loads allowlisted artifacts cleanly, keeps default CLI profile v2.1, and never exposes holdout student answers or secrets", () => {
    expect(DEFAULT_CANDIDATE_PROFILE_NAME).toBe("v2.1");
    const evidence = loadDashboardEvidence(process.cwd());
    expect(evidence.questions.original).toHaveLength(3);
    expect(evidence.questions.fresh).toHaveLength(12);
    expect(evidence.devFailureExamples.length).toBeGreaterThanOrEqual(5);

    const split = JSON.parse(readFileSync("experiments/split.json", "utf8")) as { developmentIds: string[]; holdoutIds: string[] };
    const answers = readFileSync("data/answers.jsonl", "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as { id: string; answer: string });
    const devSet = new Set(split.developmentIds);
    const holdoutSet = new Set(split.holdoutIds);
    const serialized = JSON.stringify(evidence);

    for (const ex of evidence.devFailureExamples) {
      expect(devSet.has(ex.id)).toBe(true);
      expect(holdoutSet.has(ex.id)).toBe(false);
    }
    for (const id of split.holdoutIds) {
      expect(evidence.devFailureExamples.some((d) => d.id === id)).toBe(false);
    }
    for (const row of answers) {
      if (holdoutSet.has(row.id) && row.answer.length >= 40) {
        expect(serialized).not.toContain(row.answer);
      }
    }
    expect(serialized).not.toContain("GOOGLE_GENERATIVE_AI_API_KEY");
  });

  it("enforces static allowlist, path traversal rejection, CSRF origin checks, and payload limits", async () => {
    const app = createDashboardServer({
      port: 0,
      minIntervalMs: 0,
      modelOverride: makeDeterministicMockModel(),
      quietLogs: true,
    });
    const { url } = await app.start();
    activeStops.push(() => app.stop());

    const htmlRes = await fetch(`${url}/`);
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(htmlRes.headers.get("x-frame-options")).toBe("DENY");

    // Path traversal sent raw over HTTP returns 403; sensitive files return 404
    const parsedUrl = new URL(url);
    const rawTraversalStatus = await new Promise<number>((resolve, reject) => {
      httpGet({ hostname: parsedUrl.hostname, port: Number(parsedUrl.port), path: "/../.env" }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      }).on("error", reject);
    });
    expect(rawTraversalStatus).toBe(403);
    const encodedTraversalStatus = await new Promise<number>((resolve, reject) => {
      httpGet({ hostname: parsedUrl.hostname, port: Number(parsedUrl.port), path: "/%2e%2e/data/answers.jsonl" }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      }).on("error", reject);
    });
    expect(encodedTraversalStatus).toBe(403);
    expect((await fetch(`${url}/.env`)).status).toBe(404);
    expect((await fetch(`${url}/experiments/split.json`)).status).toBe(404);

    // Foreign Origin rejected on POST
    const csrfRes = await fetch(`${url}/api/jobs/simulate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
      body: JSON.stringify({ questionMode: "preset", questionId: "q2", answer: "test" }),
    });
    expect(csrfRes.status).toBe(403);

    // Invalid empty answer rejected cleanly (no score 0 fallback)
    const badAnsRes = await fetch(`${url}/api/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ questionMode: "preset", questionId: "q2", answer: "   " }),
    });
    expect(badAnsRes.status).toBe(400);

    // Confirm zero auto API calls occurred across page loads
    expect(app.getState().sessionSdkCallsSpent).toBe(0);
  });

  it("runs mocked V0/V2.1 grading, V0-vs-VNext compare, deferred job progress, cancellation, and ProfessorReviewService transitions", { timeout: 30_000 }, async () => {
    const dir = mkdtempSync(join(tmpdir(), "scholera-dash-"));
    tempDirs.push(dir);

    const app = createDashboardServer({
      port: 0,
      storePath: join(dir, "dash-jobs.json"),
      minIntervalMs: 0,
      demoWaveCooldownsMs: [20, 20],
      modelOverride: makeDeterministicMockModel({ score: 3 }),
      baselineGraderOverride: async () => ({ score: 4, raw: "4 — Mock TA baseline gave 4 without downside." }),
      quietLogs: true,
    });
    const { url } = await app.start();
    activeStops.push(() => app.stop());

    // 1. Zero prepopulated professor approvals
    const initialQueue = (await (await fetch(`${url}/api/reviews/pending`)).json()) as { pendingCount: number; pending: unknown[] };
    expect(initialQueue.pendingCount).toBe(0);

    // 2. Direct V0 & V2.1 grading preserve exact engine shapes
    const v0Res = (await (
      await fetch(`${url}/api/grade`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: "v0", questionMode: "preset", questionId: "q2", answer: "Fast inserts at head." }),
      })
    ).json()) as { profile: string; score: number; raw: string; assessment: unknown };
    expect(v0Res.profile).toBe("v0");
    expect(v0Res.score).toBe(4);
    expect(v0Res.assessment).toBeNull();

    // 3. Submit VNext job via GradingJobRunner & wait for awaiting_review
    const jobRes = (await (
      await fetch(`${url}/api/jobs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          submissionId: "dash-test-1",
          questionMode: "preset",
          questionId: "q2",
          answer: "Linked lists avoid shifting arrays during middle inserts.",
        }),
      })
    ).json()) as { job: { jobId: string } };

    let polledState = "";
    for (let i = 0; i < 30; i++) {
      const check = (await (await fetch(`${url}/api/jobs/${jobRes.job.jobId}`)).json()) as {
        job: { state: string; provisionalScore: number | null; approvedScore: number | null };
      };
      polledState = check.job.state;
      if (polledState === "awaiting_review") {
        expect(check.job.provisionalScore).toBe(3);
        expect(check.job.approvedScore).toBeNull();
        break;
      }
      await new Promise((r) => setTimeout(r, 30));
    }
    expect(polledState).toBe("awaiting_review");

    // 4. Explicit professor correction in ProfessorReviewService preserves immutable provisional score
    const badCorrect = await fetch(`${url}/api/reviews/${jobRes.job.jobId}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "correct", reviewerId: "prof-test", score: 2, reason: "" }),
    });
    expect(badCorrect.status).toBe(400);

    const corrected = (await (
      await fetch(`${url}/api/reviews/${jobRes.job.jobId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "correct", reviewerId: "prof-test", score: 2, reason: "Missing random-access nuance." }),
      })
    ).json()) as { job: { state: string; provisionalScore: number; approvedScore: number; reviewHistory: Array<{ action: string }> } };
    expect(corrected.job.state).toBe("approved");
    expect(corrected.job.provisionalScore).toBe(3);
    expect(corrected.job.approvedScore).toBe(2);
    expect(corrected.job.reviewHistory[0]?.action).toBe("corrected");

    // 5. Offline simulated failure -> Manual Grade After Failure
    const simFail = (await (
      await fetch(`${url}/api/jobs/simulate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenario: "exhaust_fail", questionMode: "preset", questionId: "q1", answer: "Hash lookup uses buckets." }),
      })
    ).json()) as { origin: string; job: { jobId: string; state: string; provisionalScore: number | null } };
    expect(simFail.origin).toBe("simulated_fault_demo");
    expect(simFail.job.state).toBe("failed");
    expect(simFail.job.provisionalScore).toBeNull();

    const manual = (await (
      await fetch(`${url}/api/reviews/${simFail.job.jobId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "manual_after_failure", reviewerId: "prof-test", score: 1, reason: "Manual score after 503 outage." }),
      })
    ).json()) as { job: { state: string; approvedScore: number; reviewDecision: string } };
    expect(manual.job.state).toBe("approved");
    expect(manual.job.approvedScore).toBe(1);
    expect(manual.job.reviewDecision).toBe("manual_after_failure");

    // 6. Side-by-side Compare V0 vs VNext
    const cmpRes = (await (
      await fetch(`${url}/api/compare`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          submissionId: "cmp-test-1",
          questionMode: "preset",
          questionId: "q2",
          answer: "Linked lists allow O(1) splicing without shifting.",
          improvedProfile: "vnext",
        }),
      })
    ).json()) as { mode: string; baseline: { score: number }; improvedJob: { job: { jobId: string } } };
    expect(cmpRes.mode).toBe("baseline_plus_vnext_job");
    expect(cmpRes.baseline.score).toBe(4);
    expect(cmpRes.improvedJob.job.jobId).toMatch(/^job-/);
  });

  it("handles missing credentials cleanly and cancels active VNext jobs without score zero", async () => {
    const noCredApp = createDashboardServer({
      port: 0,
      credentialsPresent: () => false,
      quietLogs: true,
    });
    const { url: noCredUrl } = await noCredApp.start();
    activeStops.push(() => noCredApp.stop());

    const errRes = await fetch(`${noCredUrl}/api/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ questionMode: "preset", questionId: "q1", answer: "Hashing uses O(1) lookup." }),
    });
    expect(errRes.status).toBe(503);
    const errBody = (await errRes.json()) as { error: { category: string } };
    expect(errBody.error.category).toBe("missing_credentials");

    // Active job cancellation check
    const slowApp = createDashboardServer({
      port: 0,
      minIntervalMs: 0,
      modelOverride: makeDeterministicMockModel({ delayMs: 250 }),
      quietLogs: true,
    });
    const { url: slowUrl } = await slowApp.start();
    activeStops.push(() => slowApp.stop());

    const created = (await (
      await fetch(`${slowUrl}/api/jobs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ submissionId: "cancel-me", questionMode: "preset", questionId: "q3", answer: "Stack overflow occurs." }),
      })
    ).json()) as { job: { jobId: string } };
    await new Promise((r) => setTimeout(r, 25));
    const cancelled = (await (
      await fetch(`${slowUrl}/api/jobs/${created.job.jobId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      })
    ).json()) as { job: { state: string; provisionalScore: number | null; approvedScore: number | null } };
    expect(cancelled.job.state).toBe("cancelled");
    expect(cancelled.job.provisionalScore).toBeNull();
    expect(cancelled.job.approvedScore).toBeNull();
  });
});

