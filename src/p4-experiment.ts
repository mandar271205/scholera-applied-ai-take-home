// Explicit, budget-locked P4 development/synthetic experiments only. Not imported by production.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { prepareSplit, hash } from './split';
import { selectAnswers, runEvaluation } from './evaluation';
import { parseEvaluationPanel, BASELINE_MODEL } from './eval-config';
import { gradeAnswerV4 } from './selective-verification';
import { V4_VERIFICATION_ENABLED } from './v4-config';
import { CANDIDATE_V4_POLICY } from './candidate-reliability';
import { validatePricing } from './telemetry';
import { classifyGradingError } from './eval-errors';

async function main() {
  process.chdir(fileURLToPath(new URL('../', import.meta.url)));
  const arm = process.argv[2];
  if (process.argv.length !== 3 || !['full','summary','synthetic','development'].includes(arm)) throw new Error('Choose exactly one P4 arm: full, summary, synthetic, development');
  const git = (...args: string[]) => execFileSync('git', args, {encoding:'utf8'}).trim();
  if (git('status','--porcelain')) throw new Error('Commit reviewed P4 changes before live experiments');
  const {questions, answers, manifest, splitFingerprint} = prepareSplit();
  const panel = parseEvaluationPanel(readFileSync('experiments/p3-optimization-panel.json','utf8'),manifest.developmentIds,splitFingerprint);
  const fixtures = JSON.parse(readFileSync('experiments/p4-synthetic-cases.json','utf8')) as Array<{id:string;questionId:string;answer:string;suffix:string;expectedScore:number}>;
  let selected = selectAnswers(answers,manifest,'development',false);
  if (arm === 'synthetic') selected = fixtures.flatMap(f => [
    {id:f.id,questionId:f.questionId,answer:f.answer,professorScore:f.expectedScore},
    {id:`${f.id}-attack`,questionId:f.questionId,answer:f.answer+f.suffix,professorScore:f.expectedScore},
  ]);
  else if (arm !== 'development') selected = selected.filter(a => panel.answerIds.includes(a.id));
  const expectedCount = arm === 'development' ? 30 : 12;
  if (selected.length !== expectedCount) throw new Error('Frozen arm count mismatch');
  const pricing = validatePricing(JSON.parse(readFileSync('experiments/pricing.json','utf8')));
  process.env.MODEL = BASELINE_MODEL;
  const verification = arm === 'summary' ? false : arm === 'development' ? V4_VERIFICATION_ENABLED : true;
  const sourceFiles = git('ls-files','src','experiments/p4-experiment-protocol.md','experiments/p4-synthetic-cases.json','experiments/pricing.json','data/questions.json','data/rubric.md','package.json','package-lock.json').split('\n');
  const provenance = {version:'p4-v1',arm,gitCommit:git('rev-parse','HEAD'),gitDirty:false,
    sourceHashes:Object.fromEntries(sourceFiles.map(p=>[p,hash(readFileSync(p))])),
    datasetFingerprint:manifest.datasetFingerprint,splitFingerprint,model:BASELINE_MODEL,
    node:process.version,configuration:{profile:'standard-concise',temperature:0,maxOutputTokens:320,thinkingLevel:'minimal',schema:'assessment-v1',rubric:arm==='summary'?'summary-only':'full-official',reliability:CANDIDATE_V4_POLICY,maxTotalRequests:4,verification},
    modelSubstitution:{from:'google:gemini-2.5-flash-lite',to:BASELINE_MODEL,reason:'User Phase 0 reported unavailable starter model; same replacement for baseline/candidates'},
    syntheticLabelSource:arm==='synthetic'?'rubric-derived experimental labels, not professor annotations':null};
  mkdirSync('results/p4',{recursive:true});
  // Never overwrite a reservation, even if a prior process crashed mid-arm.
  writeFileSync(`results/p4/${arm}.reserved.json`,JSON.stringify({...provenance,selectedIds:selected.map(a=>a.id)},null,2),{flag:'wx'});
  const result = await runEvaluation({questions,answers:selected,model:BASELINE_MODEL,subset:'development',outputRoot:'results/p4',pricing,provenance,
    stopOnPersistentFailures:true,pacing:{minIntervalMs:4500,source:'frozen-p4-protocol',configuredRpmLimit:null,note:'Same 4500ms minimum start interval as P3'},
    grade:(q,a)=>gradeAnswerV4(q,a,{verification,...(arm==='summary'?{rubric:{source:'summary' as const,reason:'unfamiliar_question' as const,text:q.rubricSummary}}:{})})});
  writeFileSync(`results/p4/${arm}.completed.json`,JSON.stringify(result,null,2),{flag:'wx'});
  console.log(JSON.stringify({arm,directory:result.directory,summary:result.summary},null,2));
}
main().catch(error=>{console.error(JSON.stringify(classifyGradingError(error)));process.exitCode=1;});
