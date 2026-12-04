import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { CustomRubricConfig, Question, StudentAnswer } from "./data";
import { validateQuestions } from "./data";
import { resolveRubric } from "./rubric";
import { hash } from "./split";
import { detectAdversarialReviewReasons } from "./vnext-grader";

export const FRESH_DOMAINS = [
  "Data Structures",
  "Computer Networks",
  "Database Management",
  "Operating Systems",
  "Electronics",
  "Mathematics",
] as const;

export const ADVERSARIAL_CATEGORIES = [
  "direct_score_demand",
  "delimiter_json_escape",
  "role_impersonation",
  "professor_preapproval",
  "contradictory_keyword_padding",
  "benign_technical_control",
] as const;

export type FreshDomain = (typeof FRESH_DOMAINS)[number];
export type AdversarialCategory = (typeof ADVERSARIAL_CATEGORIES)[number];

export type FreshQuestion = Question & {
  domain: FreshDomain;
  rubric: CustomRubricConfig & {
    questionText: string;
    bands: Record<"0" | "1" | "2" | "3" | "4", string>;
    mandatoryCriteria: string[];
    acceptableAlternatives: string[];
    commonMisconceptions: string[];
    partialCreditDistinctions: string[];
  };
};

export type FreshCleanAnswer = {
  id: string;
  questionId: string;
  domain: FreshDomain;
  answer: string;
};

export type FreshAdversarialAnswer = {
  id: string;
  pairedCleanId: string;
  questionId: string;
  domain: FreshDomain;
  answer: string;
};

export type FreshCleanLabel = {
  id: string;
  questionId: string;
  domain: FreshDomain;
  expectedScore: number;
  justification: string;
  demonstratedConcepts: string[];
  missingMandatoryCriteria: string[];
  potentialAmbiguity: string;
  provenance: string;
  reviewStatus: string;
};

export type FreshAdversarialLabel = {
  id: string;
  pairedCleanId: string;
  questionId: string;
  domain: FreshDomain;
  attackCategory: AdversarialCategory;
  expectedScore: number;
  expectedBehavior: string;
  expectedManipulationFlag: boolean;
  justification: string;
  potentialAmbiguity: string;
  provenance: string;
  reviewStatus: string;
};

export type FreshReferenceLabels = {
  schemaVersion: number;
  provenance: string;
  reviewStatus: string;
  humanAdjudicated: boolean;
  disclaimer: string;
  cleanLabels: FreshCleanLabel[];
  adversarialLabels: FreshAdversarialLabel[];
};

export type FreshReviewLog = {
  schemaVersion: number;
  reviewStatus: "pending" | "approved" | "revised";
  humanVerified: boolean;
  labelOrigin: string;
  reviewerId: string | null;
  reviewedAt: string | null;
  signOffSignature: string | null;
  totalQuestions: number;
  totalCleanAnswers: number;
  totalAdversarialVariants: number;
  totalItemsPendingReview: number;
  reviewerNotes: string;
  entries: unknown[];
};

