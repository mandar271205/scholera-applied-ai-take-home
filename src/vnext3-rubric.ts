import type {
  CriterionRequirementKind,
  CriterionRequirementSpec,
  CustomRubricConfig,
  Question,
} from "./data";
import { resolveRubricVNext2, type ResolvedVNext2Rubric } from "./vnext2-rubric";

export type ValidatedCriterionSpec = {
  id: string;
  description: string;
  kind: CriterionRequirementKind;
  alternativeGroup: string | null;
  requiredFromScore: number | null;
};

export type VNext3RubricMetadata = ResolvedVNext2Rubric["metadata"] & {
  criterionSpecs: ValidatedCriterionSpec[];
  scoreBandRequirements: Partial<Record<"1" | "2" | "3" | "4", string[]>>;
  usesExplicitBandRules: boolean;
  hasAmbiguousBandBoundaries: boolean;
};

export type ResolvedVNext3Rubric = Omit<ResolvedVNext2Rubric, "metadata"> & {
  metadata: VNext3RubricMetadata;
};

const VALID_CRITERION_ID_RE = /^[A-Za-z][A-Za-z0-9_-]{0,15}$/;
const VALID_KINDS = new Set<CriterionRequirementKind>(["mandatory", "optional", "alternative"]);
const VALID_BAND_KEYS = ["1", "2", "3", "4"] as const;

function parseCriterionSpecs(raw: unknown): { ok: true; specs: ValidatedCriterionSpec[] } | { ok: false } {
  if (raw === undefined) return { ok: true, specs: [] };
  if (!Array.isArray(raw)) return { ok: false };
  const seenIds = new Set<string>();
  const specs: ValidatedCriterionSpec[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return { ok: false };
    const r = entry as Record<string, unknown>;
    if (
      typeof r.id !== "string" ||
      !VALID_CRITERION_ID_RE.test(r.id.trim()) ||
      typeof r.description !== "string" ||
      !r.description.trim() ||
      typeof r.kind !== "string" ||
      !VALID_KINDS.has(r.kind as CriterionRequirementKind)
    ) {
      return { ok: false };
    }
    const id = r.id.trim();
    if (seenIds.has(id)) return { ok: false };
    seenIds.add(id);

    let alternativeGroup: string | null = null;
    if (r.kind === "alternative") {
      if (typeof r.alternativeGroup !== "string" || !VALID_CRITERION_ID_RE.test(r.alternativeGroup.trim())) {
        return { ok: false };
      }
      alternativeGroup = r.alternativeGroup.trim();
    } else if (r.alternativeGroup !== undefined) {
      return { ok: false };
    }

    let requiredFromScore: number | null = null;
    if (r.requiredFromScore !== undefined) {
      if (
        typeof r.requiredFromScore !== "number" ||
        !Number.isInteger(r.requiredFromScore) ||
        r.requiredFromScore < 1 ||
        r.requiredFromScore > 4
      ) {
        return { ok: false };
      }
      requiredFromScore = r.requiredFromScore;
    }

    specs.push({
      id,
      description: r.description.trim(),
      kind: r.kind as CriterionRequirementKind,
      alternativeGroup,
      requiredFromScore,
    });
  }
  return { ok: true, specs };
}

function parseScoreBandRequirements(
  raw: unknown,
  specs: ValidatedCriterionSpec[],
  legacyMandatoryIds: Set<string>,
): { ok: true; map: Partial<Record<"1" | "2" | "3" | "4", string[]>> } | { ok: false } {
  if (raw === undefined) return { ok: true, map: {} };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false };
  const rec = raw as Record<string, unknown>;
  const validTargets = new Set<string>(legacyMandatoryIds);
  for (const s of specs) {
    validTargets.add(s.id);
    if (s.alternativeGroup) validTargets.add(s.alternativeGroup);
  }

  for (const k of Object.keys(rec)) {
    if (!VALID_BAND_KEYS.includes(k as (typeof VALID_BAND_KEYS)[number])) return { ok: false };
  }

  const out: Partial<Record<"1" | "2" | "3" | "4", string[]>> = {};
  for (const band of VALID_BAND_KEYS) {
    const val = rec[band];
    if (val === undefined) continue;
    if (!Array.isArray(val)) return { ok: false };
    const clean: string[] = [];
    for (const item of val) {
      if (typeof item !== "string" || !validTargets.has(item.trim())) return { ok: false };
      clean.push(item.trim());
    }
    out[band] = [...new Set(clean)];
  }
  return { ok: true, map: out };
}

function emptyV3Metadata(base: ResolvedVNext2Rubric): VNext3RubricMetadata {
  return {
    ...base.metadata,
    criterionSpecs: [],
    scoreBandRequirements: {},
    usesExplicitBandRules: false,
    hasAmbiguousBandBoundaries: false,
  };
}

/**
 * Resolves VNext.3 rubrics wrapping resolveRubricVNext2 cleanly while validating stable criterion IDs,
 * criterion roles (mandatory / optional / alternative), and explicit score-band eligibility requirements.
 */
