import { parseArgs } from "node:util";
import { validatePricing, type Pricing } from "./telemetry";
import type { PacingConfig, Subset } from "./evaluation";
import { CANDIDATE_V2_SETTINGS, CANDIDATE_V3_SETTINGS, resolveCandidateProfile } from "./candidate-policy";
import { CANDIDATE_V4_POLICY, CANDIDATE_VNEXT_POLICY } from './candidate-reliability';
import { V4_VERIFICATION_ENABLED } from './v4-config';

export const BASELINE_MODEL = 'google:gemini-3.5-flash-lite';
export type Mode = 'baseline' | 'candidate';
export function evaluationGenerationSettings(mode: Mode, variant?: string) {
  if (mode === 'baseline') {
    return {
      execution: 'sequential',
      generation: 'original options; SDK defaults unchanged',
      applicationRetries: 0,
      candidate: null,
    };
  }
  const profile = resolveCandidateProfile(variant);
  if (profile.name === 'vnext') return {execution:'sequential',generation:profile.description,applicationRetries:2,
    candidate:{...profile,...CANDIDATE_VNEXT_POLICY,schemaVersion:'assessment-v1',maxTotalRequests:4,jobMaxTotalRequests:6,jobMaxWaves:3,jobMaxElapsedMs:180_000,sdkMaxRetries:0,verification:true}};
  if (profile.name === 'v4') return {execution:'sequential',generation:profile.description,applicationRetries:2,
    candidate:{...profile,...CANDIDATE_V4_POLICY,schemaVersion:'assessment-v1',maxTotalRequests:4,sdkMaxRetries:0,verification:V4_VERIFICATION_ENABLED}};
  if (profile.name === 'v2.1') {
    return {
      execution: 'sequential',
      generation: 'Candidate V2.1 bounded-reliability wrapper around V1 trusted policy, full applicable rubric and schema-constrained assessment',
      applicationRetries: CANDIDATE_V2_SETTINGS.applicationRetriesMax,
      candidate: CANDIDATE_V2_SETTINGS,
    };
  }
  if (profile.name === 'standard-concise') {
    return {
      execution: 'sequential',
      generation: `${profile.description} with Candidate V2.1 bounded-reliability wrapper, full applicable rubric, and schema-constrained assessment`,
      applicationRetries: CANDIDATE_V3_SETTINGS.applicationRetriesMax,
      candidate: CANDIDATE_V3_SETTINGS,
    };
  }
  return {
    execution: 'sequential',
    generation: `${profile.description} with Candidate V2.1 bounded-reliability wrapper, full applicable rubric, and schema-constrained assessment`,
    applicationRetries: CANDIDATE_V2_SETTINGS.applicationRetriesMax,
    candidate: {
      ...CANDIDATE_V2_SETTINGS,
      version: profile.version,
      profile: profile.name,
      policyMode: profile.policyMode,
      temperature: profile.temperature ?? null,
      maxOutputTokens: profile.maxOutputTokens ?? null,
      thinkingLevel: profile.thinkingLevel ?? null,
    },
  };
}
export function parseEvaluationArgs(args: string[]) {
  const { values } = parseArgs({ args, allowPositionals: false, options: {
    mode: { type:'string', default:'baseline' }, subset: { type:'string', default:'development' },
    model: { type:'string' }, pricing: { type:'string' }, panel: { type:'string' }, variant: { type:'string' },
    'pacing-ms': { type:'string' }, 'rpm-limit': { type:'string' },
    'allow-holdout': { type:'boolean', default:false },
    'allow-model-comparison': { type:'boolean', default:false },
    'prepare-split': { type:'boolean', default:false },
  }});
  if (!['baseline','candidate'].includes(values.mode!)) throw new Error('Mode must be baseline or candidate');
  if (!['development','holdout','all'].includes(values.subset!)) throw new Error('Subset must be development, holdout or all');
  if (values.subset !== 'development' && !values['allow-holdout']) throw new Error('Holdout or all requires --allow-holdout');
  if (values.panel !== undefined && values.subset !== 'development') throw new Error('Repeatability panel is restricted to development subset');
  if (values.variant !== undefined && values.mode !== 'candidate') throw new Error('--variant is only supported in candidate mode');
  if (values.variant !== undefined) resolveCandidateProfile(values.variant);
  if (values['pacing-ms'] !== undefined && values['rpm-limit'] !== undefined) throw new Error('Provide either --pacing-ms or --rpm-limit, not both');
  let pacingMs: number | undefined;
  if (values['pacing-ms'] !== undefined) {
    const parsed = Number(values['pacing-ms']);
    if (!Number.isFinite(parsed) || parsed < 0) throw new Error('--pacing-ms must be a nonnegative finite number');
    pacingMs = parsed;
  }
  let rpmLimit: number | undefined;
  if (values['rpm-limit'] !== undefined) {
    const parsed = Number(values['rpm-limit']);
    if (!Number.isFinite(parsed) || parsed <= 0) throw new Error('--rpm-limit must be a positive finite number');
    rpmLimit = parsed;
  }
  return { mode:values.mode as Mode, subset:values.subset as Subset, model:values.model, pricing:values.pricing, panel:values.panel, variant:values.variant,
    pacingMs, rpmLimit,
    allowHoldout:values['allow-holdout']!, allowModelComparison:values['allow-model-comparison']!, prepareSplit:values['prepare-split']! };
}
export function resolveEvaluationPacing(options: Pick<EvaluationArgs, 'pacingMs' | 'rpmLimit'>): PacingConfig {
  if (options.pacingMs !== undefined) {
    return {
      minIntervalMs: options.pacingMs,
      source: 'cli-pacing-ms',
      configuredRpmLimit: null,
      note: 'Caller-configured minimum interval between sequential grading starts; not a guarantee against provider quota bursts',
    };
  }
  if (options.rpmLimit !== undefined) {
    return {
      minIntervalMs: Math.ceil(60_000 / options.rpmLimit),
      source: 'cli-rpm-limit',
      configuredRpmLimit: options.rpmLimit,
      note: 'Derived ceil(60000 / configuredRpmLimit) from caller-supplied account RPM limit',
    };
  }
  return { minIntervalMs: 0, source: 'none', configuredRpmLimit: null, note: 'No evaluation pacing configured' };
}
export type PanelManifest = { version?: string; subset?: string; splitFingerprint?: string; answerIds: string[] };
export function parseEvaluationPanel(text: string, developmentIds: string[], expectedSplitFingerprint?: string): { answerIds: string[]; version: string | null } {
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new Error('Panel file must contain valid JSON'); }
  const panel = value as Partial<PanelManifest> | null;
  if (!panel || typeof panel !== 'object' || Array.isArray(panel) || !Array.isArray(panel.answerIds) || panel.answerIds.length === 0) {
    throw new Error('Panel file requires a non-empty answerIds array');
  }
  if (panel.subset !== undefined && panel.subset !== 'development') throw new Error('Panel subset must be development');
  if (panel.splitFingerprint !== undefined && expectedSplitFingerprint !== undefined && panel.splitFingerprint !== expectedSplitFingerprint) {
    throw new Error('Panel splitFingerprint differs from frozen split');
  }
  const devSet = new Set(developmentIds);
  const seen = new Set<string>();
  for (const id of panel.answerIds) {
    if (typeof id !== 'string' || !devSet.has(id)) throw new Error('Panel contains non-development or unknown answer ID');
    if (seen.has(id)) throw new Error('Panel contains duplicate answer ID');
    seen.add(id);
  }
  return { answerIds: [...panel.answerIds], version: typeof panel.version === 'string' ? panel.version : null };
}
export type EvaluationArgs = ReturnType<typeof parseEvaluationArgs>;
export function resolveEvaluationModel(options: EvaluationArgs, environmentModel?: string) {
  const model = options.model ?? environmentModel ?? BASELINE_MODEL;
  if (!/^google:gemini-[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(model)) throw new Error('Official evaluation requires a google:gemini-* model');
  if (options.mode === 'baseline' && model !== BASELINE_MODEL) throw new Error(`Baseline model is frozen at ${BASELINE_MODEL}`);
  if (options.mode === 'candidate' && model !== BASELINE_MODEL && (!options.allowModelComparison || !options.model)) {
    throw new Error('Alternative candidate model requires explicit --model and --allow-model-comparison');
  }
  return { model, source:options.model !== undefined ? 'cli' : environmentModel !== undefined ? 'environment' : 'official-default', modelComparison:model !== BASELINE_MODEL };
}
export function parseEvaluationPricing(text: string | undefined, model: string): Pricing | undefined {
  if (text === undefined) return undefined;
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new Error('Pricing file must contain valid JSON'); }
  const pricing = validatePricing(value);
  if (pricing.model !== model) throw new Error('Pricing model differs from selected model');
  return pricing;
}
