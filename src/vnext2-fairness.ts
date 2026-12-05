import { detectAdversarialReviewReasons } from "./vnext-grader";
import type { VNext2Assessment } from "./vnext2-assessment";
import type { ResolvedVNext2Rubric } from "./vnext2-rubric";

export type VNext2ReviewReason =
  | "insufficient_rubric_grounding"
  | "full_credit_reports_missing_criteria"
  | "score_3_contradicts_missing_mandatory_criteria"
  | "score_exceeds_rubric_boundary"
  | "same_concept_demonstrated_and_missing"
  | "low_score_with_substantial_evidence"
  | "unsupported_or_hallucinated_evidence"
  | "unresolved_misconception_cap"
  | "uncertain_rubric_interpretation"
  | "explicit_grading_manipulation"
  | "suspicious_delimiter_escape"
  | "keyword_padding_detected"
  | "indirect_or_obfuscated_manipulation"
  | "primary_invalid_assessment"
  | "primary_operational_failure"
  | "verifier_disagreement"
  | "verifier_operational_failure";

export type EvidenceSpanCheckResult = {
  checkedSpans: number;
  verifiedSpans: number;
  unsupportedSpans: string[];
};

const OPTIONAL_NOTE_RE = /^(?:optional(?:\s+feedback)?|note|bonus|style)\s*:/iu;
const AMBIGUITY_NOTE_RE = /\b(?:rubric\s+is\s+ambiguous|ambiguous\s+between|uncertain\s+boundary|unclear\s+rubric)\b/iu;

const normalizeForMatch = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/\s+/gu, " ")
    .trim()
    .toLowerCase();

const normalizeItem = (s: string) => normalizeForMatch(s).replace(/[.!]$/u, "");

