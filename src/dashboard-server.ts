import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import type { LanguageModel } from "ai";
import { isAssessment, type Assessment } from "./assessment";
import { gradeAnswer as baselineGradeAnswer, type GradeResult } from "./baseline";
import { CANDIDATE_PROFILES } from "./candidate-policy";
import { CANDIDATE_V2_POLICY } from "./candidate-reliability";
import { loadDashboardEvidence, type DashboardEvidenceBundle } from "./dashboard-data";
import type { CriterionRequirementSpec, CustomRubricConfig, MisconceptionCap, Question } from "./data";
import { classifyGradingError } from "./eval-errors";
import { BASELINE_MODEL } from "./eval-config";
import { gradeAnswerWithPolicy } from "./grader";
import { GradingJobRunner, JobConflictError, type GradingJobRecord, type GradingProfile, type JobTelemetrySummary } from "./grading-job";
import { ProfessorReviewService } from "./professor-review";
import { resolveRubric, type ResolvedRubric } from "./rubric";
import {
  captureTelemetry,
  emptyTelemetry,
  estimateCost,
  estimateObservedCost,
  validatePricing,
  type Pricing,
} from "./telemetry";
import { join } from "node:path";

export type DashboardOriginTag = "live_api" | "simulated_fault_demo";

export type DashboardJobEnvelope = {
  origin: DashboardOriginTag;
  job: GradingJobRecord;
  telemetry: JobTelemetrySummary;
};

export type DashboardServerOptions = {
  repoRoot?: string;
  host?: string;
  port?: number;
  storePath?: string;
  minIntervalMs?: number;
  demoWaveCooldownsMs?: [number, number];
  maxSessionSdkCalls?: number;
  maxConcurrentLiveJobs?: number;
  model?: string;
  modelOverride?: LanguageModel;
  baselineGraderOverride?: (question: Question, answer: string) => Promise<GradeResult>;
  simulatedTransportFactory?: (scenario: "recover_wave2" | "exhaust_fail") => LanguageModel;
  credentialsPresent?: () => boolean;
  pricing?: Pricing;
  quietLogs?: boolean;
};

const MAX_BODY_BYTES = 64 * 1024;
const MAX_ANSWER_CHARS = 8000;
const MAX_QUESTION_CHARS = 1500;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

const STATIC_ALLOWLIST: Record<string, { file: string; contentType: string }> = {
  "/": { file: "dashboard/index.html", contentType: "text/html; charset=utf-8" },
  "/index.html": { file: "dashboard/index.html", contentType: "text/html; charset=utf-8" },
  "/styles.css": { file: "dashboard/styles.css", contentType: "text/css; charset=utf-8" },
  "/app.js": { file: "dashboard/app.js", contentType: "application/javascript; charset=utf-8" },
  "/charts.js": { file: "dashboard/charts.js", contentType: "application/javascript; charset=utf-8" },
  "/studio.js": { file: "dashboard/studio.js", contentType: "application/javascript; charset=utf-8" },
};

function securityHeaders(): Record<string, string> {
  return {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
    "Content-Security-Policy":
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
  };
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    ...securityHeaders(),
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload, "utf8"),
  });
  res.end(payload);
}

function sendStatic(res: ServerResponse, content: Buffer, contentType: string): void {
  res.writeHead(200, {
    ...securityHeaders(),
    "Content-Type": contentType,
    "Content-Length": content.byteLength,
  });
  res.end(content);
}

function parseHostname(hostHeader: string | undefined): string | null {
  if (!hostHeader) return null;
  const trimmed = hostHeader.trim().toLowerCase();
  if (trimmed.startsWith("[")) {
    const endIdx = trimmed.indexOf("]");
    return endIdx >= 0 ? trimmed.slice(0, endIdx + 1) : null;
  }
  const colonIdx = trimmed.indexOf(":");
  return colonIdx >= 0 ? trimmed.slice(0, colonIdx) : trimmed;
}

function isAllowedOriginUrl(rawUrl: string | undefined, serverPort: number): boolean {
  if (!rawUrl) return true;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:") return false;
    const host = parsed.hostname.toLowerCase();
    if (!LOOPBACK_HOSTS.has(host) && host !== "[::1]") return false;
    const effectivePort = parsed.port ? Number(parsed.port) : 80;
    return effectivePort === serverPort;
  } catch {
    return false;
  }
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const contentType = String(req.headers["content-type"] ?? "").toLowerCase();
  if (!contentType.includes("application/json")) {
    throw Object.assign(new Error("Content-Type must be application/json"), { httpStatus: 415 });
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw Object.assign(new Error("Request payload exceeds 64 KB limit"), { httpStatus: 413 });
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) {
    throw Object.assign(new Error("Empty JSON request body"), { httpStatus: 400 });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw Object.assign(new Error("Malformed JSON payload"), { httpStatus: 400 });
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw Object.assign(new Error("JSON payload must be an object"), { httpStatus: 400 });
  }
  return parsed as Record<string, unknown>;
}

