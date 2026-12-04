import { mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { Question, StudentAnswer } from "./data";
import type { GradeResult } from "./grader";
import type { SplitManifest } from "./split";
import { isScore, summarizeMetrics, type Outcome } from "./metrics";
import { captureTelemetry, emptyTelemetry, estimateCost, estimateObservedCost, latencySummary, type Pricing } from "./telemetry";
import { classifyGradingError, type SafeError } from "./eval-errors";

export type Subset = "development" | "holdout" | "all";
export function selectAnswers(answers: StudentAnswer[], manifest: SplitManifest, subset: Subset, allowHoldout: boolean) {
  if (!['development','holdout','all'].includes(subset)) throw new Error("Unknown subset");
  if (subset !== "development" && !allowHoldout) throw new Error("Holdout or all requires --allow-holdout");
  const ids = subset === "all" ? [...manifest.developmentIds,...manifest.holdoutIds] : subset === "development" ? manifest.developmentIds : manifest.holdoutIds;
  const byId = new Map(answers.map(a=>[a.id,a]));
  return [...ids].sort().map(id=> { const a=byId.get(id); if (!a) throw new Error("Split contains unknown answer ID"); return a; });
}
export type PacingConfig = {
  minIntervalMs: number;
  source: string;
  configuredRpmLimit: number | null;
  note: string;
};
export type RunOptions = {
  answers: StudentAnswer[]; questions: Question[];
  grade: (question: Question, answer: string) => Promise<GradeResult>;
  model: string; subset: Subset; outputRoot: string; provenance: Record<string, unknown>; pricing?: Pricing;
  pacing?: PacingConfig;
  stopOnPersistentFailures?: boolean;
};
export async function runEvaluation(options: RunOptions) {
  if (!['development','holdout','all'].includes(options.subset)) throw new Error('Explicit valid subset required for diagnostic policy');
  if (options.pricing && options.pricing.model !== options.model) throw new Error('Pricing model differs from selected model');
  const pacingConfig: PacingConfig = options.pacing ?? { minIntervalMs: 0, source: 'none', configuredRpmLimit: null, note: 'No evaluation pacing configured' };
  const diagnosticsEnabled = options.subset === 'development';
  const runId = `${new Date().toISOString().replace(/[:.]/g,'-')}-${randomUUID()}`;
  mkdirSync(options.outputRoot,{recursive:true});
  const directory=join(options.outputRoot,runId);
  mkdirSync(directory);
  const save=(name:string,value:unknown)=>writeFileSync(join(directory,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
  save('run.json',{...options.provenance,runId,startedAt:new Date().toISOString(),model:options.model,subset:options.subset,diagnosticsEnabled,pacing:pacingConfig,pricing:options.pricing ?? null,selectedCount:options.answers.length});
  writeFileSync(join(directory,'results.jsonl'),'',{flag:'wx'});
  const diagnosticsPath = join(directory,'dev-diagnostics.jsonl');
  if (diagnosticsEnabled) writeFileSync(diagnosticsPath,'',{flag:'wx'});
  const records: (Outcome & { id:string; latencyMs:number; pacingDelayMs:number; telemetry:ReturnType<typeof emptyTelemetry>; estimatedUsd:number|null; observedEstimatedUsd:number|null; error:SafeError|null })[]=[];
  const batchStart = performance.now();
  let previousCallStart: number | null = null;
  let totalPacingDelayMs = 0;
  let pacedCallCount = 0;
  let consecutiveFailures = 0;
  for (const answer of options.answers) {
    const question=options.questions.find(q=>q.id===answer.questionId);
    if (!question) throw new Error("Selected answer has unknown question reference");
    let pacingDelayMs = 0;
    if (pacingConfig.minIntervalMs > 0 && previousCallStart !== null) {
      const waitMs = pacingConfig.minIntervalMs - (performance.now() - previousCallStart);
      if (waitMs > 0) {
        const paceStart = performance.now();
        await new Promise<void>(resolve => setTimeout(resolve, waitMs));
        pacingDelayMs = performance.now() - paceStart;
        totalPacingDelayMs += pacingDelayMs;
        pacedCallCount++;
      }
    }
    const telemetry=emptyTelemetry();
    const start=performance.now();
    previousCallStart = start;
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
    const normalizeModel = (m: string) => m.replace(/^google:/,'');
    const seenModels = telemetry.attemptOutcomes
      ? telemetry.attemptOutcomes.map(a => a.responseModel).filter((m): m is string => m !== null)
      : telemetry.responseModel !== null ? [telemetry.responseModel] : [];
    const responseModelMatches = seenModels.length === 0
      ? null
      : seenModels.every(m => normalizeModel(m) === normalizeModel(options.model));
    const estimatedUsd = status==='api_failure' || responseModelMatches===false ? null : estimateCost(telemetry,options.model,options.pricing);
    const observedEstimatedUsd = responseModelMatches===false ? null : estimateObservedCost(telemetry,options.model,options.pricing);
    const row={id:answer.id,questionId:answer.questionId,professorScore:answer.professorScore,score,status,latencyMs:performance.now()-start,pacingDelayMs,telemetry,responseModelMatches,estimatedUsd,observedEstimatedUsd,error};
    // Clean quantitative artifact never contains answer text or raw replies.
    appendFileSync(join(directory,'results.jsonl'),JSON.stringify(row)+'\n');
    if (diagnosticsEnabled) {
      const signedError = status==='valid' && isScore(answer.professorScore) ? score!-answer.professorScore : null;
      appendFileSync(diagnosticsPath,JSON.stringify({id:answer.id,questionId:answer.questionId,answer:answer.answer,professorScore:answer.professorScore,score,raw,status,signedError,absoluteError:signedError===null?null:Math.abs(signedError),parsingOutcome:status==='api_failure'?'no_grade_result':status==='valid'?'valid_score_returned':'no_valid_score_returned',error})+'\n');
    }
    records.push(row);
    consecutiveFailures = status === 'api_failure' ? consecutiveFailures + 1 : 0;
    if (options.stopOnPersistentFailures && (consecutiveFailures >= 2 ||
      (status === 'api_failure' && telemetry.attemptOutcomes?.at(-1)?.retryable === false))) break;
  }
  const known=records.filter(r=>r.estimatedUsd!==null);
  const knownTotal=known.reduce((sum,r)=>sum+r.estimatedUsd!,0);
  const observed=records.filter(r=>r.observedEstimatedUsd!==null);
  const observedTotal=observed.reduce((sum,r)=>sum+r.observedEstimatedUsd!,0);
  const partialUsageCount=records.filter(r=>r.telemetry.usageCompleteness==='partial').length;
  const unavailableUsageCount=records.filter(r=>r.telemetry.usageCompleteness==='unavailable').length;
  const sdkCallsTotal=records.reduce((sum,r)=>sum+r.telemetry.sdkCalls,0);
  const applicationRetriesTotal=records.reduce((sum,r)=>sum+(r.telemetry.applicationRetries ?? 0),0);
  const recoveredByRetryCount=records.filter(r=>r.telemetry.recoveredByRetry===true).length;
  const totalBatchWallClockMs = performance.now() - batchStart;
  const totalGradingLatencyMs = records.reduce((sum, r) => sum + r.latencyMs, 0);
  const totalRetryLatencyMs = records.reduce((sum, r) => sum + (r.telemetry.retryLatencyMs ?? 0), 0);
  const summary={
    ...summarizeMetrics(records),
    ...(options.stopOnPersistentFailures ? { plannedCount: options.answers.length, attemptedCount: records.length,
      unattemptedCount: options.answers.length - records.length, stoppedEarly: records.length < options.answers.length } : {}),
    latency:latencySummary(records.map(r=>r.latencyMs)),
    pacing:{
      ...pacingConfig,
      totalPacingDelayMs,
      pacedCallCount,
      totalGradingLatencyMs,
      totalRetryLatencyMs,
      totalBatchWallClockMs,
      effectiveThroughputGradesPerSec: totalBatchWallClockMs > 0 && records.length > 0 ? records.length / (totalBatchWallClockMs / 1000) : null,
      effectiveThroughputGradesPerMin: totalBatchWallClockMs > 0 && records.length > 0 ? records.length / (totalBatchWallClockMs / 60000) : null,
    },
    cost:{
      knownCount:known.length,
      unknownCount:records.length-known.length,
      partialUsageCount,
      unavailableUsageCount,
      knownEstimatedUsd:known.length?knownTotal:null,
      observedEstimatedUsd:observed.length?observedTotal:null,
      totalEstimatedUsd:records.length && known.length===records.length?knownTotal:null,
      averageEstimatedUsd:records.length && known.length===records.length?knownTotal/records.length:null,
    },
    reliability:{
      sdkCallsTotal,
      applicationRetriesTotal,
      recoveredByRetryCount,
    },
    completedAt:new Date().toISOString(),
  };
  save('summary.json',summary);
  return {directory,summary};
}