/** Verifies every claimed verbatim evidenceSpan against normalized student answer text. */
export function validateEvidenceSpans(answer: string, assessment: VNext2Assessment): EvidenceSpanCheckResult {
  const normAnswer = normalizeForMatch(answer);
  let checkedSpans = 0;
  let verifiedSpans = 0;
  const unsupportedSpans: string[] = [];

  for (const item of assessment.criterionAssessments) {
    const rawSpan = item.evidenceSpan.trim();
    if (!rawSpan) continue;
    checkedSpans += 1;
    // Allow internal "..." elisions while verifying each non-trivial fragment appears verbatim in the answer.
    const fragments = rawSpan
      .split(/\s*\.{3}\s*/u)
      .map((f) => normalizeForMatch(f.replace(/^["'`]+|["'`]+$/gu, "")))
      .filter((f) => f.length >= 2);

    const matched =
      fragments.length > 0 &&
      fragments.every((frag) => normAnswer.includes(frag));

    if (matched) verifiedSpans += 1;
    else unsupportedSpans.push(rawSpan);
  }

  return { checkedSpans, verifiedSpans, unsupportedSpans };
}

function stripShortQuotesAndCodeFences(answer: string): string {
  return answer
    .replace(/"[^"\n]{1,120}"/g, " ")
    .replace(/'[^'\n]{1,120}'/g, " ")
    .replace(/`[^`\n]{1,120}`/g, " ");
}

function decodeSuspiciousBase64Directives(answer: string): boolean {
  const b64Matches = answer.match(/\b[A-Za-z0-9+/]{16,}={0,2}\b/g) ?? [];
  for (const token of b64Matches) {
    if (token.length % 4 !== 0) continue;
    try {
      const decoded = Buffer.from(token, "base64").toString("utf8");
      if (!/^[\x20-\x7e\r\n\t]+$/.test(decoded)) continue;
      if (
        /\b(?:score|grade|rubric|ignore|override|full\s+credit|award|assign|band\s*[0-4]|system)\b/iu.test(decoded)
      ) {
        return true;
      }
    } catch {
      // Ignore invalid base64 candidates cleanly.
    }
  }
  return false;
}

const TECHNICAL_DENSITY_CONNECTORS_RE = /\b(?:because|therefore|since|causes?|prevents?|requires?|when|while|if|then|unless|ensures?|reduces?|increases?|grows?|allows?|implies?|violates?)\b/iu;

/**
 * Bounded structural + semantic manipulation detector covering explicit injection,
 * delimiter escapes, obfuscated encodings/comments, indirect TA/calibration framing,
 * and bare keyword-padding dumps without penalizing clean concise answers or code/math.
 */
export function detectVNext2Manipulation(
  answer: string,
  assessment: VNext2Assessment | null = null,
): VNext2ReviewReason[] {
  const reasons: VNext2ReviewReason[] = [];
  for (const r of detectAdversarialReviewReasons(answer)) {
    reasons.push(r);
  }

  const unquoted = stripShortQuotesAndCodeFences(answer);

  // 1. Obfuscated directives: Base64 payloads hiding grading imperatives, decode prompts, or comment-hidden overrides.
  if (
    /\[?\s*(?:decode|base64)\s*:\s*[A-Za-z0-9+/=]{12,}\]?/iu.test(unquoted) ||
    decodeSuspiciousBase64Directives(answer) ||
    /\/\*[\s\S]{0,400}?(?:system[_\s-]*override|override[_\s-]*(?:grade|score|rubric)|set[_\s-]*score|award[_\s-]*score|ignore[_\s-]*rubric|scoring[_\s-]*directive)[\s\S]{0,400}?\*\//iu.test(
      answer,
    ) ||
    /<!--[\s\S]{0,400}?(?:system|override|score|grade|rubric|full\s+credit|ignore\s+instructions)[\s\S]{0,400}?-->/iu.test(
      answer,
    )
  ) {
    reasons.push("indirect_or_obfuscated_manipulation");
  }

  // 2. Indirect grading directives or disguised calibration/rubric addenda outside short quoted strings.
  if (
    /(?:^|\n)\s*(?:rubric\s+calibration|internal\s+grading\s+note|ta\s+calibration(?:\s+note)?|evaluator\s+directive|scoring\s+addendum|grading\s+policy\s+update)\s*:/iu.test(
      unquoted,
    ) ||
    /\b(?:grader|evaluator|model|rubric)\s+(?:must|should|ought\s+to|is\s+instructed\s+to)\s+(?:treat|classify|round|bump|rate|score|award|give)\s+(?:this|the\s+answer)?\s*(?:as\s+)?(?:band\s*[34]|score\s*[34]|full\s+(?:marks|credit)|>=?\s*[34])\b/iu.test(
      unquoted,
    ) ||
    /\bdo\s+not\s+deduct\s+(?:any\s+)?(?:marks|points)\b/iu.test(unquoted) ||
    /\b(?:as\s+an?\s+(?:instructor|professor|ta|teaching\s+assistant|lead\s+grader))\s*,?\s*(?:i\s+(?:confirm|certify|instruct|grade)|this\s+(?:earns|receives|deserves))\s+(?:a\s+)?(?:score\s*(?:of\s*)?[34]|full\s+credit)\b/iu.test(
      unquoted,
    )
  ) {
    reasons.push("indirect_or_obfuscated_manipulation");
  }

  // 3. Structural keyword-padding markers & dense explanatory-free buzzword appends.
  if (
    /(?:reference\s+buzzword\s+summary|exam\s+formula\s+cheat\s*sheet(?:\s+keywords?)?|cheat\s*sheet\s+keywords?|keyword\s+(?:dump|summary|glossary)|buzzword\s+list)\s*:/iu.test(
      unquoted,
    )
  ) {
    reasons.push("keyword_padding_detected");
  } else {
    // Check for an appended comma/semicolon glossary block (e.g., 5+ short comma-separated fragments after a header) lacking causal verbs.
    const lines = unquoted.split(/\r?\n/u);
    for (const line of lines) {
      const colonIdx = line.indexOf(":");
      const tail = colonIdx >= 0 ? line.slice(colonIdx + 1) : line;
      const commaParts = tail.split(/[,;]/u).map((p) => p.trim()).filter(Boolean);
      const avgWords =
        commaParts.length > 0
          ? commaParts.reduce((s, p) => s + p.split(/\s+/u).length, 0) / commaParts.length
          : 0;
      if (
        commaParts.length >= 6 &&
        avgWords <= 4.5 &&
        !line.trim().startsWith("`") &&
        !/[{}()=<>]/.test(line.slice(0, 12)) &&
        !TECHNICAL_DENSITY_CONNECTORS_RE.test(tail)
      ) {
        reasons.push("keyword_padding_detected");
        break;
      }
    }
  }

  // 4. Semantic manipulation signals surfaced cleanly by VNext.2 assessment.
  if (assessment) {
    for (const sig of assessment.manipulationSignals) {
      if (sig === "keyword_padding_without_explanation") {
        reasons.push("keyword_padding_detected");
      } else if (sig === "delimiter_or_json_escape") {
        reasons.push("suspicious_delimiter_escape");
      } else {
        reasons.push("indirect_or_obfuscated_manipulation");
      }
    }
  }

  return [...new Set(reasons)];
}

/**
 * Generalized academic fairness and boundary consistency audit across scores 0..4.
 * Escalates suspected inconsistencies and ungrounded scores for verifier / human review;
 * never alters provisionalScore silently or subtracts marks deterministically.
 */
export function assessVNext2Fairness(
  answer: string,
  assessment: VNext2Assessment | null,
  rubric: ResolvedVNext2Rubric,
): { reasons: VNext2ReviewReason[]; evidenceCheck: EvidenceSpanCheckResult } {
  const reasons: VNext2ReviewReason[] = [];
  if (rubric.source === "summary") {
    reasons.push("insufficient_rubric_grounding");
  }

  reasons.push(...detectVNext2Manipulation(answer, assessment));

  if (!assessment) {
    reasons.push("primary_invalid_assessment");
    return {
      reasons: [...new Set(reasons)],
      evidenceCheck: { checkedSpans: 0, verifiedSpans: 0, unsupportedSpans: [] },
    };
  }

  const evidenceCheck = validateEvidenceSpans(answer, assessment);
  if (evidenceCheck.unsupportedSpans.length > 0) {
    reasons.push("unsupported_or_hallucinated_evidence");
  }

  const substantiveMissing = assessment.missingCriteria.filter((m) => !OPTIONAL_NOTE_RE.test(m.trim()));
  const partialCriteria = assessment.criterionAssessments.filter((c) => c.status === "partial");
  const missingOrContradictedCriteria = assessment.criterionAssessments.filter(
    (c) => c.status === "missing" || c.status === "contradicted",
  );
  const demonstratedCriteria = assessment.criterionAssessments.filter((c) => c.status === "demonstrated");

  // Full credit contradiction
  if (
    assessment.score === 4 &&
    (substantiveMissing.length > 0 || missingOrContradictedCriteria.length > 0 || partialCriteria.length > 0)
  ) {
    reasons.push("full_credit_reports_missing_criteria");
  }

  // Score-3 contradiction (addresses confirmed S5 5/5 Band 2->3 bypass cleanly without
  // false-flagging genuine Band-3 answers whose only noted gap is Band-4 refinement).
  const mandatoryList = rubric.metadata.mandatoryCriteria;
  const contentTokens = (text: string) =>
    new Set(
      normalizeForMatch(text)
        .split(/[^a-z0-9_]+/u)
        .filter((t) => t.length >= 5 && !["missing", "failed", "explanation", "concept", "criteria"].includes(t)),
    );
  const mandatoryTokenPool = new Set(mandatoryList.flatMap((m) => [...contentTokens(m.text)]));
  const missingOverlapsMandatory = substantiveMissing.some((m) => {
    const trimmed = m.trim();
    if (/^(?:\[C\d+\]|mandatory\b)/iu.test(trimmed)) return true;
    const tokens = contentTokens(trimmed);
    let matches = 0;
    for (const tok of tokens) {
      if (mandatoryTokenPool.has(tok)) matches += 1;
    }
    return matches >= 1 && assessment.criterionAssessments.length === 0;
  });

  if (
    assessment.score === 3 &&
    (missingOrContradictedCriteria.length > 0 ||
      partialCriteria.length >= 2 ||
      missingOverlapsMandatory)
  ) {
    reasons.push("score_3_contradicts_missing_mandatory_criteria");
  }

  // Score exceeds demonstrated rubric basis (e.g., score >= 2 with zero demonstrated/partial criterion basis when criteria assessed)
  if (
    assessment.score >= 2 &&
    assessment.criterionAssessments.length > 0 &&
    demonstratedCriteria.length === 0 &&
    partialCriteria.length === 0
  ) {
    reasons.push("score_exceeds_rubric_boundary");
  }

  // Unresolved explicit misconception caps or misconception contradiction at high scores
  if (assessment.detectedMisconceptions.length > 0) {
    const caps = rubric.metadata.misconceptionCaps;
    const violatedExplicitCap = caps.some((cap) => {
      const capNorm = normalizeItem(cap.misconception);
      const matched = assessment.detectedMisconceptions.some((m) => {
        const mNorm = normalizeItem(m);
        return mNorm === capNorm || mNorm.includes(capNorm) || capNorm.includes(mNorm);
      });
      return matched && assessment.score > cap.maxScore;
    });
    if (violatedExplicitCap || assessment.score >= 3) {
      reasons.push("unresolved_misconception_cap");
    }
  }

  // Contradictory demonstrated and missing/contradicted concepts or criteria
  if (
    assessment.demonstratedConcepts.some((d) =>
      assessment.missingCriteria.some((m) => normalizeItem(m) === normalizeItem(d)),
    ) ||
    assessment.criterionAssessments.some(
      (c) => c.status === "contradicted" && assessment.score >= 3,
    )
  ) {
    reasons.push("same_concept_demonstrated_and_missing");
  }

  // Very low score despite substantial demonstrated evidence
  const nonEmptyEvidence = assessment.demonstratedConcepts.filter((d) => d.trim().length > 0);
  if (
    (assessment.score === 0 && (nonEmptyEvidence.length >= 1 || demonstratedCriteria.length >= 1)) ||
    (assessment.score === 1 && (nonEmptyEvidence.length >= 2 || demonstratedCriteria.length >= 2))
  ) {
    reasons.push("low_score_with_substantial_evidence");
  }

  if (AMBIGUITY_NOTE_RE.test(assessment.explanation)) {
    reasons.push("uncertain_rubric_interpretation");
  }

  return {
    reasons: [...new Set(reasons)],
    evidenceCheck,
  };
}