function validateAndResolveQuestion(
  body: Record<string, unknown>,
  evidence: DashboardEvidenceBundle,
): { question: Question; trustedCustomRubric?: CustomRubricConfig } {
  const mode = typeof body.questionMode === "string" ? body.questionMode : "preset";
  if (mode === "custom") {
    const cq = body.customQuestion as Record<string, unknown> | undefined;
    if (!cq || typeof cq !== "object" || Array.isArray(cq)) {
      throw Object.assign(new Error("customQuestion object is required when questionMode='custom'"), { httpStatus: 400 });
    }
    const text = typeof cq.text === "string" ? cq.text.trim() : "";
    const rubricSummary = typeof cq.rubricSummary === "string" ? cq.rubricSummary.trim() : "";
    if (!text || text.length > MAX_QUESTION_CHARS) {
      throw Object.assign(new Error(`Custom question text must be 1–${MAX_QUESTION_CHARS} characters`), { httpStatus: 400 });
    }
    if (!rubricSummary || rubricSummary.length > MAX_QUESTION_CHARS) {
      throw Object.assign(new Error(`Custom rubric summary must be 1–${MAX_QUESTION_CHARS} characters`), { httpStatus: 400 });
    }
    const bands = cq.bands as Record<string, unknown> | undefined;
    if (!bands || typeof bands !== "object" || Array.isArray(bands)) {
      throw Object.assign(new Error("Custom rubric must provide bands 0..4"), { httpStatus: 400 });
    }
    const cleanBands: Record<string, string> = {};
    for (const key of ["0", "1", "2", "3", "4"]) {
      const val = typeof bands[key] === "string" ? (bands[key] as string).trim() : "";
      if (!val || val.length > 1200) {
        throw Object.assign(new Error(`Rubric band "${key}" must be 1–1200 characters`), { httpStatus: 400 });
      }
      cleanBands[key] = val;
    }
    const customConfig: CustomRubricConfig = {
      questionText: text,
      bands: cleanBands,
      ...(Array.isArray(cq.mandatoryCriteria)
        ? { mandatoryCriteria: cq.mandatoryCriteria.filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((x) => x.trim()) }
        : {}),
      ...(Array.isArray(cq.acceptableAlternatives)
        ? {
            acceptableAlternatives: cq.acceptableAlternatives
              .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
              .map((x) => x.trim()),
          }
        : {}),
      ...(Array.isArray(cq.commonMisconceptions)
        ? {
            commonMisconceptions: cq.commonMisconceptions
              .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
              .map((x) => x.trim()),
          }
        : {}),
      ...(Array.isArray(cq.partialCreditDistinctions)
        ? {
            partialCreditDistinctions: cq.partialCreditDistinctions
              .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
              .map((x) => x.trim()),
          }
        : {}),
      ...(Array.isArray(cq.misconceptionCaps)
        ? {
            misconceptionCaps: cq.misconceptionCaps.filter(
              (c): c is MisconceptionCap =>
                Boolean(c) &&
                typeof c === "object" &&
                typeof (c as MisconceptionCap).misconception === "string" &&
                (c as MisconceptionCap).misconception.trim().length > 0 &&
                Number.isInteger((c as MisconceptionCap).maxScore) &&
                (c as MisconceptionCap).maxScore >= 0 &&
                (c as MisconceptionCap).maxScore <= 4,
            ),
          }
        : {}),
      ...(typeof cq.gradingGuidance === "string" && cq.gradingGuidance.trim()
        ? { gradingGuidance: cq.gradingGuidance.trim().slice(0, 600) }
        : {}),
      ...(Array.isArray(cq.criterionSpecs)
        ? {
            criterionSpecs: cq.criterionSpecs.filter(
              (c): c is CriterionRequirementSpec =>
                Boolean(c) &&
                typeof c === "object" &&
                typeof (c as CriterionRequirementSpec).id === "string" &&
                (c as CriterionRequirementSpec).id.trim().length > 0 &&
                typeof (c as CriterionRequirementSpec).description === "string" &&
                (c as CriterionRequirementSpec).description.trim().length > 0 &&
                ["mandatory", "optional", "alternative"].includes((c as CriterionRequirementSpec).kind),
            ),
          }
        : {}),
      ...(cq.scoreBandRequirements && typeof cq.scoreBandRequirements === "object" && !Array.isArray(cq.scoreBandRequirements)
        ? {
            scoreBandRequirements: cq.scoreBandRequirements as NonNullable<CustomRubricConfig["scoreBandRequirements"]>,
          }
        : {}),
    };
    const qId = typeof cq.id === "string" && cq.id.trim() ? cq.id.trim().slice(0, 64) : `custom-${randomUUID().slice(0, 8)}`;
    return {
      question: {
        id: qId,
        text,
        rubricSummary,
        rubric: customConfig,
      },
      trustedCustomRubric: customConfig,
    };
  }

  const questionId = typeof body.questionId === "string" ? body.questionId.trim() : "";
  const orig = evidence.questions.original.find((q) => q.id === questionId);
  if (orig) {
    return { question: { id: orig.id, text: orig.text, rubricSummary: orig.rubricSummary } };
  }
  const fresh = evidence.questions.fresh.find((q) => q.id === questionId);
  if (fresh) {
    return {
      question: { id: fresh.id, text: fresh.text, rubricSummary: fresh.rubricSummary, rubric: fresh.rubric },
      trustedCustomRubric: typeof fresh.rubric === "object" ? fresh.rubric : undefined,
    };
  }
  const v2Fresh = evidence.questions.vnext2.find((q) => q.id === questionId);
  if (v2Fresh) {
    return {
      question: { id: v2Fresh.id, text: v2Fresh.text, rubricSummary: v2Fresh.rubricSummary, rubric: v2Fresh.rubric },
      trustedCustomRubric: typeof v2Fresh.rubric === "object" ? v2Fresh.rubric : undefined,
    };
  }
  const v3Fresh = (evidence.questions.vnext3 ?? []).find((q) => q.id === questionId);
  if (v3Fresh) {
    return {
      question: { id: v3Fresh.id, text: v3Fresh.text, rubricSummary: v3Fresh.rubricSummary, rubric: v3Fresh.rubric },
      trustedCustomRubric: typeof v3Fresh.rubric === "object" ? v3Fresh.rubric : undefined,
    };
  }
  throw Object.assign(new Error(`Unknown questionId "${questionId}"`), { httpStatus: 400 });
}

