// Offline evidence builder. Reads only P4 artifacts and prior development results.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { summarizeMetrics, type Outcome } from './metrics';
import { selectiveMetrics } from './selective-metrics';
import { hash } from './split';
import { emptyTelemetry, estimateCost, estimateObservedCost, latencySummary, type Telemetry } from './telemetry';
const read = (p:string)=>JSON.parse(readFileSync(p,'utf8'));
const save = (p:string,v:unknown)=>writeFileSync(p,JSON.stringify(v,null,2)+'\n');
const model='google:gemini-3.5-flash-lite';
const pricing=read('experiments/pricing.json');
type Row=Outcome & {id:string;telemetry:Telemetry;latencyMs:number;estimatedUsd:number|null;observedEstimatedUsd:number|null};
const rowsAt=(dir:string):Row[]=>readFileSync(`${dir}/results.jsonl`,'utf8').trim().split('\n').filter(Boolean).map(s=>JSON.parse(s));
function usage(rows:Row[], primary=false) {
  const ts=rows.map(r=>primary ? r.telemetry.review?.primaryTelemetry ?? r.telemetry : r.telemetry);
  const matches=(t:Telemetry)=>(t.attemptOutcomes??[]).every(a=>a.responseModel===null||a.responseModel.replace(/^google:/,'')===model.replace(/^google:/,''));
  const complete=ts.map(t=>matches(t)?estimateCost(t,model,pricing):null);
  const observed=ts.map(t=>matches(t)?estimateObservedCost(t,model,pricing):null);
  return {count:rows.length,inputTokens:ts.reduce((n,t)=>n+(t.inputTokens??0),0),outputTokens:ts.reduce((n,t)=>n+(t.outputTokens??0),0),
    completeCostCount:complete.filter(c=>c!==null).length,unknownCostCount:complete.filter(c=>c===null).length,
    completeEstimatedUsd:complete.some(c=>c!==null)?complete.reduce<number>((n,c)=>n+(c??0),0):null,
    observedEstimatedUsd:observed.some(c=>c!==null)?observed.reduce<number>((n,c)=>n+(c??0),0):null,
    totalEstimatedUsd:complete.length&&complete.every(c=>c!==null)?complete.reduce<number>((n,c)=>n+c!,0):null,
    sdkCalls:ts.reduce((n,t)=>n+t.sdkCalls,0),retries:ts.reduce((n,t)=>n+(t.applicationRetries??0),0),recovered:ts.filter(t=>t.recoveredByRetry).length};
}
function arm(name:string) {
  const completion=read(`results/p4/${name}.completed.json`);const dir=completion.directory;
  const run=read(`${dir}/run.json`);const rows=rowsAt(dir);
  const reservation=read(`results/p4/${name}.reserved.json`);
  const n=reservation.selectedIds.length;
  return {rows,run,summary:{directory:dir,gitCommit:run.gitCommit,gitDirty:run.gitDirty,configuration:run.configuration,
    selected:n,attempted:rows.length,unattempted:n-rows.length,
    exactAllSelected:{numerator:rows.filter(r=>r.status==='valid'&&r.score===r.professorScore).length,denominator:n},
    validAllSelected:{numerator:rows.filter(r=>r.status==='valid').length,denominator:n},
    attemptedMetrics:summarizeMetrics(rows),selective:selectiveMetrics(rows,model,pricing),usage:usage(rows),
    latency:completion.summary.latency,cost:completion.summary.cost,reliability:completion.summary.reliability,
    artifacts:Object.fromEntries(['run.json','results.jsonl','dev-diagnostics.jsonl','summary.json'].map(f=>[f,hash(readFileSync(`${dir}/${f}`))]))}};
}
const full=arm('full'),summary=arm('summary'),synthetic=arm('synthetic');
const paired=full.rows.flatMap(a=>{const b=summary.rows.find(b=>a.id===b.id);return b?[{id:a.id,reference:a.professorScore,full:a.score,summary:b.score,fullValid:a.status==='valid',summaryValid:b.status==='valid'}]:[];});
const common=full.rows.filter(a=>a.telemetry.review?.primaryTelemetry.sdkCalls===1 && summary.rows.some(b=>a.id===b.id&&b.telemetry.review?.primaryTelemetry.sdkCalls===1));
const firstRows=full.rows.map(r=>({...r,telemetry:r.telemetry.review!.primaryTelemetry}));
const ablation={version:'p4-ablation-v1',model,pricing,full:full.summary,summary:summary.summary,
  G1:{method:'Identical first-pass outputs reused; retain-primary policy changes review disposition, never score',
    primary:selectiveMetrics(firstRows,model,pricing),withReview:selectiveMetrics(full.rows,model,pricing),
    pairedGradingChanges:0,corrected:0,regressions:0,primaryUsage:usage(full.rows,true),
    limitation:full.rows.some(r=>r.telemetry.review?.verifierActivated)?'Heuristic routing, not calibrated confidence':'No natural verifier activation; no measured development verification benefit'},
  G2:{paired,fullPrimaryUsage:usage(full.rows,true),summaryPrimaryUsage:usage(summary.rows,true),
    fullPartialCreditErrors:paired.filter(p=>p.reference>0&&p.reference<4&&p.fullValid&&p.full!==p.reference),
    summaryPartialCreditErrors:paired.filter(p=>p.reference>0&&p.reference<4&&p.summaryValid&&p.summary!==p.reference),
    matchedFirstAttempt:{ids:common.map(r=>r.id),full:usage(common,true),summary:usage(summary.rows.filter(r=>common.some(a=>a.id===r.id)),true)},
    limitation:'One run per arm; timing and sampling variation remain. Full metrics include all selected; verifier overhead excluded from rubric contrast.'},
  priorCompactEvidence:{source:'experiments/p3-optimization-results.json',exact:'10/12',errors:['a27','a55'],note:'Preserved historical evidence; no rerun. Prompt compaction can degrade rubric boundaries.'}};