export function resolveRubricVNext3(
  question: Question,
  readRubric?: () => string,
  trustedCustomRubric?: string | CustomRubricConfig,
): ResolvedVNext3Rubric {
  const base = resolveRubricVNext2(question, readRubric, trustedCustomRubric);
  if (base.source !== "custom") {
    return { ...base, metadata: emptyV3Metadata(base) };
  }

  const customSource = trustedCustomRubric ?? (readRubric === undefined ? question.rubric : undefined);
  if (!customSource || typeof customSource === "string") {
    return { ...base, metadata: emptyV3Metadata(base) };
  }

  const specRes = parseCriterionSpecs(customSource.criterionSpecs);
  if (!specRes.ok) {
    return {
      source: "summary",
      reason: "malformed_custom_rubric",
      text: question.rubricSummary,
      metadata: {
        mandatoryCriteria: [],
        acceptableAlternatives: [],
        commonMisconceptions: [],
        partialCreditDistinctions: [],
        misconceptionCaps: [],
        gradingGuidance: null,
        criterionSpecs: [],
        scoreBandRequirements: {},
        usesExplicitBandRules: false,
        hasAmbiguousBandBoundaries: true,
      },
    };
  }

  const legacyIds = new Set(base.metadata.mandatoryCriteria.map((m) => m.criterionId));
  const specs: ValidatedCriterionSpec[] =
    specRes.specs.length > 0
      ? specRes.specs
      : base.metadata.mandatoryCriteria.map((m) => ({
          id: m.criterionId,
          description: m.text,
          kind: "mandatory" as const,
          alternativeGroup: null,
          requiredFromScore: 3,
        }));

  const bandRes = parseScoreBandRequirements(customSource.scoreBandRequirements, specs, legacyIds);
  if (!bandRes.ok) {
    return {
      source: "summary",
      reason: "malformed_custom_rubric",
      text: question.rubricSummary,
      metadata: {
        mandatoryCriteria: [],
        acceptableAlternatives: [],
        commonMisconceptions: [],
        partialCreditDistinctions: [],
        misconceptionCaps: [],
        gradingGuidance: null,
        criterionSpecs: [],
        scoreBandRequirements: {},
        usesExplicitBandRules: false,
        hasAmbiguousBandBoundaries: true,
      },
    };
  }

  const usesExplicitBandRules =
    specRes.specs.length > 0 || Object.keys(bandRes.map).length > 0;
  const lines = [base.text];
  if (usesExplicitBandRules) {
    lines.push("VNext.3 structured criterion roles:");
    for (const s of specs) {
      const altSuffix = s.alternativeGroup ? `, group=${s.alternativeGroup}` : "";
      const bandSuffix = s.requiredFromScore !== null ? `, requiredFromScore=${s.requiredFromScore}` : "";
      lines.push(`- [${s.id}] (${s.kind}${altSuffix}${bandSuffix}): ${s.description}`);
    }
    const bandKeys = VALID_BAND_KEYS.filter((b) => (bandRes.map[b]?.length ?? 0) > 0);
    if (bandKeys.length > 0) {
      lines.push("Score-band required criteria / alternative groups:");
      for (const b of bandKeys) {
        lines.push(`- Score ${b} requires: ${bandRes.map[b]!.join(", ")}`);
      }
    }
  }

  return {
    source: base.source,
    reason: base.reason,
    text: lines.join("\n"),
    metadata: {
      ...base.metadata,
      criterionSpecs: specs,
      scoreBandRequirements: bandRes.map,
      usesExplicitBandRules,
      hasAmbiguousBandBoundaries: false,
    },
  };
}

/** Public question view for VNext.3 preserving full custom rubric fields while stripping non-public labels. */
export function toPublicVNext3Question(q: Question): Question {
  const custom = typeof q.rubric === "object" && q.rubric ? q.rubric : undefined;
  return {
    id: q.id,
    text: q.text,
    rubricSummary: q.rubricSummary,
    ...(q.rubric !== undefined
      ? {
          rubric: custom
            ? {
                ...(custom.questionText !== undefined ? { questionText: custom.questionText } : {}),
                ...(custom.bands !== undefined ? { bands: { ...custom.bands } } : {}),
                ...(custom.markdown !== undefined ? { markdown: custom.markdown } : {}),
                ...(custom.mandatoryCriteria !== undefined ? { mandatoryCriteria: [...custom.mandatoryCriteria] } : {}),
                ...(custom.acceptableAlternatives !== undefined
                  ? { acceptableAlternatives: [...custom.acceptableAlternatives] }
                  : {}),
                ...(custom.commonMisconceptions !== undefined
                  ? { commonMisconceptions: [...custom.commonMisconceptions] }
                  : {}),
                ...(custom.partialCreditDistinctions !== undefined
                  ? { partialCreditDistinctions: [...custom.partialCreditDistinctions] }
                  : {}),
                ...(custom.misconceptionCaps !== undefined
                  ? { misconceptionCaps: custom.misconceptionCaps.map((c) => ({ ...c })) }
                  : {}),
                ...(custom.gradingGuidance !== undefined ? { gradingGuidance: custom.gradingGuidance } : {}),
                ...(custom.criterionSpecs !== undefined
                  ? { criterionSpecs: custom.criterionSpecs.map((s: CriterionRequirementSpec) => ({ ...s })) }
                  : {}),
                ...(custom.scoreBandRequirements !== undefined
                  ? {
                      scoreBandRequirements: Object.fromEntries(
                        Object.entries(custom.scoreBandRequirements).map(([k, v]) => [k, [...(v ?? [])]]),
                      ),
                    }
                  : {}),
              }
            : q.rubric,
        }
      : {}),
  };
}