function validateStudentAnswer(body: Record<string, unknown>): string {
  if (typeof body.answer !== "string") {
    throw Object.assign(new Error("answer must be a string"), { httpStatus: 400 });
  }
  const trimmed = body.answer.trim();
  if (!trimmed || trimmed.length > MAX_ANSWER_CHARS) {
    throw Object.assign(new Error(`Student answer must be 1–${MAX_ANSWER_CHARS} characters`), { httpStatus: 400 });
  }
  return trimmed;
}

function defaultSimulatedTransport(scenario: "recover_wave2" | "exhaust_fail"): LanguageModel {
  let calls = 0;
  const fetchImpl = async (_input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    calls += 1;
    if (scenario === "exhaust_fail" || calls <= 3) {
      return new Response(
        JSON.stringify({
          error: {
            code: 503,
            status: "UNAVAILABLE",
            message: "Simulated offline provider HTTP 503 transient overload",
          },
        }),
        { status: 503, headers: { "content-type": "application/json" } },
      );
    }
    const bodyText = typeof init?.body === "string" ? init.body : "";
    const isStructuredEvidence =
      bodyText.includes("criterionAssessments") ||
      bodyText.includes("Additional VNext.2 Evidence") ||
      bodyText.includes("Additional VNext.3 Band-Eligibility");
    const responseJson = isStructuredEvidence
      ? {
          score: 1,
          criterionAssessments: [
            {
              criterionId: "C1",
              criterion: "Primary mechanism / concept",
              status: "partial",
              evidenceSpan: "",
              reasoningNote: "Mentions terminology without complete causal mechanism.",
            },
          ],
          demonstratedConcepts: ["Identifies primary concept terminology cleanly"],
          missingCriteria: ["Missing required causal mechanism and complexity/edge bound"],
          detectedMisconceptions: [],
          manipulationSignals: [],
          explanation: "Simulated VNext.2 Wave 2 recovery + verifier agreement (offline fault test).",
        }
      : {
          score: 1,
          demonstratedConcepts: ["Identifies primary concept terminology cleanly"],
          missingCriteria: ["Missing required causal mechanism and complexity/edge bound"],
          explanation: "Simulated Wave 2 recovery + verifier agreement (offline fault test).",
        };
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              role: "model",
              parts: [
                {
                  text: JSON.stringify(responseJson),
                },
              ],
            },
            finishReason: "STOP",
            index: 0,
          },
        ],
        usageMetadata: {
          promptTokenCount: 480,
          candidatesTokenCount: 68,
          thoughtsTokenCount: 0,
          totalTokenCount: 548,
          cachedContentTokenCount: 0,
        },
        modelVersion: "gemini-3.5-flash-lite",
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  return createGoogleGenerativeAI({ apiKey: "offline-simulated-demo-key", fetch: fetchImpl })("gemini-3.5-flash-lite");
}

function isGoogleProviderCredentialsConfigured(modelName: string): boolean {
  if (!modelName.startsWith("google:")) return true;
  return Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() || process.env.GEMINI_API_KEY?.trim());
}