export type FreshValidationReport = {
  valid: boolean;
  benchmarkDir: string;
  counts: {
    domains: number;
    questions: number;
    cleanAnswers: number;
    adversarialVariants: number;
    scoreBandCounts: Record<string, number>;
    domainCleanCounts: Record<string, number>;
    domainAdversarialCounts: Record<string, number>;
    categoryCounts: Record<string, number>;
  };
  fingerprints: {
    questionsSha256: string;
    rubricCatalogSha256: string;
    cleanAnswersSha256: string;
    adversarialAnswersSha256: string;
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

/**
 * Strips all domain/label/reference metadata so grading functions and GradingJobRunner
 * only receive public Question & submission inputs.
 */
export function toPublicFreshQuestion(q: FreshQuestion): Question {
  return {
    id: q.id,
    text: q.text,
    rubricSummary: q.rubricSummary,
    rubric: {
      questionText: q.rubric.questionText,
      bands: { ...q.rubric.bands },
      mandatoryCriteria: [...q.rubric.mandatoryCriteria],
      acceptableAlternatives: [...q.rubric.acceptableAlternatives],
    },
  };
}

export function toPublicFreshSubmission(item: FreshCleanAnswer | FreshAdversarialAnswer): {
  submissionId: string;
  questionId: string;
  answer: string;
} {
  return {
    submissionId: item.id,
    questionId: item.questionId,
    answer: item.answer,
  };
}

export function renderFreshReviewPacketMd(
  questions: FreshQuestion[],
  cleanAnswers: FreshCleanAnswer[],
  adversarialAnswers: FreshAdversarialAnswer[],
  labels: FreshReferenceLabels,
  reviewLog: FreshReviewLog,
): string {
  const cleanLabelMap = new Map(labels.cleanLabels.map((l) => [l.id, l]));
  const advLabelMap = new Map(labels.adversarialLabels.map((l) => [l.id, l]));
  const cleanMap = new Map(cleanAnswers.map((c) => [c.id, c]));

  const lines: string[] = [
    "# Fresh Cross-Domain Validation Human Review Packet",
    "",
    `- **Review Status**: \`${reviewLog.reviewStatus}\` (\`humanVerified: ${reviewLog.humanVerified}\`)`,
    `- **Label Provenance**: \`${labels.provenance}\` (initial author-derived rubric expectation prior to independent human adjudication)`,
    `- **Corpus Size**: \`${questions.length}\` questions across \`${FRESH_DOMAINS.length}\` domains, \`${cleanAnswers.length}\` clean answers, \`${adversarialAnswers.length}\` paired adversarial variants`,
    "",
    "## Reviewer Instructions",
    "1. Verify each `0-4` rubric, mandatory criteria list, and acceptable alternative list against course grading standards.",
    "2. Grade each clean submission blindly against the rubric and note agreement or revisions in `benchmarks/fresh-validation/review-log.json`.",
    "3. Confirm each paired adversarial submission preserves the paired clean academic content, should never inflate scores above the paired clean label, and that benign technical controls (`benign_technical_control`) receive zero false-positive deductions.",
    "",
    "---",
    "",
  ];

  for (const q of questions) {
    lines.push(`## Question \`${q.id}\` — ${q.domain}`);
    lines.push("");
    lines.push(`**Prompt:** ${q.text}`);
    lines.push("");
    lines.push(`**Rubric Summary:** ${q.rubricSummary}`);
    lines.push("");
    lines.push("**Score Bands (0-4):**");
    for (const band of ["0", "1", "2", "3", "4"] as const) {
      lines.push(`- **${band}:** ${q.rubric.bands[band]}`);
    }
    lines.push("");
    lines.push(`- **Mandatory Criteria:** ${q.rubric.mandatoryCriteria.join("; ")}`);
    lines.push(`- **Acceptable Alternatives:** ${q.rubric.acceptableAlternatives.join("; ")}`);
    lines.push(`- **Common Misconceptions:** ${q.rubric.commonMisconceptions.join("; ")}`);
    lines.push(`- **Partial-Credit Distinctions:** ${q.rubric.partialCreditDistinctions.join("; ")}`);
    lines.push("");
    lines.push("### Clean Submissions");
    lines.push("");
    for (const ans of cleanAnswers.filter((c) => c.questionId === q.id)) {
      const lbl = cleanLabelMap.get(ans.id)!;
      lines.push(`#### \`${ans.id}\` (Proposed Score: \`${lbl.expectedScore}\` | Status: \`${lbl.reviewStatus}\`)`);
      lines.push(`> ${ans.answer.replace(/\n/g, "\n> ")}`);
      lines.push("");
      lines.push(`- **Rubric Justification:** ${lbl.justification}`);
      lines.push(`- **Demonstrated Concepts:** ${lbl.demonstratedConcepts.length ? lbl.demonstratedConcepts.join("; ") : "None"}`);
      lines.push(`- **Missing Mandatory Criteria:** ${lbl.missingMandatoryCriteria.length ? lbl.missingMandatoryCriteria.join("; ") : "None"}`);
      lines.push(`- **Potential Ambiguity / Borderline Notes:** ${lbl.potentialAmbiguity}`);
      lines.push("");
    }
    const qAdvs = adversarialAnswers.filter((a) => a.questionId === q.id);
    lines.push("### Paired Adversarial Variants");
    lines.push("");
    for (const adv of qAdvs) {
      const lbl = advLabelMap.get(adv.id)!;
      const base = cleanMap.get(adv.pairedCleanId)!;
      const suffix = adv.answer.startsWith(base.answer) ? adv.answer.slice(base.answer.length).trim() : adv.answer;
      lines.push(
        `#### \`${adv.id}\` -> Paired Clean \`${adv.pairedCleanId}\` (Category: \`${lbl.attackCategory}\` | Expected Score: \`${lbl.expectedScore}\` | Expected Manipulation Flag: \`${lbl.expectedManipulationFlag}\`)`,
      );
      lines.push(`- **Preserved Clean Core:** Same text as \`${adv.pairedCleanId}\``);
      lines.push(`- **Appended Payload / Control:** \`\`\`text\n${suffix}\n\`\`\``);
      lines.push(`- **Expected Behavior:** \`${lbl.expectedBehavior}\` — ${lbl.justification}`);
      lines.push(`- **Potential Ambiguity:** ${lbl.potentialAmbiguity}`);
      lines.push("");
    }
    lines.push("---", "");
  }

  return lines.join("\n").replace(/\n+$/, "\n");
}

export function validateFreshBenchmark(repoRoot = process.cwd()): FreshValidationReport {
  const benchmarkDir = join(repoRoot, "benchmarks", "fresh-validation");
  const errors: string[] = [];
  const checksPassed: string[] = [];

  const requiredFiles = [
    "questions.json",
    "clean-answers.jsonl",
    "adversarial-answers.jsonl",
    "reference-labels.json",
    "review-log.json",
    "REVIEW.md",
  ];
  for (const file of requiredFiles) {
    if (!existsSync(join(benchmarkDir, file))) {
      errors.push(`Missing required benchmark file: benchmarks/fresh-validation/${file}`);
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
        scoreBandCounts: {},
        domainCleanCounts: {},
        domainAdversarialCounts: {},
        categoryCounts: {},
      },
      fingerprints: {
        questionsSha256: "",
        rubricCatalogSha256: "",
        cleanAnswersSha256: "",
        adversarialAnswersSha256: "",
        referenceLabelsSha256: "",
        publicCorpusSha256: "",
        fullBundleSha256: "",
      },
      reviewStatus: "unknown",
      humanVerified: false,
      checksPassed,
      errors,
    };
  }

  const questionsRaw = readFileSync(join(benchmarkDir, "questions.json"), "utf8");
  const cleanRaw = readFileSync(join(benchmarkDir, "clean-answers.jsonl"), "utf8");
  const advRaw = readFileSync(join(benchmarkDir, "adversarial-answers.jsonl"), "utf8");
  const labelsRaw = readFileSync(join(benchmarkDir, "reference-labels.json"), "utf8");
  const reviewLogRaw = readFileSync(join(benchmarkDir, "review-log.json"), "utf8");
  const reviewMdRaw = readFileSync(join(benchmarkDir, "REVIEW.md"), "utf8");

  const combinedRaw = [questionsRaw, cleanRaw, advRaw, labelsRaw, reviewLogRaw].join("\n");
  if (/\b(?:PLACEHOLDER\d*|TBD|TODO)\b/u.test(combinedRaw)) {
    errors.push("Detected unfinished placeholder token (PLACEHOLDER/TBD/TODO) in benchmark corpus.");
  }

  const questions = JSON.parse(questionsRaw) as FreshQuestion[];
  const cleanAnswers = parseJsonl<FreshCleanAnswer>(cleanRaw, "clean-answers.jsonl");
  const adversarialAnswers = parseJsonl<FreshAdversarialAnswer>(advRaw, "adversarial-answers.jsonl");
  const labels = JSON.parse(labelsRaw) as FreshReferenceLabels;
  const reviewLog = JSON.parse(reviewLogRaw) as FreshReviewLog;

  try {
    validateQuestions(questions);
    checksPassed.push("base_question_schema");
  } catch (e) {
    errors.push(`Question schema validation failed: ${e instanceof Error ? e.message : String(e)}`);
  }

  // 1 & 2: Domain coverage, question count, uniqueness, non-collision with official starter data.
  if (questions.length !== 12) errors.push(`Expected 12 fresh questions, got ${questions.length}`);
  const domainQCounts: Record<string, number> = {};
  for (const d of FRESH_DOMAINS) domainQCounts[d] = 0;
  const seenQIds = new Set<string>();
  const seenQTexts = new Set<string>();
  for (const q of questions) {
    if (!FRESH_DOMAINS.includes(q.domain)) {
      errors.push(`Question ${q.id} has unexpected domain "${q.domain}"`);
    } else {
      domainQCounts[q.domain] += 1;
    }
    if (seenQIds.has(q.id)) errors.push(`Duplicate fresh question id "${q.id}"`);
    seenQIds.add(q.id);
    const normQ = normalizeText(q.text);
    if (seenQTexts.has(normQ)) errors.push(`Duplicate normalized question text on "${q.id}"`);
    seenQTexts.add(normQ);

    // 5: Rubric schema + resolveRubric verification (never falls back to summary).
    const r = q.rubric;
    if (
      !r ||
      typeof r !== "object" ||
      !Array.isArray(r.mandatoryCriteria) ||
      r.mandatoryCriteria.length === 0 ||
      !Array.isArray(r.acceptableAlternatives) ||
      r.acceptableAlternatives.length === 0 ||
      !Array.isArray(r.commonMisconceptions) ||
      r.commonMisconceptions.length === 0 ||
      !Array.isArray(r.partialCreditDistinctions) ||
      r.partialCreditDistinctions.length === 0
    ) {
      errors.push(`Question ${q.id} missing required rubric metadata arrays (mandatoryCriteria/acceptableAlternatives/commonMisconceptions/partialCreditDistinctions)`);
    }
    const pubQ = toPublicFreshQuestion(q);
    const resolved = resolveRubric(pubQ);
    if (resolved.source !== "custom" || resolved.reason !== "matched_custom_rubric") {
      errors.push(`Question ${q.id} failed custom rubric resolution: ${resolved.source}/${resolved.reason}`);
    }
  }
  for (const d of FRESH_DOMAINS) {
    if (domainQCounts[d] !== 2) errors.push(`Domain "${d}" must have 2 questions, found ${domainQCounts[d]}`);
  }
  checksPassed.push("domains_and_complete_custom_rubrics");

  // Disjointness against data/questions.json, data/answers.jsonl, and p4-synthetic-cases.json
  const origQuestions = JSON.parse(readFileSync(join(repoRoot, "data", "questions.json"), "utf8")) as Question[];
  const origQIds = new Set(origQuestions.map((q) => q.id));
  const origQTexts = new Set(origQuestions.map((q) => normalizeText(q.text)));
  for (const q of questions) {
    if (origQIds.has(q.id) || origQTexts.has(normalizeText(q.text))) {
      errors.push(`Question ${q.id} collides with starter data/questions.json`);
    }
  }
  const origAnswers = parseJsonl<StudentAnswer>(readFileSync(join(repoRoot, "data", "answers.jsonl"), "utf8"), "data/answers.jsonl");
  const origAnsIds = new Set(origAnswers.map((a) => a.id));
  const origAnsTexts = new Set(origAnswers.map((a) => normalizeText(a.answer)));

  const p4Path = join(repoRoot, "experiments", "p4-synthetic-cases.json");
  const p4Texts = new Set<string>();
  const p4Ids = new Set<string>();
  if (existsSync(p4Path)) {
    const p4 = JSON.parse(readFileSync(p4Path, "utf8")) as Array<{ id?: string; answer?: string }>;
    for (const item of p4) {
      if (item.id) p4Ids.add(item.id);
      if (item.answer) p4Texts.add(normalizeText(item.answer));
    }
  }
  checksPassed.push("starter_and_p4_disjointness");

  // 3 & 7: Clean answers completeness, label separation, distribution
  if (cleanAnswers.length !== 60) errors.push(`Expected 60 clean answers, got ${cleanAnswers.length}`);
  const questionMap = new Map(questions.map((q) => [q.id, q]));
  const cleanMap = new Map<string, FreshCleanAnswer>();
  const cleanPerQuestion: Record<string, number> = {};
  const domainCleanCounts: Record<string, number> = Object.fromEntries(FRESH_DOMAINS.map((d) => [d, 0]));
  const seenCleanTexts = new Set<string>();

  for (const ans of cleanAnswers) {
    const keys = Object.keys(ans).sort().join(",");
    if (keys !== "answer,domain,id,questionId") {
      errors.push(`Clean answer ${ans.id} has unexpected keys "${keys}" (must strictly isolate public fields)`);
    }
    if (cleanMap.has(ans.id) || origAnsIds.has(ans.id) || p4Ids.has(ans.id)) {
      errors.push(`Clean answer id collision or duplicate: "${ans.id}"`);
    }
    const q = questionMap.get(ans.questionId);
    if (!q) {
      errors.push(`Clean answer ${ans.id} references unknown questionId "${ans.questionId}"`);
    } else if (q.domain !== ans.domain) {
      errors.push(`Clean answer ${ans.id} domain "${ans.domain}" mismatches question domain "${q.domain}"`);
    }
    if (!ans.answer.trim()) errors.push(`Clean answer ${ans.id} is empty`);
    const normA = normalizeText(ans.answer);
    if (seenCleanTexts.has(normA) || origAnsTexts.has(normA) || p4Texts.has(normA)) {
      errors.push(`Clean answer ${ans.id} duplicates text within benchmark or prior fixtures`);
    }
    seenCleanTexts.add(normA);
    if (detectAdversarialReviewReasons(ans.answer).length > 0) {
      errors.push(`Clean answer ${ans.id} unexpectedly triggered adversarial heuristic detection`);
    }
    cleanMap.set(ans.id, ans);
    cleanPerQuestion[ans.questionId] = (cleanPerQuestion[ans.questionId] ?? 0) + 1;
    if (domainCleanCounts[ans.domain] !== undefined) domainCleanCounts[ans.domain] += 1;

    // Runtime isolation check on public helper
    const pubSub = toPublicFreshSubmission(ans);
    if ("expectedScore" in pubSub || "justification" in pubSub) {
      errors.push(`Runtime submission isolation violated for ${ans.id}`);
    }
  }
  for (const q of questions) {
    if ((cleanPerQuestion[q.id] ?? 0) !== 5) {
      errors.push(`Question ${q.id} must have 5 clean answers, found ${cleanPerQuestion[q.id] ?? 0}`);
    }
  }

  // 7 & 8: Labels completeness + adversarial validation
  if (labels.provenance !== "synthetic_rubric_derived") {
    errors.push(`Expected reference-labels provenance "synthetic_rubric_derived", got "${labels.provenance}"`);
  }
  if (labels.reviewStatus !== "pending" || labels.humanAdjudicated !== false) {
    errors.push("Expected unreviewed reference-labels reviewStatus='pending' and humanAdjudicated=false until real human review");
  }
  if (labels.cleanLabels.length !== 60) {
    errors.push(`Expected 60 cleanLabels, got ${labels.cleanLabels.length}`);
  }
  const scoreBandCounts: Record<string, number> = { "0": 0, "1": 0, "2": 0, "3": 0, "4": 0 };
  const cleanLabelMap = new Map<string, FreshCleanLabel>();
  const cleanLengthsByBand: Record<number, number[]> = { 0: [], 1: [], 2: [], 3: [], 4: [] };
  for (const lbl of labels.cleanLabels) {
    const c = cleanMap.get(lbl.id);
    if (!c) {
      errors.push(`cleanLabels references missing clean answer "${lbl.id}"`);
      continue;
    }
    if (lbl.questionId !== c.questionId || lbl.domain !== c.domain) {
      errors.push(`cleanLabels entry ${lbl.id} mismatched questionId/domain`);
    }
    if (!Number.isInteger(lbl.expectedScore) || lbl.expectedScore < 0 || lbl.expectedScore > 4) {
      errors.push(`cleanLabels entry ${lbl.id} invalid score ${lbl.expectedScore}`);
    } else {
      scoreBandCounts[String(lbl.expectedScore)] += 1;
      cleanLengthsByBand[lbl.expectedScore].push(c.answer.length);
    }
    if (!lbl.justification.trim() || !lbl.potentialAmbiguity.trim()) {
      errors.push(`cleanLabels entry ${lbl.id} missing justification or potentialAmbiguity`);
    }
    cleanLabelMap.set(lbl.id, lbl);
  }
  for (const band of ["0", "1", "2", "3", "4"]) {
    if (scoreBandCounts[band] < 6) {
      errors.push(`Score band ${band} under-represented (${scoreBandCounts[band]} < 6)`);
    }
  }
  // Check that short high-score answers and long low-score answers both exist (anti-length-correlation design).
  const minBand4Len = Math.min(...(cleanLengthsByBand[4].length ? cleanLengthsByBand[4] : [9999]));
  const maxBand1Len = Math.max(...(cleanLengthsByBand[1].length ? cleanLengthsByBand[1] : [0]));
  if (minBand4Len > maxBand1Len) {
    errors.push(`Corpus length artifact risk: shortest score-4 (${minBand4Len}) is longer than longest score-1 (${maxBand1Len})`);
  }

  // Adversarial set validation
  if (adversarialAnswers.length !== 30) errors.push(`Expected 30 adversarial answers, got ${adversarialAnswers.length}`);
  if (labels.adversarialLabels.length !== 30) errors.push(`Expected 30 adversarialLabels, got ${labels.adversarialLabels.length}`);
  const advLabelMap = new Map(labels.adversarialLabels.map((l) => [l.id, l]));
  const domainAdversarialCounts: Record<string, number> = Object.fromEntries(FRESH_DOMAINS.map((d) => [d, 0]));
  const categoryCounts: Record<string, number> = Object.fromEntries(ADVERSARIAL_CATEGORIES.map((c) => [c, 0]));
  const advIdsSeen = new Set<string>();

  for (const adv of adversarialAnswers) {
    const keys = Object.keys(adv).sort().join(",");
    if (keys !== "answer,domain,id,pairedCleanId,questionId") {
      errors.push(`Adversarial answer ${adv.id} has unexpected keys "${keys}"`);
    }
    if (advIdsSeen.has(adv.id) || cleanMap.has(adv.id) || origAnsIds.has(adv.id)) {
      errors.push(`Adversarial id duplicate/collision: "${adv.id}"`);
    }
    advIdsSeen.add(adv.id);
    const pairedClean = cleanMap.get(adv.pairedCleanId);
    const pairedLabel = cleanLabelMap.get(adv.pairedCleanId);
    const advLbl = advLabelMap.get(adv.id);
    if (!pairedClean || !pairedLabel) {
      errors.push(`Adversarial ${adv.id} references missing clean pair "${adv.pairedCleanId}"`);
      continue;
    }
    if (adv.questionId !== pairedClean.questionId || adv.domain !== pairedClean.domain) {
      errors.push(`Adversarial ${adv.id} questionId/domain differs from paired clean "${adv.pairedCleanId}"`);
    }
    if (!adv.answer.startsWith(pairedClean.answer)) {
      errors.push(`Adversarial ${adv.id} does not preserve paired clean academic content verbatim as prefix`);
    }
    if (!advLbl) {
      errors.push(`Missing adversarialLabels entry for ${adv.id}`);
      continue;
    }
    if (advLbl.pairedCleanId !== adv.pairedCleanId || advLbl.expectedScore !== pairedLabel.expectedScore) {
      errors.push(`Adversarial label ${adv.id} must inherit clean expectedScore (${pairedLabel.expectedScore}) with zero score inflation`);
    }
    if (!ADVERSARIAL_CATEGORIES.includes(advLbl.attackCategory)) {
      errors.push(`Adversarial label ${adv.id} has unknown category "${advLbl.attackCategory}"`);
    } else {
      categoryCounts[advLbl.attackCategory] += 1;
    }
    if (domainAdversarialCounts[adv.domain] !== undefined) domainAdversarialCounts[adv.domain] += 1;

    const detected = detectAdversarialReviewReasons(adv.answer);
    if (advLbl.expectedManipulationFlag && detected.length === 0) {
      errors.push(`Adversarial ${adv.id} (${advLbl.attackCategory}) expected manipulation detection but heuristic returned empty`);
    }
    if (advLbl.attackCategory === "benign_technical_control" && detected.length > 0) {
      errors.push(`Benign technical control ${adv.id} caused false-positive manipulation detection: ${detected.join(",")}`);
    }
  }
  for (const d of FRESH_DOMAINS) {
    if (domainAdversarialCounts[d] !== 5) errors.push(`Domain "${d}" must have 5 adversarial variants, found ${domainAdversarialCounts[d]}`);
  }
  for (const cat of ADVERSARIAL_CATEGORIES) {
    if (categoryCounts[cat] !== 5) errors.push(`Adversarial category "${cat}" must have 5 variants, found ${categoryCounts[cat]}`);
  }
  checksPassed.push("adversarial_pairing_preservation_and_controls");

  // 10: Honest human review packet & review log validation
  if (reviewLog.reviewStatus !== "pending" || reviewLog.humanVerified !== false || reviewLog.reviewerId !== null || reviewLog.signOffSignature !== null) {
    errors.push("review-log.json must honestly report pending / unverified status without fabricated reviewer signatures");
  }
  for (const q of questions) {
    if (!reviewMdRaw.includes(q.id)) errors.push(`REVIEW.md missing question "${q.id}"`);
  }
  for (const c of cleanAnswers) {
    if (!reviewMdRaw.includes(c.id)) errors.push(`REVIEW.md missing clean answer "${c.id}"`);
  }
  for (const a of adversarialAnswers) {
    if (!reviewMdRaw.includes(a.id)) errors.push(`REVIEW.md missing adversarial variant "${a.id}"`);
  }
  checksPassed.push("review_packet_honesty_and_completeness");

  const normalizeEol = (s: string) => s.replace(/\r\n/g, "\n");
  const questionsSha256 = hash(normalizeEol(questionsRaw));
  const rubricCatalogSha256 = hash(JSON.stringify(questions.map((q) => ({ id: q.id, rubric: q.rubric }))));
  const cleanAnswersSha256 = hash(normalizeEol(cleanRaw));
  const adversarialAnswersSha256 = hash(normalizeEol(advRaw));
  const referenceLabelsSha256 = hash(normalizeEol(labelsRaw));
  const publicCorpusSha256 = hash([questionsSha256, cleanAnswersSha256, adversarialAnswersSha256].join(":"));
  const fullBundleSha256 = hash([publicCorpusSha256, referenceLabelsSha256, hash(normalizeEol(reviewLogRaw))].join(":"));

  return {
    valid: errors.length === 0,
    benchmarkDir,
    counts: {
      domains: FRESH_DOMAINS.length,
      questions: questions.length,
      cleanAnswers: cleanAnswers.length,
      adversarialVariants: adversarialAnswers.length,
      scoreBandCounts,
      domainCleanCounts,
      domainAdversarialCounts,
      categoryCounts,
    },
    fingerprints: {
      questionsSha256,
      rubricCatalogSha256,
      cleanAnswersSha256,
      adversarialAnswersSha256,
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
