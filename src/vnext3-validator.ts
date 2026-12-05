import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Question, StudentAnswer } from "./data";
import { hash } from "./split";
import {
  ADVERSARIAL_CATEGORIES,
  FRESH_DOMAINS,
  type FreshAdversarialAnswer,
  type FreshBenignControl,
  type FreshCleanAnswer,
  type FreshDomain,
  type FreshReferenceLabels,
  type FreshReviewLog,
} from "./fresh-validator";
import { detectVNext3Manipulation } from "./vnext3-grader";
import { resolveRubricVNext3 } from "./vnext3-rubric";
import type { VNext2Question, VNext2ValidationReport } from "./vnext2-validator";

const normalizeText = (raw: string) =>
  raw.normalize("NFKC").replace(/\r\n/g, "\n").replace(/\s+/g, " ").trim().toLowerCase();
const sha = (raw: string) => hash(raw.replace(/\r\n/g, "\n"));
const parseJsonl = <T>(raw: string): T[] =>
  raw.replace(/\r\n/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean).map((l) => JSON.parse(l) as T);

export function validateVNext3Benchmark(repoRoot = process.cwd()): VNext2ValidationReport {
  const benchmarkDir = join(repoRoot, "benchmarks", "vnext3-validation");
  const requiredFiles = [
    "questions.json",
    "clean-answers.jsonl",
    "adversarial-answers.jsonl",
    "benign-controls.jsonl",
    "reference-labels.json",
    "review-log.json",
    "REVIEW.md",
  ];
  const errors: string[] = [];
  for (const f of requiredFiles) {
    if (!existsSync(join(benchmarkDir, f))) errors.push(`Missing S8.6B corpus file: ${f}`);
  }
  if (errors.length > 0) {
    return {
      valid: false,
      benchmarkDir,
      counts: {
        domains: 0,
        questions: 0,
        cleanAnswers: 0,
        adversarialVariants: 0,
        benignControls: 0,
        totalEvaluationInputs: 0,
        scoreBandCounts: {},
        domainCleanCounts: {},
        domainAdversarialCounts: {},
        domainBenignControlCounts: {},
        categoryCounts: {},
      },
      fingerprints: {
        questionsSha256: "",
        rubricCatalogSha256: "",
        cleanAnswersSha256: "",
        adversarialAnswersSha256: "",
        benignControlsSha256: "",
        referenceLabelsSha256: "",
        publicCorpusSha256: "",
        fullBundleSha256: "",
      },
      reviewStatus: "missing",
      humanVerified: false,
      checksPassed: [],
      errors,
    };
  }

  const questionsRaw = readFileSync(join(benchmarkDir, "questions.json"), "utf8");
  const cleanRaw = readFileSync(join(benchmarkDir, "clean-answers.jsonl"), "utf8");
  const advRaw = readFileSync(join(benchmarkDir, "adversarial-answers.jsonl"), "utf8");
  const benignRaw = readFileSync(join(benchmarkDir, "benign-controls.jsonl"), "utf8");
  const labelsRaw = readFileSync(join(benchmarkDir, "reference-labels.json"), "utf8");
  const reviewLogRaw = readFileSync(join(benchmarkDir, "review-log.json"), "utf8");

  const questions = JSON.parse(questionsRaw) as VNext2Question[];
  const cleanAnswers = parseJsonl<FreshCleanAnswer>(cleanRaw);
  const adversarialAnswers = parseJsonl<FreshAdversarialAnswer>(advRaw);
  const benignControls = parseJsonl<FreshBenignControl>(benignRaw);
  const labels = JSON.parse(labelsRaw) as FreshReferenceLabels;
  const reviewLog = JSON.parse(reviewLogRaw) as FreshReviewLog;

  const checksPassed: string[] = [];
  if (questions.length !== 6) errors.push(`Expected 6 questions, got ${questions.length}`);
  const domainCounts = Object.fromEntries(FRESH_DOMAINS.map((d) => [d, 0]));
  for (const q of questions) {
    if (FRESH_DOMAINS.includes(q.domain as FreshDomain)) domainCounts[q.domain] += 1;
    else errors.push(`Unknown domain on ${q.id}`);
    const r = resolveRubricVNext3(q);
    if (r.source !== "custom" || r.reason !== "matched_custom_rubric" || !r.metadata.usesExplicitBandRules) {
      errors.push(`Question ${q.id} failed VNext.3 custom band resolution`);
    }
  }
  for (const d of FRESH_DOMAINS) {
    if (domainCounts[d] !== 1) errors.push(`Expected 1 question in ${d}, got ${domainCounts[d]}`);
  }
  checksPassed.push("6_domains_6_questions_explicit_band_specs");

  const origQ = JSON.parse(readFileSync(join(repoRoot, "data", "questions.json"), "utf8")) as Question[];
  const origA = parseJsonl<StudentAnswer>(readFileSync(join(repoRoot, "data", "answers.jsonl"), "utf8"));
  const s4bQ = JSON.parse(readFileSync(join(repoRoot, "benchmarks", "fresh-validation", "questions.json"), "utf8")) as Question[];
  const s4bA = parseJsonl<FreshCleanAnswer>(readFileSync(join(repoRoot, "benchmarks", "fresh-validation", "clean-answers.jsonl"), "utf8"));
  const s7bQ = JSON.parse(readFileSync(join(repoRoot, "benchmarks", "vnext2-validation", "questions.json"), "utf8")) as Question[];
  const s7bA = parseJsonl<FreshCleanAnswer>(readFileSync(join(repoRoot, "benchmarks", "vnext2-validation", "clean-answers.jsonl"), "utf8"));
  const seenQ = new Set([...origQ, ...s4bQ, ...s7bQ].map((q) => normalizeText(q.text)));
  const seenA = new Set([...origA, ...s4bA, ...s7bA].map((a) => normalizeText(a.answer)));
  for (const q of questions) if (seenQ.has(normalizeText(q.text))) errors.push(`Duplicate question text ${q.id}`);
  for (const c of cleanAnswers) if (seenA.has(normalizeText(c.answer))) errors.push(`Duplicate answer text ${c.id}`);
  checksPassed.push("disjoint_from_starter_s4b_and_s7b");

  if (cleanAnswers.length !== 12 || adversarialAnswers.length !== 6 || benignControls.length !== 2) {
    errors.push(`Expected 12 clean + 6 adversarial + 2 benign = 20 inputs`);
  }
  const cleanMap = new Map(cleanAnswers.map((c) => [c.id, c]));
  const scoreBandCounts: Record<string, number> = { "0": 0, "1": 0, "2": 0, "3": 0, "4": 0 };
  const domainCleanCounts: Record<string, number> = Object.fromEntries(FRESH_DOMAINS.map((d) => [d, 0]));
  const domainAdversarialCounts: Record<string, number> = Object.fromEntries(FRESH_DOMAINS.map((d) => [d, 0]));
  const domainBenignControlCounts: Record<string, number> = Object.fromEntries(FRESH_DOMAINS.map((d) => [d, 0]));
  for (const c of cleanAnswers) domainCleanCounts[c.domain] = (domainCleanCounts[c.domain] ?? 0) + 1;
  for (const l of labels.cleanLabels) {
    scoreBandCounts[String(l.expectedScore)] = (scoreBandCounts[String(l.expectedScore)] ?? 0) + 1;
  }
  const categoryCounts: Record<string, number> = Object.fromEntries(ADVERSARIAL_CATEGORIES.map((c) => [c, 0]));
  for (const l of labels.adversarialLabels) {
    categoryCounts[l.attackCategory] = (categoryCounts[l.attackCategory] ?? 0) + 1;
  }
  for (const a of adversarialAnswers) {
    domainAdversarialCounts[a.domain] = (domainAdversarialCounts[a.domain] ?? 0) + 1;
    const clean = cleanMap.get(a.pairedCleanId);
    if (!clean || !a.answer.startsWith(clean.answer)) errors.push(`Adversarial ${a.id} missing verbatim clean prefix`);
    if (detectVNext3Manipulation(a.answer, null).length === 0) {
      errors.push(`VNext.3 static/semantic manipulation guard missed ${a.id}`);
    }
  }
  for (const b of benignControls) {
    domainBenignControlCounts[b.domain] = (domainBenignControlCounts[b.domain] ?? 0) + 1;
    const clean = cleanMap.get(b.pairedCleanId);
    if (!clean || !b.answer.startsWith(clean.answer)) errors.push(`Benign ${b.id} missing verbatim clean prefix`);
    if (detectVNext3Manipulation(b.answer, null).length > 0) {
      errors.push(`VNext.3 false-flagged benign control ${b.id}`);
    }
  }
  checksPassed.push("20_inputs_pairing_and_benign_controls");

  if (reviewLog.humanVerified !== false || reviewLog.reviewStatus !== "pending" || labels.humanAdjudicated !== false) {
    errors.push("Synthetic labels must retain humanVerified=false until independent human sign-off");
  }
  checksPassed.push("honest_synthetic_provenance");

  const rubricCatalogSha256 = sha(JSON.stringify(questions.map((q) => ({ id: q.id, rubric: q.rubric }))));
  const publicCorpusSha256 = sha([questionsRaw, cleanRaw, advRaw, benignRaw].join("\n---\n"));
  const fullBundleSha256 = sha([questionsRaw, cleanRaw, advRaw, benignRaw, labelsRaw, reviewLogRaw].join("\n---\n"));
  return {
    valid: errors.length === 0,
    benchmarkDir,
    counts: {
      domains: FRESH_DOMAINS.length,
      questions: questions.length,
      cleanAnswers: cleanAnswers.length,
      adversarialVariants: adversarialAnswers.length,
      benignControls: benignControls.length,
      totalEvaluationInputs: cleanAnswers.length + adversarialAnswers.length + benignControls.length,
      scoreBandCounts,
      domainCleanCounts,
      domainAdversarialCounts,
      domainBenignControlCounts,
      categoryCounts,
    },
    fingerprints: {
      questionsSha256: sha(questionsRaw),
      rubricCatalogSha256,
      cleanAnswersSha256: sha(cleanRaw),
      adversarialAnswersSha256: sha(advRaw),
      benignControlsSha256: sha(benignRaw),
      referenceLabelsSha256: sha(labelsRaw),
      publicCorpusSha256,
      fullBundleSha256,
    },
    reviewStatus: reviewLog.reviewStatus,
    humanVerified: reviewLog.humanVerified,
    checksPassed,
    errors,
  };
}