export function createDashboardServer(options: DashboardServerOptions = {}): {
  server: Server;
  start: () => Promise<{ host: string; port: number; url: string }>;
  stop: () => Promise<void>;
  getRunner: () => GradingJobRunner;
  getReviewService: () => ProfessorReviewService;
  getState: () => { sessionSdkCallsSpent: number; maxSessionSdkCalls: number; activeLiveJobs: number };
} {
  const repoRoot = options.repoRoot ?? process.cwd();
  const host = options.host ?? "127.0.0.1";
  if (!LOOPBACK_HOSTS.has(host.toLowerCase())) {
    throw new Error(`Dashboard server refuses non-loopback bind host "${host}".`);
  }
  const requestedPort = options.port ?? 4173;
  const evidence = loadDashboardEvidence(repoRoot);
  const modelName = options.model ?? BASELINE_MODEL;
  const pricing =
    options.pricing ??
    validatePricing(JSON.parse(readFileSync(join(repoRoot, "experiments", "pricing.json"), "utf8")));
  const maxSessionSdkCalls = options.maxSessionSdkCalls ?? 30;
  const maxConcurrentLiveJobs = options.maxConcurrentLiveJobs ?? 2;
  const credentialsPresentFn =
    options.credentialsPresent ?? (() => Boolean(options.modelOverride) || isGoogleProviderCredentialsConfigured(modelName));

  let sessionSdkCallsSpent = 0;
  const jobOrigins = new Map<string, DashboardOriginTag>();
  const activeLiveJobIds = new Set<string>();

  const runner = new GradingJobRunner({
    maxWaves: 3,
    maxTotalRequests: 6,
    maxElapsedMs: 180_000,
    waveCooldownsMs: [15_000, 45_000],
    minIntervalMs: options.minIntervalMs ?? 4500,
    verification: true,
    model: modelName,
    modelOverride: options.modelOverride,
    pricing,
    storePath: options.storePath,
    onAttemptStart: () => {
      sessionSdkCallsSpent += 1;
    },
  });

  // Ensure any persisted jobs on disk are tagged as live_api unless recreated as demo.
  for (const j of runner.listJobs()) {
    jobOrigins.set(j.jobId, "live_api");
  }

  const reviewService = new ProfessorReviewService(runner);
  let activePort = requestedPort;

  const logEvent = (msg: string) => {
    if (!options.quietLogs) {
      console.log(`[scholera-dashboard] ${msg}`);
    }
  };

  async function executeSyncDirect(
    profile: "v0" | "v2.1",
    question: Question,
    answer: string,
    trustedCustomRubric?: CustomRubricConfig,
  ) {
    if (!credentialsPresentFn() && !(profile === "v0" && options.baselineGraderOverride)) {
      throw Object.assign(
        new Error("Gemini API credentials are not configured on the local server (.env)."),
        { httpStatus: 503, errorCategory: "missing_credentials" },
      );
    }
    if (sessionSdkCallsSpent >= maxSessionSdkCalls) {
      throw Object.assign(
        new Error(`Session SDK call budget exhausted (${sessionSdkCallsSpent}/${maxSessionSdkCalls}).`),
        { httpStatus: 429, errorCategory: "session_budget_exhausted" },
      );
    }

    const t = emptyTelemetry();
    const t0 = Date.now();
    try {
      let result: GradeResult;
      let rubric: ResolvedRubric | null = null;
      if (profile === "v0") {
        sessionSdkCallsSpent += 1;
        const fn = options.baselineGraderOverride ?? baselineGradeAnswer;
        result = await captureTelemetry(() => fn(question, answer), t);
      } else {
        rubric = resolveRubric(question, undefined, trustedCustomRubric);
        const remaining = Math.max(1, maxSessionSdkCalls - sessionSdkCallsSpent);
        result = await captureTelemetry(
          () =>
            gradeAnswerWithPolicy(
              question,
              answer,
              { ...CANDIDATE_V2_POLICY, maxAttempts: Math.min(CANDIDATE_V2_POLICY.maxAttempts, remaining) },
              () => Date.now(),
              Math.random,
              CANDIDATE_PROFILES["v2.1"],
              rubric!,
              undefined,
              undefined,
              options.modelOverride,
              () => {
                sessionSdkCallsSpent += 1;
              },
            ),
          t,
        );
      }

      let assessment: Assessment | null = null;
      if (profile === "v2.1") {
        try {
          const parsed = JSON.parse(result.raw);
          if (result.score !== null && isAssessment(parsed)) assessment = parsed;
        } catch {
          assessment = null;
        }
      }

      return {
        ok: true as const,
        origin: "live_api" as const,
        profile,
        model: modelName,
        score: result.score,
        raw: result.raw,
        assessment,
        rubric: rubric ? { source: rubric.source, reason: rubric.reason, text: rubric.text } : null,
        telemetry: {
          sdkCalls: t.sdkCalls || (profile === "v0" ? 1 : 0),
          applicationRetries: profile === "v0" ? null : (t.applicationRetries ?? 0),
          latencyMs: Date.now() - t0,
          inputTokens: t.inputTokens,
          outputTokens: t.outputTokens,
          cachedInputTokens: t.cachedInputTokens,
          reasoningTokens: t.reasoningTokens,
          totalTokens: t.totalTokens,
          usageCompleteness: t.usageCompleteness ?? (t.inputTokens !== null && t.outputTokens !== null ? "complete" : "unavailable"),
          completeEstimatedUsd: estimateCost(t, modelName, pricing),
          observedEstimatedUsd: estimateObservedCost(t, modelName, pricing),
        },
        error: null,
      };
    } catch (caught) {
      const safeErr = classifyGradingError(caught);
      return {
        ok: false as const,
        origin: "live_api" as const,
        profile,
        model: modelName,
        score: null,
        raw: null,
        assessment: null,
        rubric: null,
        telemetry: {
          sdkCalls: t.sdkCalls,
          applicationRetries: profile === "v0" ? null : (t.applicationRetries ?? 0),
          latencyMs: Date.now() - t0,
          inputTokens: t.inputTokens,
          outputTokens: t.outputTokens,
          cachedInputTokens: t.cachedInputTokens,
          reasoningTokens: t.reasoningTokens,
          totalTokens: t.totalTokens,
          usageCompleteness: t.usageCompleteness ?? "unavailable",
          completeEstimatedUsd: null,
          observedEstimatedUsd: null,
        },
        error: safeErr,
      };
    }
  }

  function startVNextLiveJob(
    question: Question,
    answer: string,
    submissionId: string,
    trustedCustomRubric?: CustomRubricConfig,
    profile: GradingProfile = "vnext",
  ): { job: GradingJobRecord; deduplicated: boolean } {
    if (!credentialsPresentFn()) {
      throw Object.assign(
        new Error("Gemini API credentials are not configured on the local server (.env)."),
        { httpStatus: 503, errorCategory: "missing_credentials" },
      );
    }
    const remainingBudget = maxSessionSdkCalls - sessionSdkCallsSpent;
    if (remainingBudget <= 0) {
      throw Object.assign(
        new Error(`Session SDK call budget exhausted (${sessionSdkCallsSpent}/${maxSessionSdkCalls}).`),
        { httpStatus: 429, errorCategory: "session_budget_exhausted" },
      );
    }
    if (activeLiveJobIds.size >= maxConcurrentLiveJobs) {
      throw Object.assign(
        new Error(`Concurrency limit reached (${activeLiveJobIds.size}/${maxConcurrentLiveJobs} active grading jobs).`),
        { httpStatus: 429, errorCategory: "concurrency_limit" },
      );
    }
    const { job, deduplicated } = runner.submitJob({
      submissionId,
      question,
      answer,
      profile,
      trustedCustomRubric,
      maxTotalRequests: Math.min(6, remainingBudget),
    });
    jobOrigins.set(job.jobId, "live_api");
    if (!deduplicated && (job.state === "pending" || job.state === "grading" || job.state === "retrying")) {
      activeLiveJobIds.add(job.jobId);
      void runner
        .runJob(job.jobId)
        .catch(() => undefined)
        .finally(() => {
          activeLiveJobIds.delete(job.jobId);
        });
    }
    return { job, deduplicated };
  }

  const server = createServer(async (req, res) => {
    const method = (req.method ?? "GET").toUpperCase();
    const urlObj = new URL(req.url ?? "/", `http://${host}:${activePort}`);
    const pathname = urlObj.pathname;

    // Validate loopback Host header strictly.
    const parsedHost = parseHostname(req.headers.host);
    if (parsedHost && !LOOPBACK_HOSTS.has(parsedHost)) {
      sendJson(res, 403, { error: "Forbidden host header" });
      return;
    }

    // Protect all state-changing routes against cross-origin browser requests.
    if (method !== "GET" && method !== "HEAD") {
      if (
        !isAllowedOriginUrl(typeof req.headers.origin === "string" ? req.headers.origin : undefined, activePort) ||
        !isAllowedOriginUrl(typeof req.headers.referer === "string" ? req.headers.referer : undefined, activePort)
      ) {
        sendJson(res, 403, { error: "Cross-origin requests are forbidden on local dashboard endpoints" });
        return;
      }
    }

    try {
      // Static allowlisted files only (no raw filesystem/path-traversal access).
      if (method === "GET" && !pathname.startsWith("/api/")) {
        const rawReqUrl = req.url ?? "/";
        if (rawReqUrl.includes("..") || rawReqUrl.includes("\\") || rawReqUrl.toLowerCase().includes("%2e")) {
          sendJson(res, 403, { error: "Invalid path" });
          return;
        }
        const entry = STATIC_ALLOWLIST[pathname];
        if (!entry) {
          sendJson(res, 404, { error: "Not found" });
          return;
        }
        const fullPath = join(repoRoot, entry.file);
        if (!existsSync(fullPath)) {
          sendJson(res, 404, { error: "Asset missing" });
          return;
        }
        sendStatic(res, readFileSync(fullPath), entry.contentType);
        return;
      }

      if (method === "GET" && pathname === "/api/health") {
        sendJson(res, 200, {
          ok: true,
          nodeVersion: process.version,
          bindHost: host,
          defaultProfile: "v2.1",
          assistedProfile: "vnext",
          supportedProfiles: ["v0", "v2.1", "vnext", "vnext2", "vnext3"],
          model: modelName,
          credentialsConfigured: credentialsPresentFn(),
          activeLiveJobs: activeLiveJobIds.size,
          maxConcurrentLiveJobs,
          sessionSdkCallsSpent,
          maxSessionSdkCalls,
        });
        return;
      }

      if (method === "GET" && pathname === "/api/evidence") {
        sendJson(res, 200, evidence);
        return;
      }

      if (method === "GET" && pathname === "/api/summaries") {
        sendJson(res, 200, {
          dataStatus: "measured_historical",
          activeDefaultCandidate: evidence.environment.configuredBaselineDefault,
          historical: evidence.historical,
        });
        return;
      }

      if (method === "GET" && pathname === "/api/fresh-validation") {
        sendJson(res, 200, evidence.freshAndS5.vnextSummary);
        return;
      }

      if (method === "GET" && pathname === "/api/s5-comparison") {
        sendJson(res, 200, evidence.freshAndS5.s5ComparisonArtifact);
        return;
      }

      if (method === "GET" && pathname === "/api/vnext2-validation") {
        sendJson(res, 200, evidence.freshAndS5.vnext2Summary);
        return;
      }

      if (method === "GET" && pathname === "/api/vnext3-validation") {
        sendJson(res, 200, evidence.freshAndS5.vnext3Summary);
        return;
      }

      if (method === "GET" && pathname === "/api/adjudication-notes") {
        sendJson(res, 200, evidence.freshAndS5.adjudicationNotes);
        return;
      }

      if (method === "GET" && pathname === "/api/jobs") {
        const list: DashboardJobEnvelope[] = runner.listJobs().map((job) => ({
          origin: jobOrigins.get(job.jobId) ?? "live_api",
          job,
          telemetry: runner.toTelemetrySummary(job.jobId),
        }));
        sendJson(res, 200, { jobs: list.reverse(), sessionSdkCallsSpent, maxSessionSdkCalls });
        return;
      }

      const jobGetMatch = method === "GET" ? pathname.match(/^\/api\/jobs\/(job-[a-z0-9-]+)$/i) : null;
      if (jobGetMatch) {
        const jobId = jobGetMatch[1]!;
        const job = runner.getJob(jobId);
        sendJson(res, 200, {
          origin: jobOrigins.get(job.jobId) ?? "live_api",
          job,
          telemetry: runner.toTelemetrySummary(job.jobId),
        });
        return;
      }

      const jobCancelMatch = method === "POST" ? pathname.match(/^\/api\/jobs\/(job-[a-z0-9-]+)\/cancel$/i) : null;
      if (jobCancelMatch) {
        const jobId = jobCancelMatch[1]!;
        const updated = runner.cancelJob(jobId, "Cancelled by user in Local Grading Studio");
        activeLiveJobIds.delete(jobId);
        logEvent(`POST ${pathname} -> 200 (${updated.state})`);
        sendJson(res, 200, {
          origin: jobOrigins.get(updated.jobId) ?? "live_api",
          job: updated,
          telemetry: runner.toTelemetrySummary(updated.jobId),
        });
        return;
      }

      if (method === "POST" && pathname === "/api/grade") {
        const body = await readJsonBody(req);
        const profile = body.profile === "v0" ? "v0" : body.profile === "v2.1" ? "v2.1" : null;
        if (!profile) {
          throw Object.assign(new Error(`POST /api/grade expects profile "v0" or "v2.1"; use POST /api/jobs for "vnext".`), {
            httpStatus: 400,
          });
        }
        const { question, trustedCustomRubric } = validateAndResolveQuestion(body, evidence);
        const answer = validateStudentAnswer(body);
        const out = await executeSyncDirect(profile, question, answer, trustedCustomRubric);
        logEvent(`POST /api/grade profile=${profile} -> ${out.ok ? 200 : 502}`);
        sendJson(res, out.ok ? 200 : 502, out);
        return;
      }

      if (method === "POST" && pathname === "/api/jobs") {
        const body = await readJsonBody(req);
        const profile: GradingProfile = body.profile === "vnext3" ? "vnext3" : body.profile === "vnext2" ? "vnext2" : "vnext";
        const { question, trustedCustomRubric } = validateAndResolveQuestion(body, evidence);
        const answer = validateStudentAnswer(body);
        const submissionId =
          typeof body.submissionId === "string" && body.submissionId.trim()
            ? body.submissionId.trim().slice(0, 80)
            : `studio-${randomUUID().slice(0, 12)}`;
        const { job, deduplicated } = startVNextLiveJob(question, answer, submissionId, trustedCustomRubric, profile);
        logEvent(`POST /api/jobs profile=${profile} jobId=${job.jobId} deduplicated=${deduplicated}`);
        sendJson(res, 202, {
          origin: "live_api" as const,
          deduplicated,
          job,
          telemetry: runner.toTelemetrySummary(job.jobId),
        });
        return;
      }

      if (method === "POST" && pathname === "/api/jobs/simulate") {
        const body = await readJsonBody(req);
        const profile: GradingProfile = body.profile === "vnext3" ? "vnext3" : body.profile === "vnext2" ? "vnext2" : "vnext";
        const scenario = body.scenario === "exhaust_fail" ? "exhaust_fail" : "recover_wave2";
        const { question, trustedCustomRubric } = validateAndResolveQuestion(body, evidence);
        const answer = validateStudentAnswer(body);
        const submissionId = `sim-demo-${randomUUID().slice(0, 8)}`;
        const transport = (options.simulatedTransportFactory ?? defaultSimulatedTransport)(scenario);
        const cooldowns = options.demoWaveCooldownsMs ?? [1200, 1200];

        // Simulated run executes ONLY offline mock transport; zero live API budget spent.
        const simRunner = new GradingJobRunner({
          profile,
          maxWaves: 3,
          maxTotalRequests: 6,
          maxElapsedMs: 30_000,
          waveCooldownsMs: cooldowns,
          minIntervalMs: 0,
          verification: true,
          model: modelName,
          modelOverride: transport,
          pricing,
        });
        const { job: simSeed } = simRunner.submitJob({
          submissionId,
          question,
          answer,
          profile,
          trustedCustomRubric,
        });
        const done = await simRunner.runJob(simSeed.jobId);
        // Also mirror into main store via clean submit + simulated completion? Wait: keep main ProfessorReview queue inspectable cleanly!
        // We import into main runner store only if requested? Even cleaner: keep reviewable in dedicated runner OR track inside runner via an offline demo runner map?
        // Actually, inserting into main runner via modelOverride isn't clean because runner uses real modelOverride; instead maintain simulatedJobs Map cleanly AND allow ProfessorReviewService on simulated jobs too!
        const simReview = new ProfessorReviewService(simRunner);
        simulatedSessions.set(done.jobId, { runner: simRunner, reviewService: simReview });
        logEvent(`POST /api/jobs/simulate scenario=${scenario} jobId=${done.jobId} state=${done.state}`);
        sendJson(res, 200, {
          origin: "simulated_fault_demo" as const,
          scenario,
          note: "Offline simulated fault demonstration (zero Gemini API calls made).",
          job: done,
          telemetry: simRunner.toTelemetrySummary(done.jobId),
        });
        return;
      }

      if (method === "POST" && pathname === "/api/compare") {
        const body = await readJsonBody(req);
        const improvedProfile =
          body.improvedProfile === "v2.1"
            ? "v2.1"
            : body.improvedProfile === "vnext3"
              ? "vnext3"
              : body.improvedProfile === "vnext2"
                ? "vnext2"
                : "vnext";
        const { question, trustedCustomRubric } = validateAndResolveQuestion(body, evidence);
        const answer = validateStudentAnswer(body);
        if (!credentialsPresentFn() && !options.baselineGraderOverride) {
          throw Object.assign(
            new Error("Gemini API credentials are not configured on the local server (.env)."),
            { httpStatus: 503, errorCategory: "missing_credentials" },
          );
        }
        if (maxSessionSdkCalls - sessionSdkCallsSpent < 2) {
          throw Object.assign(
            new Error(`Insufficient remaining session budget (${sessionSdkCallsSpent}/${maxSessionSdkCalls}) for side-by-side comparison.`),
            { httpStatus: 429, errorCategory: "session_budget_exhausted" },
          );
        }
        const baselineOutcome = await executeSyncDirect("v0", question, answer, trustedCustomRubric);
        if (improvedProfile === "v2.1") {
          const v21Outcome = await executeSyncDirect("v2.1", question, answer, trustedCustomRubric);
          sendJson(res, 200, {
            mode: "sync_pair",
            baseline: baselineOutcome,
            improved: v21Outcome,
          });
          return;
        }
        const submissionId =
          typeof body.submissionId === "string" && body.submissionId.trim()
            ? body.submissionId.trim().slice(0, 80)
            : `cmp-${randomUUID().slice(0, 10)}`;
        const { job, deduplicated } = startVNextLiveJob(question, answer, submissionId, trustedCustomRubric, improvedProfile);
        logEvent(`POST /api/compare baseline=${baselineOutcome.score} vnextJob=${job.jobId}`);
        sendJson(res, 202, {
          mode: "baseline_plus_vnext_job",
          baseline: baselineOutcome,
          improvedJob: {
            origin: "live_api" as const,
            deduplicated,
            job,
            telemetry: runner.toTelemetrySummary(job.jobId),
          },
        });
        return;
      }

      if (method === "GET" && pathname === "/api/reviews/pending") {
        const liveJobs = runner.listJobs().map((job) => ({
          origin: jobOrigins.get(job.jobId) ?? ("live_api" as const),
          job,
        }));
        const simJobs = [...simulatedSessions.values()].flatMap(({ runner: sr }) =>
          sr.listJobs().map((job) => ({ origin: "simulated_fault_demo" as const, job })),
        );
        const all = [...liveJobs, ...simJobs].reverse();
        const pending = all.filter((item) => item.job.state === "awaiting_review" || item.job.state === "failed");
        const completed = all.filter((item) => item.job.state === "approved" || item.job.state === "cancelled");
        sendJson(res, 200, {
          authMode: reviewService.authMode,
          pendingCount: pending.length,
          pending,
          recentHistory: completed,
        });
        return;
      }

      const revGetMatch = method === "GET" ? pathname.match(/^\/api\/reviews\/(job-[a-z0-9-]+)$/i) : null;
      if (revGetMatch) {
        const jobId = revGetMatch[1]!;
        const sim = simulatedSessions.get(jobId);
        const inspection = sim ? sim.reviewService.inspectSubmission(jobId) : reviewService.inspectSubmission(jobId);
        sendJson(res, 200, {
          origin: sim ? ("simulated_fault_demo" as const) : (jobOrigins.get(jobId) ?? "live_api"),
          inspection,
        });
        return;
      }

      const revDecideMatch = method === "POST" ? pathname.match(/^\/api\/reviews\/(job-[a-z0-9-]+)\/decision$/i) : null;
      if (revDecideMatch) {
        const jobId = revDecideMatch[1]!;
        const body = await readJsonBody(req);
        const action = typeof body.action === "string" ? body.action : "";
        const reviewerId = typeof body.reviewerId === "string" ? body.reviewerId : "";
        const sim = simulatedSessions.get(jobId);
        const svc = sim ? sim.reviewService : reviewService;
        const activeRunner = sim ? sim.runner : runner;

        let updated: GradingJobRecord;
        if (action === "approve_provisional") {
          updated = svc.approveProvisionalScore({
            jobId,
            reviewerId,
            note: typeof body.note === "string" ? body.note : undefined,
          });
        } else if (action === "correct") {
          updated = svc.correctScore({
            jobId,
            reviewerId,
            score: Number(body.score),
            reason: typeof body.reason === "string" ? body.reason : "",
          });
        } else if (action === "manual_after_failure") {
          updated = svc.manualGradeFailedSubmission({
            jobId,
            reviewerId,
            score: Number(body.score),
            reason: typeof body.reason === "string" ? body.reason : "",
          });
        } else {
          throw Object.assign(new Error(`Unsupported review action "${action}"`), { httpStatus: 400 });
        }

        logEvent(`POST ${pathname} action=${action} -> approvedScore=${updated.approvedScore}`);
        sendJson(res, 200, {
          origin: sim ? ("simulated_fault_demo" as const) : (jobOrigins.get(jobId) ?? "live_api"),
          job: updated,
          inspection: svc.inspectSubmission(jobId),
          telemetry: activeRunner.toTelemetrySummary(jobId),
        });
        return;
      }

      sendJson(res, 404, { error: "API route not found" });
    } catch (caught) {
      if (caught instanceof JobConflictError) {
        sendJson(res, 409, { error: { category: "submission_conflict", message: caught.message, retryable: false } });
        return;
      }
      const errObj = caught as { httpStatus?: number; errorCategory?: string; message?: string };
      const message = errObj?.message ?? String(caught);
      const statusCode =
        typeof errObj?.httpStatus === "number"
          ? errObj.httpStatus
          : message.includes("Unknown grading job")
            ? 404
            : message.includes("must be") || message.includes("Cannot ") || message.includes("requires")
              ? 400
              : 500;
      sendJson(res, statusCode, {
        error: {
          category: errObj?.errorCategory ?? (statusCode >= 500 ? "internal_error" : "validation_error"),
          message,
          retryable: false,
        },
      });
    }
  });

  const simulatedSessions = new Map<string, { runner: GradingJobRunner; reviewService: ProfessorReviewService }>();

  return {
    server,
    getRunner: () => runner,
    getReviewService: () => reviewService,
    getState: () => ({
      sessionSdkCallsSpent,
      maxSessionSdkCalls,
      activeLiveJobs: activeLiveJobIds.size,
    }),
    start: () =>
      new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(requestedPort, host, () => {
          server.removeListener("error", reject);
          const addr = server.address();
          activePort = typeof addr === "object" && addr ? addr.port : requestedPort;
          resolve({ host, port: activePort, url: `http://${host}:${activePort}` });
        });
      }),
    stop: () =>
      new Promise((resolve, reject) => {
        for (const job of runner.listJobs()) {
          if (job.state === "pending" || job.state === "grading" || job.state === "retrying") {
            runner.cancelJob(job.jobId, "Server shutdown");
          }
        }
        server.closeAllConnections?.();
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

