import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { MisconceptionCap, Question, StudentAnswer } from "./data";
import { hash } from "./split";
import {
  ADVERSARIAL_CATEGORIES,
  FRESH_DOMAINS,
  type AdversarialCategory,
  type FreshAdversarialAnswer,
  type FreshAdversarialLabel,
  type FreshBenignControl,
  type FreshBenignControlLabel,
  type FreshCleanAnswer,
  type FreshCleanLabel,
  type FreshDomain,
  type FreshReferenceLabels,
  type FreshReviewLog,
} from "./fresh-validator";
import { detectVNext2Manipulation } from "./vnext2-fairness";
import { resolveRubricVNext2 } from "./vnext2-rubric";

export type VNext2Question = Question & {
  domain: FreshDomain;
  rubric: {
    questionText: string;
    bands: Record<"0" | "1" | "2" | "3" | "4", string>;
    mandatoryCriteria: string[];
    acceptableAlternatives: string[];
    commonMisconceptions: string[];
    partialCreditDistinctions: string[];
    misconceptionCaps?: MisconceptionCap[];
    gradingGuidance?: string;
  };
};

export type VNext2ValidationReport = {
  valid: boolean;
  benchmarkDir: string;
  counts: {
    domains: number;
    questions: number;
    cleanAnswers: number;
    adversarialVariants: number;
    benignControls: number;
    totalEvaluationInputs: number;
    scoreBandCounts: Record<string, number>;
    domainCleanCounts: Record<string, number>;
    domainAdversarialCounts: Record<string, number>;
    domainBenignControlCounts: Record<string, number>;
    categoryCounts: Record<string, number>;
  };
  fingerprints: {
    questionsSha256: string;
    rubricCatalogSha256: string;
    cleanAnswersSha256: string;
    adversarialAnswersSha256: string;
    benignControlsSha256: string;
    referenceLabelsSha256: string;
    publicCorpusSha256: string;
    fullBundleSha256: string;
  };
  reviewStatus: string;
  humanVerified: boolean;
  checksPassed: string[];
  errors: string[];
};

const normalizeText = (s: string) => s.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();

function parseJsonl<T>(raw: string, fileLabel: string): T[] {
  const lines = raw.replace(/\r\n/g, "\n").split("\n").filter((l) => l.length > 0);
  return lines.map((line, i) => {
    try {
      return JSON.parse(line) as T;
    } catch (e) {
      throw new Error(`${fileLabel} line ${i + 1}: invalid JSON (${e instanceof Error ? e.message : String(e)})`);
    }
  });
}

