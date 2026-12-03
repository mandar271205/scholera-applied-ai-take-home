import { mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { Question, StudentAnswer } from "./data";
import type { GradeResult } from "./grader";
import type { SplitManifest } from "./split";
import { isScore, summarizeMetrics, type Outcome } from "./metrics";
import { captureTelemetry, emptyTelemetry, estimateCost, latencySummary, type Pricing } from "./telemetry";
import { classifyGradingError, type SafeError } from "./eval-errors";

export type Subset = "development" | "holdout" | "all";
export function selectAnswers(answers: StudentAnswer[], manifest: SplitManifest, subset: Subset, allowHoldout: boolean) {
  if (!['development','holdout','all'].includes(subset)) throw new Error("Unknown subset");
  if (subset !== "development" && !allowHoldout) throw new Error("Holdout or all requires --allow-holdout");
  const ids = subset === "all" ? [...manifest.developmentIds,...manifest.holdoutIds] : subset === "development" ? manifest.developmentIds : manifest.holdoutIds;
  const byId = new Map(answers.map(a=>[a.id,a]));
  return [...ids].sort().map(id=> { const a=byId.get(id); if (!a) throw new Error("Split contains unknown answer ID"); return a; });
}
export type RunOptions = {
  answers: StudentAnswer[]; questions: Question[];
  grade: (question: Question, answer: string) => Promise<GradeResult>;
  model: string; subset: Subset; outputRoot: string; provenance: Record<string, unknown>; pricing?: Pricing;
};
export async function runEvaluation(options: RunOptions) {
  if (!['development','holdout','all'].includes(options.subset)) throw new Error('Explicit valid subset required for diagnostic policy');
  if (options.pricing && options.pricing.model !== options.model) throw new Error('Pricing model differs from selected model');
  const diagnosticsEnabled = options.subset === 'development';
  const runId = `${new Date().toISOString().replace(/[:.]/g,'-')}-${randomUUID()}`;
  mkdirSync(options.outputRoot,{recursive:true});
  const directory=join(options.outputRoot,runId);
  mkdirSync(directory);
  const save=(name:string,value:unknown)=>writeFileSync(join(directory,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
  save('run.json',{...options.provenance,runId,startedAt:new Date().toISOString(),model:options.model,subset:options.subset,diagnosticsEnabled,pricing:options.pricing ?? null,selectedCount:options.answers.length});
  writeFileSync(join(directory,'results.jsonl'),'',{flag:'wx'});
  const diagnosticsPath = join(directory,'dev-diagnostics.jsonl');
  if (diagnosticsEnabled) writeFileSync(diagnosticsPath,'',{flag:'wx'});
  const records: (Outcome & { id:string; latencyMs:number; telemetry:ReturnType<typeof emptyTelemetry>; estimatedUsd:number|null; error:SafeError|null })[]=[];
  for (const answer of options.answers) {
    const question=options.questions.find(q=>q.id===answer.questionId);
    if (!question) throw new Error("Selected answer has unknown question reference");
    const telemetry=emptyTelemetry();
    const start=performance.now();
    let score:number|null=null, status:Outcome['status']='api_failure';
    let error: SafeError|null=null;
    let raw:string|null=null;
    try {
      const result=await captureTelemetry(()=>options.grade(question,answer.answer),telemetry);
      if (diagnosticsEnabled && typeof result.raw === 'string') raw=result.raw;
      score=isScore(result.score)?result.score:null;
      status=score===null?'invalid':'valid';
    } catch (caught) {
      error=classifyGradingError(caught);
    }
    const responseModelMatches = telemetry.responseModel === null ? null : telemetry.responseModel.replace(/^google:/,'') === options.model.replace(/^google:/,'');
    const row={id:answer.id,questionId:answer.questionId,professorScore:answer.professorScore,score,status,latencyMs:performance.now()-start,telemetry,responseModelMatches,estimatedUsd:status==='api_failure' || responseModelMatches===false ? null:estimateCost(telemetry,options.model,options.pricing),error};
    // Clean quantitative artifact never contains answer text or raw replies.
    appendFileSync(join(directory,'results.jsonl'),JSON.stringify(row)+'\n');
    if (diagnosticsEnabled) {
      const signedError = status==='valid' && isScore(answer.professorScore) ? score!-answer.professorScore : null;
      appendFileSync(diagnosticsPath,JSON.stringify({id:answer.id,questionId:answer.questionId,answer:answer.answer,professorScore:answer.professorScore,score,raw,status,signedError,absoluteError:signedError===null?null:Math.abs(signedError),parsingOutcome:status==='api_failure'?'no_grade_result':status==='valid'?'valid_score_returned':'no_valid_score_returned',error})+'\n');
    }
    records.push(row);
  }
  const known=records.filter(r=>r.estimatedUsd!==null);
  const knownTotal=known.reduce((sum,r)=>sum+r.estimatedUsd!,0);
  const summary={...summarizeMetrics(records),latency:latencySummary(records.map(r=>r.latencyMs)),cost:{knownCount:known.length,unknownCount:records.length-known.length,knownEstimatedUsd:known.length?knownTotal:null,totalEstimatedUsd:records.length && known.length===records.length?knownTotal:null,averageEstimatedUsd:records.length && known.length===records.length?knownTotal/records.length:null},completedAt:new Date().toISOString()};
  save('summary.json',summary);
  return {directory,summary};
}
