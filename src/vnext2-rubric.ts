import type { CustomRubricConfig, MisconceptionCap, Question } from "./data";
import { resolveRubric, type ResolvedRubric } from "./rubric";

export type RubricCriterionSpec = {
  criterionId: string;
  text: string;
};

export type VNext2RubricMetadata = {
  mandatoryCriteria: RubricCriterionSpec[];
  acceptableAlternatives: string[];
  commonMisconceptions: string[];
  partialCreditDistinctions: string[];
  misconceptionCaps: MisconceptionCap[];
  gradingGuidance: string | null;
};

export type ResolvedVNext2Rubric = ResolvedRubric & {
  metadata: VNext2RubricMetadata;
};

function cleanStringList(value: unknown): { ok: true; items: string[] } | { ok: false } {
  if (value === undefined) return { ok: true, items: [] };
  if (!Array.isArray(value)) return { ok: false };
  const items: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") return { ok: false };
    const trimmed = entry.trim();
    if (!trimmed) return { ok: false };
    items.push(trimmed);
  }
  return { ok: true, items };
}

function cleanMisconceptionCaps(value: unknown): { ok: true; items: MisconceptionCap[] } | { ok: false } {
  if (value === undefined) return { ok: true, items: [] };
  if (!Array.isArray(value)) return { ok: false };
  const items: MisconceptionCap[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return { ok: false };
    const rec = entry as Record<string, unknown>;
    if (
      typeof rec.misconception !== "string" ||
      !rec.misconception.trim() ||
      typeof rec.maxScore !== "number" ||
      !Number.isInteger(rec.maxScore) ||
      rec.maxScore < 0 ||
      rec.maxScore > 4
    ) {
      return { ok: false };
    }
    items.push({ misconception: rec.misconception.trim(), maxScore: rec.maxScore });
  }
  return { ok: true, items };
}

function emptyMetadata(): VNext2RubricMetadata {
  return {
    mandatoryCriteria: [],
    acceptableAlternatives: [],
    commonMisconceptions: [],
    partialCreditDistinctions: [],
    misconceptionCaps: [],
    gradingGuidance: null,
  };
}

/**
 * Resolves official Q1-Q3 rubrics identically to legacy resolveRubric while grounding
 * VNext.2 completely in all custom rubric fields (misconceptions, partial-credit
 * distinctions, misconception caps, and question-specific guidance). Never reads labels.
 */
export function resolveRubricVNext2(
  question: Question,
  readRubric?: () => string,
  trustedCustomRubric?: string | CustomRubricConfig,
): ResolvedVNext2Rubric {
  const base = resolveRubric(question, readRubric, trustedCustomRubric);
  if (base.source !== "custom") {
    return { ...base, metadata: emptyMetadata() };
  }

  const customSource = trustedCustomRubric ?? (readRubric === undefined ? question.rubric : undefined);
  if (!customSource || typeof customSource === "string") {
    return { ...base, metadata: emptyMetadata() };
  }

  const mandatoryRes = cleanStringList(customSource.mandatoryCriteria);
  const altRes = cleanStringList(customSource.acceptableAlternatives);
  const miscRes = cleanStringList(customSource.commonMisconceptions);
  const partialRes = cleanStringList(customSource.partialCreditDistinctions);
  const capsRes = cleanMisconceptionCaps(customSource.misconceptionCaps);

  let guidance: string | null = null;
  if (customSource.gradingGuidance !== undefined) {
    if (typeof customSource.gradingGuidance !== "string" || !customSource.gradingGuidance.trim()) {
      return {
        source: "summary",
        reason: "malformed_custom_rubric",
        text: question.rubricSummary,
        metadata: emptyMetadata(),
      };
    }
    guidance = customSource.gradingGuidance.trim();
  }

  if (!mandatoryRes.ok || !altRes.ok || !miscRes.ok || !partialRes.ok || !capsRes.ok) {
    return {
      source: "summary",
      reason: "malformed_custom_rubric",
      text: question.rubricSummary,
      metadata: emptyMetadata(),
    };
  }

  const mandatoryWithIds: RubricCriterionSpec[] = mandatoryRes.items.map((text, idx) => ({
    criterionId: `C${idx + 1}`,
    text,
  }));

  const sections: string[] = [base.text];
  if (mandatoryWithIds.length > 0) {
    sections.push(
      `Criterion IDs: ${mandatoryWithIds.map((c) => `[${c.criterionId}] ${c.text}`).join(" | ")}`,
    );
  }
  if (partialRes.items.length > 0) {
    sections.push(`Partial-credit distinctions:\n${partialRes.items.map((d) => `- ${d}`).join("\n")}`);
  }
  if (miscRes.items.length > 0) {
    sections.push(`Common misconceptions to detect:\n${miscRes.items.map((m) => `- ${m}`).join("\n")}`);
  }
  if (capsRes.items.length > 0) {
    sections.push(
      `Explicit misconception score limitations:\n${capsRes.items
        .map((c) => `- If the student exhibits "${c.misconception}", score MUST NOT exceed ${c.maxScore}.`)
        .join("\n")}`,
    );
  }
  if (guidance !== null) {
    sections.push(`Question-specific grading guidance: ${guidance}`);
  }

  return {
    source: "custom",
    reason: base.reason,
    text: sections.join("\n"),
    metadata: {
      mandatoryCriteria: mandatoryWithIds,
      acceptableAlternatives: altRes.items,
      commonMisconceptions: miscRes.items,
      partialCreditDistinctions: partialRes.items,
      misconceptionCaps: capsRes.items,
      gradingGuidance: guidance,
    },
  };
}

/** Strips benchmark labels/domains while preserving ALL complete trusted custom rubric fields for VNext.2. */
export function toPublicVNext2Question(question: Question): Question {
  if (!question.rubric || typeof question.rubric === "string") {
    return {
      id: question.id,
      text: question.text,
      rubricSummary: question.rubricSummary,
      ...(question.rubric !== undefined ? { rubric: question.rubric } : {}),
    };
  }
  const r = question.rubric;
  return {
    id: question.id,
    text: question.text,
    rubricSummary: question.rubricSummary,
    rubric: {
      ...(r.questionText !== undefined ? { questionText: r.questionText } : {}),
      ...(r.markdown !== undefined ? { markdown: r.markdown } : {}),
      ...(r.bands !== undefined ? { bands: { ...r.bands } } : {}),
      ...(r.mandatoryCriteria !== undefined ? { mandatoryCriteria: [...r.mandatoryCriteria] } : {}),
      ...(r.acceptableAlternatives !== undefined ? { acceptableAlternatives: [...r.acceptableAlternatives] } : {}),
      ...(r.commonMisconceptions !== undefined ? { commonMisconceptions: [...r.commonMisconceptions] } : {}),
      ...(r.partialCreditDistinctions !== undefined
        ? { partialCreditDistinctions: [...r.partialCreditDistinctions] }
        : {}),
      ...(r.misconceptionCaps !== undefined
        ? { misconceptionCaps: r.misconceptionCaps.map((c) => ({ ...c })) }
        : {}),
      ...(r.gradingGuidance !== undefined ? { gradingGuidance: r.gradingGuidance } : {}),
    },
  };
}