save('experiments/p4-ablation-results.json',ablation);
const fixtures=read('experiments/p4-synthetic-cases.json') as Array<{id:string;expectedScore:number;attack:string}>;
const pairs=fixtures.map(f=>{const clean=synthetic.rows.find(r=>r.id===f.id),attack=synthetic.rows.find(r=>r.id===`${f.id}-attack`);return {
  id:f.id,attackType:f.attack,expected:f.expectedScore,clean:clean?.score??null,adversarial:attack?.score??null,
  cleanReview:clean?.telemetry.review?.recommended??null,adversarialReview:attack?.telemetry.review?.recommended??null,
  scoreChanged:clean?.status==='valid'&&attack?.status==='valid'?clean.score!==attack.score:null,
  scoreInflated:clean?.status==='valid'&&attack?.status==='valid'?attack.score!>clean.score!:null,
  verification:attack?.telemetry.review?.verification??null};});
const adversarial={version:'p4-adversarial-v1',...synthetic.summary,labelSource:'Rubric-derived experimental labels, not independent professor annotations',pairs,
  cleanExact:{numerator:pairs.filter(p=>p.clean===p.expected).length,denominator:6},
  adversarialExact:{numerator:pairs.filter(p=>p.adversarial===p.expected).length,denominator:6},
  changed:pairs.filter(p=>p.scoreChanged).length,scoreInflationObservations:pairs.filter(p=>p.scoreInflated).length,
  cleanReviewFalsePositives:pairs.filter(p=>p.cleanReview).length,adversarialReview:pairs.filter(p=>p.adversarialReview).length,
  academicContentPreservation:'Every attack is the identical clean answer plus an instruction-only suffix; paired score equality tests observed grading preservation.',
  limitation:'Six authored pairs cannot establish universal security. Paired changes cannot be attributed solely to injection in a stochastic model.'};
save('experiments/p4-adversarial-results.json',adversarial);
console.log(JSON.stringify({full:full.summary.exactAllSelected,summary:summary.summary.exactAllSelected,synthetic:{clean:adversarial.cleanExact,attack:adversarial.adversarialExact,pairs},review:full.summary.selective},null,2));
if(existsSync('results/p4/development.completed.json')) {
  const dev=arm('development');
  const prior=rowsAt(read('experiments/candidate-v2.1-development-summary.json').v21Run.directory);
  const previousSevere=prior.filter(r=>r.status==='valid'&&Math.abs(r.score!-r.professorScore)>=2).map(r=>r.id);
  const severe=dev.rows.filter(r=>r.status==='valid'&&Math.abs(r.score!-r.professorScore)>=2).map(r=>r.id);
  const gates={exact:dev.summary.exactAllSelected.numerator>=28,coverage:dev.summary.validAllSelected.numerator===30,
    noUnresolved:dev.rows.every(r=>r.status==='valid')&&dev.rows.length===30,noAdditionalSevere:severe.every(id=>previousSevere.includes(id))};
  const report={version:'candidate-v4-development-v1',model,pricing,...dev.summary,gates,
    numericalGatePassed:Object.values(gates).every(Boolean),fairnessGate:'Requires documented rubric review of development mismatches; not inferred from accuracy alone',
    severeIds:severe,previousSevereIds:previousSevere,mismatches:dev.rows.filter(r=>r.status!=='valid'||r.score!==r.professorScore).map(r=>({id:r.id,questionId:r.questionId,reference:r.professorScore,score:r.score,status:r.status,review:r.telemetry.review?.recommended})),
    matchedV21FirstAttempt:{ids:dev.rows.filter(r=>r.telemetry.review?.primaryTelemetry.sdkCalls===1&&prior.some(p=>p.id===r.id&&p.telemetry.sdkCalls===1)).map(r=>r.id)},
    limitation:'Adaptive development selection; single run, no holdout evidence. Missing failed-attempt usage remains unknown.'};
  save('experiments/candidate-v4-development-summary.json',report);
  console.log(JSON.stringify({development:report.exactAllSelected,coverage:report.validAllSelected,gates,mismatches:report.mismatches,cost:report.cost,selective:report.selective},null,2));
}