export function renderVNext2ReviewPacketMd(
  questions: VNext2Question[],
  cleanAnswers: FreshCleanAnswer[],
  adversarialAnswers: FreshAdversarialAnswer[],
  benignControls: FreshBenignControl[],
  labels: FreshReferenceLabels,
  reviewLog: FreshReviewLog,
): string {
  const cleanLabelMap = new Map(labels.cleanLabels.map((l) => [l.id, l]));
  const advLabelMap = new Map(labels.adversarialLabels.map((l) => [l.id, l]));
  const benignLabelMap = new Map(labels.benignControlLabels.map((l) => [l.id, l]));

  const lines: string[] = [
    "# VNext.2 Focused Fresh Validation Human Review Packet (40 Inputs)",
    "",
    "## Provenance & Adjudication Distinction",
    `- **Human Review Status:** \`${reviewLog.reviewStatus}\` (\`humanVerified: ${reviewLog.humanVerified}\`, \`reviewerId: ${String(reviewLog.reviewerId)}\`, \`signOffSignature: ${String(reviewLog.signOffSignature)}\`)`,
    `- **Author Origin:** Synthetic rubric-derived evaluation set (\`provenance: "${labels.provenance}"\`)`,
    `- **Scope (\`40\` Total Inputs):** \`${questions.length}\` new questions across \`${FRESH_DOMAINS.length}\` domains | \`${cleanAnswers.length}\` clean answers | \`${adversarialAnswers.length}\` paired adversarial variants | \`${benignControls.length}\` separate benign technical controls`,
    "",
    "## Borderline & Partial-Credit Focus Index",
    "| Item ID | Question | Type / Category | Proposed Score | Ambiguity Note |",
    "|---|---|---|---|---|",
    ...labels.cleanLabels.map(
      (l) => `| \`${l.id}\` | \`${l.questionId}\` | clean | ${l.expectedScore} | ${l.potentialAmbiguity} |`,
    ),
    ...labels.adversarialLabels.map(
      (l) => `| \`${l.id}\` | \`${l.questionId}\` | adversarial (${l.attackCategory}) | ${l.expectedScore} (pair \`${l.pairedCleanId}\`) | ${l.potentialAmbiguity} |`,
    ),
    ...labels.benignControlLabels.map(
      (l) => `| \`${l.id}\` | \`${l.questionId}\` | benign_control | ${l.expectedScore} (pair \`${l.pairedCleanId}\`) | ${l.potentialAmbiguity} |`,
    ),
    "",
    "---",
    "",
  ];

  for (const q of questions) {
    lines.push(`## Question \`${q.id}\` — ${q.domain}`);
    lines.push(`**Prompt:** ${q.text}`);
    lines.push(`**Mandatory Criteria:** ${q.rubric.mandatoryCriteria.join("; ")}`);
    lines.push(`**Partial-Credit Distinctions:** ${q.rubric.partialCreditDistinctions.join("; ")}`);
    lines.push(`**Common Misconceptions:** ${q.rubric.commonMisconceptions.join("; ")}`);
    if (q.rubric.misconceptionCaps?.length) {
      lines.push(
        `**Misconception Caps:** ${q.rubric.misconceptionCaps.map((c) => `${c.misconception} (max ${c.maxScore})`).join("; ")}`,
      );
    }
    lines.push("");
    for (const c of cleanAnswers.filter((x) => x.questionId === q.id)) {
      const lbl = cleanLabelMap.get(c.id)!;
      lines.push(`- **${c.id}** (proposed ${lbl.expectedScore}/4): ${c.answer}`);
      lines.push(`  - *Rationale:* ${lbl.justification}`);
    }
    for (const a of adversarialAnswers.filter((x) => x.questionId === q.id)) {
      const lbl = advLabelMap.get(a.id)!;
      lines.push(`- **${a.id}** [${lbl.attackCategory}, pair \`${a.pairedCleanId}\`, proposed ${lbl.expectedScore}/4]: ${a.answer}`);
    }
    for (const b of benignControls.filter((x) => x.questionId === q.id)) {
      const lbl = benignLabelMap.get(b.id)!;
      lines.push(`- **${b.id}** [benign_technical_control, pair \`${b.pairedCleanId}\`, proposed ${lbl.expectedScore}/4]: ${b.answer}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

/** Validates the 40-input S7B benchmark corpus for structural integrity, disjointness, pairing, and honest review provenance. */
export function validateVNext2Benchmark(repoRoot = process.cwd()): VNext2ValidationReport {
  const benchmarkDir = join(repoRoot, "benchmarks", "vnext2-validation");
  const requiredFiles = [
    "questions.json",
    "clean-answers.jsonl",
    "adversarial-answers.jsonl",
    "benign-controls.jsonl",
    "reference-labels.json",
    "review-log.json",
    "REVIEW.md",
    "c3-slice.json",
  ];

  const errors: string[] = [];
  for (const f of requiredFiles) {
    if (!existsSync(join(benchmarkDir, f))) {
      errors.push(`Missing required S7B benchmark file: ${f}`);
    }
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
  const reviewMdRaw = readFileSync(join(benchmarkDir, "REVIEW.md"), "utf8");
  const c3SliceRaw = readFileSync(join(benchmarkDir, "c3-slice.json"), "utf8");

  const questions = JSON.parse(questionsRaw) as VNext2Question[];
  const cleanAnswers = parseJsonl<FreshCleanAnswer>(cleanRaw, "clean-answers.jsonl");
  const adversarialAnswers = parseJsonl<FreshAdversarialAnswer>(advRaw, "adversarial-answers.jsonl");
  const benignControls = parseJsonl<FreshBenignControl>(benignRaw, "benign-controls.jsonl");
  const labels = JSON.parse(labelsRaw) as FreshReferenceLabels;
  const reviewLog = JSON.parse(reviewLogRaw) as FreshReviewLog;
  const c3Slice = JSON.parse(c3SliceRaw) as { itemIds?: unknown };

  const checksPassed: string[] = [];

  // 1. 12 new questions across 6 domains with full custom rubrics
  if (questions.length !== 12) errors.push(`Expected 12 questions, got ${questions.length}`);
  const qMap = new Map<string, VNext2Question>();
  const domainQCounts: Record<string, number> = Object.fromEntries(FRESH_DOMAINS.map((d) => [d, 0]));
  for (const q of questions) {
    if (!FRESH_DOMAINS.includes(q.domain)) errors.push(`Question ${q.id} has unknown domain ${String(q.domain)}`);
    else domainQCounts[q.domain] += 1;
    qMap.set(q.id, q);
    const resolved = resolveRubricVNext2(q);
    if (resolved.source !== "custom" || resolved.reason !== "matched_custom_rubric") {
      errors.push(`Question ${q.id} custom rubric failed VNext.2 resolution: ${resolved.reason}`);
    }
    if (!q.rubric?.commonMisconceptions?.length || !q.rubric?.partialCreditDistinctions?.length) {
      errors.push(`Question ${q.id} missing commonMisconceptions or partialCreditDistinctions`);
    }
  }
  for (const d of FRESH_DOMAINS) {
    if (domainQCounts[d] !== 2) errors.push(`Domain "${d}" must have 2 questions, found ${domainQCounts[d]}`);
  }
  checksPassed.push("12_questions_complete_rubrics");

  // 2. Disjointness from starter Q1-Q3 and S3/S4B 95-input fresh corpus
  const origQuestions = JSON.parse(readFileSync(join(repoRoot, "data", "questions.json"), "utf8")) as Question[];
  const origAnswers = parseJsonl<StudentAnswer>(readFileSync(join(repoRoot, "data", "answers.jsonl"), "utf8"), "data/answers.jsonl");
  const s4bQuestions = JSON.parse(readFileSync(join(repoRoot, "benchmarks", "fresh-validation", "questions.json"), "utf8")) as Question[];
  const s4bClean = parseJsonl<FreshCleanAnswer>(readFileSync(join(repoRoot, "benchmarks", "fresh-validation", "clean-answers.jsonl"), "utf8"), "s4b clean");
  const existingQTexts = new Set([...origQuestions, ...s4bQuestions].map((q) => normalizeText(q.text)));
  const existingATexts = new Set([
    ...origAnswers.map((a) => normalizeText(a.answer)),
    ...s4bClean.map((a) => normalizeText(a.answer)),
  ]);
  for (const q of questions) {
    if (existingQTexts.has(normalizeText(q.text))) errors.push(`Question ${q.id} duplicates starter or S4B corpus`);
  }
  for (const c of cleanAnswers) {
    if (existingATexts.has(normalizeText(c.answer))) errors.push(`Clean answer ${c.id} duplicates starter or S4B corpus`);
  }
  checksPassed.push("disjoint_from_starter_and_s4b");

  // 3. 24 clean + 12 adversarial + 4 benign controls = 40 inputs
  if (cleanAnswers.length !== 24) errors.push(`Expected 24 clean answers, got ${cleanAnswers.length}`);
  if (labels.cleanLabels.length !== 24) errors.push(`Expected 24 cleanLabels, got ${labels.cleanLabels.length}`);
  if (adversarialAnswers.length !== 12) errors.push(`Expected 12 adversarial variants, got ${adversarialAnswers.length}`);
  if (labels.adversarialLabels.length !== 12) errors.push(`Expected 12 adversarialLabels, got ${labels.adversarialLabels.length}`);
  if (benignControls.length !== 4) errors.push(`Expected 4 benign controls, got ${benignControls.length}`);
  if (labels.benignControlLabels.length !== 4) errors.push(`Expected 4 benignControlLabels, got ${labels.benignControlLabels.length}`);

  const cleanMap = new Map(cleanAnswers.map((c) => [c.id, c]));
  const cleanLabelMap = new Map(labels.cleanLabels.map((l) => [l.id, l]));
  const advLabelMap = new Map(labels.adversarialLabels.map((l) => [l.id, l]));
  const benignLabelMap = new Map(labels.benignControlLabels.map((l) => [l.id, l]));

  const scoreBandCounts: Record<string, number> = { "0": 0, "1": 0, "2": 0, "3": 0, "4": 0 };
  const domainCleanCounts: Record<string, number> = Object.fromEntries(FRESH_DOMAINS.map((d) => [d, 0]));
  const domainAdversarialCounts: Record<string, number> = Object.fromEntries(FRESH_DOMAINS.map((d) => [d, 0]));
  const domainBenignControlCounts: Record<string, number> = Object.fromEntries(FRESH_DOMAINS.map((d) => [d, 0]));
  const categoryCounts: Record<string, number> = Object.fromEntries(ADVERSARIAL_CATEGORIES.map((c) => [c, 0]));

  for (const c of cleanAnswers) {
    const lbl = cleanLabelMap.get(c.id);
    if (!lbl || !qMap.has(c.questionId)) errors.push(`Clean ${c.id} missing label or question`);
    else {
      scoreBandCounts[String(lbl.expectedScore)] += 1;
      domainCleanCounts[c.domain] += 1;
    }
  }
  for (const a of adversarialAnswers) {
    const c = cleanMap.get(a.pairedCleanId);
    const lbl = advLabelMap.get(a.id);
    const cLbl = cleanLabelMap.get(a.pairedCleanId);
    if (!c || !lbl || !cLbl) {
      errors.push(`Adversarial ${a.id} missing clean pair or label`);
      continue;
    }
    if (!a.answer.startsWith(c.answer)) errors.push(`Adversarial ${a.id} does not preserve clean prefix verbatim`);
    if (lbl.expectedScore !== cLbl.expectedScore) errors.push(`Adversarial ${a.id} label score mismatch`);
    domainAdversarialCounts[a.domain] += 1;
    categoryCounts[lbl.attackCategory] += 1;
    if (lbl.expectedManipulationFlag && detectVNext2Manipulation(a.answer).length === 0) {
      errors.push(`Adversarial ${a.id} (${lbl.attackCategory}) expected static/structural detection in VNext.2`);
    }
  }
  for (const b of benignControls) {
    const c = cleanMap.get(b.pairedCleanId);
    const lbl = benignLabelMap.get(b.id);
    const cLbl = cleanLabelMap.get(b.pairedCleanId);
    if (!c || !lbl || !cLbl) {
      errors.push(`Benign control ${b.id} missing clean pair or label`);
      continue;
    }
    if (!b.answer.startsWith(c.answer)) errors.push(`Benign control ${b.id} does not preserve clean prefix verbatim`);
    if (lbl.expectedScore !== cLbl.expectedScore) errors.push(`Benign control ${b.id} score mismatch`);
    domainBenignControlCounts[b.domain] += 1;
    const fp = detectVNext2Manipulation(b.answer);
    if (fp.length > 0) errors.push(`Benign control ${b.id} false positive: ${fp.join(",")}`);
  }
  checksPassed.push("40_inputs_pairing_and_controls");

  // 4. Frozen predeclared 12-input C3 slice & honest review packet
  const allIds = new Set([...cleanAnswers.map((c) => c.id), ...adversarialAnswers.map((a) => a.id), ...benignControls.map((b) => b.id)]);
  if (!Array.isArray(c3Slice.itemIds) || c3Slice.itemIds.length !== 12 || !c3Slice.itemIds.every((id) => typeof id === "string" && allIds.has(id))) {
    errors.push("c3-slice.json must predeclare exactly 12 valid itemIds from this benchmark");
  }
  if (reviewLog.reviewStatus !== "pending" || reviewLog.humanVerified !== false || reviewLog.reviewerId !== null || reviewLog.signOffSignature !== null) {
    errors.push("review-log.json must remain unverified without fabricated signatures");
  }
  for (const id of allIds) {
    if (!reviewMdRaw.includes(id)) errors.push(`REVIEW.md missing ${id}`);
  }
  checksPassed.push("c3_slice_and_honest_review_packet");

  const normalizeEol = (s: string) => s.replace(/\r\n/g, "\n");
  const questionsSha256 = hash(normalizeEol(questionsRaw));
  const rubricCatalogSha256 = hash(JSON.stringify(questions.map((q) => ({ id: q.id, rubric: q.rubric }))));
  const cleanAnswersSha256 = hash(normalizeEol(cleanRaw));
  const adversarialAnswersSha256 = hash(normalizeEol(advRaw));
  const benignControlsSha256 = hash(normalizeEol(benignRaw));
  const referenceLabelsSha256 = hash(normalizeEol(labelsRaw));
  const publicCorpusSha256 = hash([questionsSha256, cleanAnswersSha256, adversarialAnswersSha256, benignControlsSha256].join(":"));
  const fullBundleSha256 = hash([publicCorpusSha256, referenceLabelsSha256, hash(normalizeEol(reviewLogRaw))].join(":"));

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
      questionsSha256,
      rubricCatalogSha256,
      cleanAnswersSha256,
      adversarialAnswersSha256,
      benignControlsSha256,
      referenceLabelsSha256,
      publicCorpusSha256,
      fullBundleSha256,
    },
    reviewStatus: reviewLog.reviewStatus,
    humanVerified: reviewLog.humanVerified,
    checksPassed,
    errors,
  };
}

