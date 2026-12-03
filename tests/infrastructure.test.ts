import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateDataset, loadAnswers, parseJson, type StudentAnswer } from '../src/data';
import { makeSplit, normalizeAnswer, prepareSplit } from '../src/split';
import { metrics, summarizeMetrics, type Outcome } from '../src/metrics';
import { emptyTelemetry, estimateCost, latencySummary, usageFields, validatePricing } from '../src/telemetry';
import { runEvaluation, selectAnswers } from '../src/evaluation';

const questions=[{id:'q',text:'Synthetic question',rubricSummary:'Synthetic rubric'}];
const answer=(id:string,score=0,text=`synthetic ${id}`):StudentAnswer=>({id,questionId:'q',answer:text,professorScore:score});
describe('dataset validation',()=>{
  it('accepts valid data including blank answers',()=>expect(validateDataset(questions,[answer('a',0,'')]).answers).toHaveLength(1));
  it.each([-1,5,1.5,NaN,'2',null])('rejects invalid reference score %s',score=>expect(()=>validateDataset(questions,[{...answer('a'),professorScore:score}])).toThrow('professorScore'));
  it('rejects duplicate IDs and unknown references',()=>{
    expect(()=>validateDataset([...questions,...questions],[])).toThrow('duplicate question');
    expect(()=>validateDataset(questions,[answer('a'),answer('a')])).toThrow('duplicate answer');
    expect(()=>validateDataset(questions,[{...answer('a'),questionId:'missing'}])).toThrow('unknown question');
  });
  it.each(['id','questionId','answer'])('validates %s type',field=>expect(()=>validateDataset(questions,[{...answer('a'),[field]:42}])).toThrow('string'));
  it('validates question fields and top-level shape',()=>{
    expect(()=>validateDataset({},[])).toThrow('array');
    expect(()=>validateDataset(questions,{})).toThrow('array');
    expect(()=>validateDataset([{...questions[0],text:null}],[])).toThrow('text');
  });
  it('reports JSONL physical line without echoing contents',()=>{
    const dir=mkdtempSync(join(tmpdir(),'scholera-validation-'));
    const path=join(dir,'synthetic.jsonl');
    writeFileSync(path,JSON.stringify(answer('a'))+'\r\n\r\nPRIVATE BROKEN INPUT');
    expect(()=>loadAnswers(path)).toThrow('line 3');
    expect(()=>loadAnswers(path)).not.toThrow('PRIVATE');
    expect(()=>parseJson('PRIVATE','fixture')).toThrow('fixture: invalid JSON');
  });
});
describe('split',()=>{
  const rows=Array.from({length:20},(_,i)=>answer(String(i),i%5));
  it('is stable under reordering, balanced and exhaustive',()=>{
    const a=makeSplit(rows,'fixture');
    expect(a).toEqual(makeSplit([...rows].reverse(),'fixture'));
    expect(a.developmentIds).toHaveLength(10);
    expect(a.holdoutIds).toHaveLength(10);
    expect(a.developmentIds.filter(id=>a.holdoutIds.includes(id))).toEqual([]);
    expect([...a.developmentIds,...a.holdoutIds].sort()).toEqual(rows.map(a=>a.id).sort());
    expect(a.distributions.q.development).toEqual([2,2,2,2,2]);
    expect(JSON.stringify(a)).not.toContain('synthetic');
  });
  it('keeps exact and normalized duplicate groups together even across labels',()=>{
    const rows=[answer('a',0,' SAME  Text '),answer('b',4,'same text'),answer('c',1,'same text'),answer('d',0,'other')];
    const s=makeSplit(rows,'fixture');
    const side=(id:string)=>s.developmentIds.includes(id);
    expect(side('a')).toBe(side('b')); expect(side('b')).toBe(side('c'));
    expect(Math.abs(s.distributions.q.deviation)).toBe(1);
    expect(s.distributions.q.exactDuplicateGroups).toBe(1);
    expect(s.distributions.q.normalizedDuplicateGroups).toBe(1);
    expect(normalizeAnswer('Ａ  B')).toBe('a b');
  });
  it('handles rare categories deterministically and groups within questions only',()=>{
    const rows=[answer('a',4,'same'),answer('b',0,'other'),{...answer('c',4,'same'),questionId:'q2'},{...answer('d',0,'other'),questionId:'q2'}];
    const s=makeSplit(rows,'fixture');
    expect(s).toEqual(makeSplit([...rows].reverse(),'fixture'));
    expect(s.developmentIds).toHaveLength(2);
    expect(s.distributions.q.development.reduce((a,b)=>a+b,0)).toBe(1);
    expect(s.distributions.q2.development.reduce((a,b)=>a+b,0)).toBe(1);
  });
  it('guards holdout and all, and defaults can use development only',()=>{
    const s=makeSplit(rows,'fixture');
    expect(()=>selectAnswers(rows,s,'holdout',false)).toThrow('allow-holdout');
    expect(()=>selectAnswers(rows,s,'all',false)).toThrow('allow-holdout');
    expect(selectAnswers(rows,s,'development',false)).toHaveLength(10);
    expect(selectAnswers(rows,s,'all',true)).toHaveLength(20);
  });
  it('validates persisted real manifest without exposing answer contents',()=>{
    const {answers,manifest}=prepareSplit();
    expect(makeSplit([...answers].reverse(),manifest.datasetFingerprint)).toEqual(manifest);
    const dev=new Set(manifest.developmentIds), holdout=new Set(manifest.holdoutIds);
    // Assert booleans/counts so a failure cannot dump real answer objects.
    expect(dev.size).toBe(30); expect(holdout.size).toBe(30);
    expect([...dev].some(id=>holdout.has(id))).toBe(false);
    expect(answers.every(a=>dev.has(a.id)||holdout.has(a.id))).toBe(true);
    const sides=new Map<string,boolean>();
    let separated=false;
    for (const a of answers) {
      const key=JSON.stringify([a.questionId,normalizeAnswer(a.answer)]);
      const side=dev.has(a.id);
      if (sides.has(key) && sides.get(key)!==side) separated=true;
      sides.set(key,side);
    }
    expect(separated).toBe(false);
    const path=join(mkdtempSync(join(tmpdir(),'scholera-manifest-')),'split.json');
    writeFileSync(path,'{}');
    expect(()=>prepareSplit(path)).toThrow('differs');
    expect(readFileSync(path,'utf8')).toBe('{}');
  });
});
describe('metrics',()=>{
  const fixture:Outcome[]=[
    {questionId:'q',professorScore:0,score:0,status:'valid'},
    {questionId:'q',professorScore:1,score:2,status:'valid'},
    {questionId:'q2',professorScore:4,score:2,status:'valid'},
    {questionId:'q2',professorScore:3,score:null,status:'invalid'},
    {questionId:'q2',professorScore:2,score:null,status:'api_failure'},
  ];
  it('matches hand-calculated errors and all-selected agreement',()=>{
    const m=metrics(fixture);
    expect(m.exactAgreement).toEqual({value:.2,numerator:1,denominator:5});
    expect(m.withinOneAgreement.value).toBe(.4);
    expect(m.mae).toEqual({value:1,denominator:3});
    expect(m.rmse.value).toBeCloseTo(Math.sqrt(5/3));
    expect(m.bias.value).toBeCloseTo(-1/3);
    // Expected squared disagreement = (8 + 3 + 24) / 3 = 35/3.
    expect(m.qwk.value).toBeCloseTo(1-15/35);
    expect(m.severeErrors).toEqual({value:1/3,numerator:1,denominator:3});
    expect(m.overgrading.value).toBe(1/3); expect(m.undergrading.value).toBe(1/3);
    expect(m.coverage.value).toBe(.6); expect(m.invalidOutput.value).toBe(.2); expect(m.apiFailure.value).toBe(.2);
    expect(m.confusion.matrix[4][2]).toBe(1);
    expect(summarizeMetrics(fixture).perQuestion.q2.selected).toBe(3);
  });
  it('handles empty, constant and perfect QWK explicitly',()=>{
    expect(metrics([]).exactAgreement.value).toBeNull();
    expect(metrics([]).qwk.undefinedReason).toBe('no valid pairs');
    expect(metrics([fixture[0]]).qwk.undefinedReason).toBe('zero expected disagreement');
    expect(metrics([fixture[0],{...fixture[1],score:1}]).qwk.value).toBe(1);
    expect(metrics([{...fixture[0],score:4},{...fixture[2],score:0}]).qwk.value).toBe(-1);
  });
  it.each([-1,5,1.5,NaN])('rejects invalid valid-pair score %s',score=>expect(()=>metrics([{...fixture[0],score}])).toThrow('Inconsistent'));
});
describe('telemetry and pricing',()=>{
  const pricing={model:'fixture',source:'synthetic test rates',date:'2026-12-03',inputUsdPerMillion:1,outputUsdPerMillion:2,cachedInputUsdPerMillion:.5};
  it('uses total output without adding reasoning again',()=>{
    const t={...emptyTelemetry(),inputTokens:100,outputTokens:50,cachedInputTokens:20,reasoningTokens:30};
    expect(estimateCost(t,'fixture',pricing)).toBeCloseTo(.00019);
    expect(estimateCost(t,'other',pricing)).toBeNull();
    expect(estimateCost(t,'fixture')).toBeNull();
    expect(estimateCost({...t,cachedInputTokens:null},'fixture',pricing)).toBeNull();
    expect(estimateCost({...t,outputTokens:null},'fixture',pricing)).toBeNull();
    expect(estimateCost({...t,cacheWriteTokens:1},'fixture',pricing)).toBeNull();
  });
  it('preserves missing usage as unknown and computes nearest-rank latency',()=>{
    expect(usageFields().inputTokens).toBeNull();
    expect(latencySummary([]).p50Ms).toBeNull();
    expect(latencySummary([4,1,3,2])).toMatchObject({averageMs:2.5,p50Ms:2,p95Ms:4});
    expect(()=>validatePricing({...pricing,inputUsdPerMillion:-1})).toThrow('rates');
  });
});
describe('runner',()=>{
  it('persists before next call, continues after errors, omits sensitive text and never overwrites',async()=>{
    const outputRoot=mkdtempSync(join(tmpdir(),'scholera-run-'));
    let call=0;
    const grade=vi.fn(async()=>{
      call++;
      if(call===2) {
        const dir=join(outputRoot,readdirSync(outputRoot)[0]);
        expect(readFileSync(join(dir,'results.jsonl'),'utf8').trim().split('\n')).toHaveLength(1);
        throw Object.assign(new Error('PRIVATE error body'),{statusCode:429});
      }
      return {score:call===3?null:2,raw:'PRIVATE raw'};
    });
    const options={answers:[answer('a',2,'PRIVATE answer'),answer('b'),answer('c')],questions,grade,model:'fixture',subset:'development' as const,outputRoot,provenance:{subset:'development'}};
    const result=await runEvaluation(options);
    expect(result.summary.overall.apiFailure.numerator).toBe(1);
    expect(result.summary.overall.invalidOutput.numerator).toBe(1);
    expect(result.summary.overall.exactAgreement.value).toBe(1/3);
    const saved=readFileSync(join(result.directory,'results.jsonl'),'utf8');
    expect(saved).not.toContain('PRIVATE'); expect(saved).toContain('429');
    expect(result.summary.cost.totalEstimatedUsd).toBeNull();
    const next=await runEvaluation({...options,answers:[]});
    expect(next.directory).not.toBe(result.directory);
    expect(readFileSync(join(result.directory,'results.jsonl'),'utf8')).toBe(saved);
  });
});
