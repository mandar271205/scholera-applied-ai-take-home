import { parseArgs } from "node:util";
import { validatePricing, type Pricing } from "./telemetry";
import type { Subset } from "./evaluation";
import { CANDIDATE_V1_SETTINGS } from "./candidate-policy";

export const BASELINE_MODEL = 'google:gemini-3.5-flash-lite';
export type Mode = 'baseline' | 'candidate';
export function evaluationGenerationSettings(mode: Mode) {
  return {
    execution: 'sequential',
    generation: mode === 'baseline' ? 'original options; SDK defaults unchanged' : 'Candidate V1 trusted policy, full applicable rubric and schema-constrained assessment',
    applicationRetries: 0,
    candidate: mode === 'candidate' ? CANDIDATE_V1_SETTINGS : null,
  };
}
export function parseEvaluationArgs(args: string[]) {
  const { values } = parseArgs({ args, allowPositionals: false, options: {
    mode: { type:'string', default:'baseline' }, subset: { type:'string', default:'development' },
    model: { type:'string' }, pricing: { type:'string' },
    'allow-holdout': { type:'boolean', default:false },
    'allow-model-comparison': { type:'boolean', default:false },
    'prepare-split': { type:'boolean', default:false },
  }});
  if (!['baseline','candidate'].includes(values.mode!)) throw new Error('Mode must be baseline or candidate');
  if (!['development','holdout','all'].includes(values.subset!)) throw new Error('Subset must be development, holdout or all');
  if (values.subset !== 'development' && !values['allow-holdout']) throw new Error('Holdout or all requires --allow-holdout');
  return { mode:values.mode as Mode, subset:values.subset as Subset, model:values.model, pricing:values.pricing,
    allowHoldout:values['allow-holdout']!, allowModelComparison:values['allow-model-comparison']!, prepareSplit:values['prepare-split']! };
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
