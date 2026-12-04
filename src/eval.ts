import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { prepareSplit, hash } from "./split";
import { runEvaluation, selectAnswers } from "./evaluation";
import { BASELINE_MODEL, parseEvaluationArgs, parseEvaluationPanel, resolveEvaluationModel, resolveEvaluationPacing, parseEvaluationPricing, evaluationGenerationSettings } from "./eval-config";

async function main() {
  process.chdir(fileURLToPath(new URL("../",import.meta.url)));
  const options = parseEvaluationArgs(process.argv.slice(2));
  const {questions,answers,manifest,splitFingerprint}=prepareSplit();
  if (options.prepareSplit) {
    console.log(JSON.stringify({datasetFingerprint:manifest.datasetFingerprint,splitFingerprint,development:manifest.developmentIds.length,holdout:manifest.holdoutIds.length,distributions:manifest.distributions},null,2));
    return;
  }
  const grader=await import(options.mode==='baseline'?'./baseline':'./grader');
  const modelSelection=resolveEvaluationModel(options,process.env.MODEL);
  const { model }=modelSelection;
  const pricing=parseEvaluationPricing(options.pricing ? readFileSync(options.pricing,'utf8') : undefined,model);
  const panel=options.panel ? parseEvaluationPanel(readFileSync(options.panel,'utf8'),manifest.developmentIds,splitFingerprint) : undefined;
  const pacing=resolveEvaluationPacing(options);
  // getModel reads MODEL at invocation; never fall back to its obsolete default.
  process.env.MODEL=model;
  const git=(...args:string[])=>execFileSync('git',args,{encoding:'utf8'}).trim();
  const sourceFiles=['src/baseline.ts','src/grader.ts','src/rubric.ts','src/candidate-policy.ts','src/candidate-reliability.ts','src/selective-verification.ts','src/selective-metrics.ts','src/v4-config.ts','src/assessment.ts','src/model.ts','src/data.ts','src/split.ts','src/metrics.ts','src/telemetry.ts','src/evaluation.ts','src/eval.ts','src/eval-config.ts','src/eval-errors.ts','package.json','package-lock.json'];
  const provenance={
    gitCommit:git('rev-parse','HEAD'),gitDirty:git('status','--porcelain').length>0,gitStatus:git('status','--porcelain'),
    sourceHashes:Object.fromEntries(sourceFiles.map(path=>[path,hash(readFileSync(path))])),
    originalCommit:'0a14887',mode:options.mode,subset:options.subset,allowHoldout:options.allowHoldout,
    panel:panel ? {path:options.panel,version:panel.version,answerIds:panel.answerIds} : null,
    modelSelection,allowModelComparison:options.allowModelComparison,pricingFile:options.pricing ?? null,
    datasetFingerprint:manifest.datasetFingerprint,splitFingerprint,seed:manifest.seed,splitAlgorithm:manifest.algorithm,
    node:process.version,npm:process.env.npm_config_user_agent ?? null,
    configuration:evaluationGenerationSettings(options.mode, options.variant),
    candidateVariant:options.variant ?? null,
    modelSubstitution:{from:'google:gemini-2.5-flash-lite',to:BASELINE_MODEL,reason:'User-reported HTTP 404 for new users; provider-recommended substitution; user-reported smoke test passed',verification:'User Phase 0 update; not independently queried in Phase 1A/2A/1C'},
  };
  let selected=selectAnswers(answers,manifest,options.subset,options.allowHoldout);
  if (panel) {
    const panelSet = new Set(panel.answerIds);
    selected = selected.filter(a => panelSet.has(a.id));
  }
  const gradeFn = options.mode === 'candidate' && options.variant !== undefined
    ? (q: Parameters<typeof grader.gradeAnswer>[0], a: string) => grader.gradeAnswerWithProfile(q, a, options.variant)
    : grader.gradeAnswer;
  const result=await runEvaluation({answers:selected,questions,grade:gradeFn,model,subset:options.subset,outputRoot:'results',provenance,pricing,pacing});
  console.log(`Saved ${selected.length} results and summary to ${result.directory}`);
}
main().catch(error=>{
  console.error(error instanceof Error ? error.message : 'Evaluation failed');
  process.exitCode=1;
});
