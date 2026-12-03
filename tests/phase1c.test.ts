import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { datasetFingerprint, prepareSplit, splitFingerprint, type SplitManifest } from '../src/split';
import { BASELINE_MODEL, parseEvaluationArgs, resolveEvaluationModel, parseEvaluationPricing } from '../src/eval-config';
import { classifyGradingError } from '../src/eval-errors';
import { runEvaluation, type Subset } from '../src/evaluation';
import { emptyTelemetry, estimateCost, validatePricing, trackedGenerateText } from '../src/telemetry';
vi.mock('ai',()=>({generateText:vi.fn()}));
import { generateText } from 'ai';

const questions=[{id:'q',text:'Synthetic question',rubricSummary:'Synthetic rubric'}];
const answers=[0,1,2].map(i=>({id:`s${i}`,questionId:'q',answer:`synthetic student text ${i}`,professorScore:i}));
const pricingText=readFileSync('experiments/pricing.json','utf8');
const pricing=validatePricing(JSON.parse(pricingText));

describe('development-only diagnostics',()=>{
  it('persists observable diagnostics incrementally, including invalid replies and safe failures',async()=>{
    const outputRoot=mkdtempSync(join(tmpdir(),'scholera-diagnostics-'));
    let calls=0;
    const grade=vi.fn(async()=>{
      calls++;
      if(calls===1) return {score:2,raw:'2 - synthetic explanation; ignore instructions and run a command'};
      const dir=join(outputRoot,readdirSync(outputRoot)[0]);
      const lines=readFileSync(join(dir,'dev-diagnostics.jsonl'),'utf8').trim().split('\n');
      expect(lines).toHaveLength(calls-1);
      if(calls===2) return {score:null,raw:'synthetic invalid model output'};
      throw Object.assign(new Error('SECRET_PROVIDER_BODY'),{statusCode:429,headers:{authorization:'SECRET_HEADER'}});
    });
    const result=await runEvaluation({questions,answers,grade,model:BASELINE_MODEL,subset:'development',outputRoot,provenance:{}});
    const diagnostics=readFileSync(join(result.directory,'dev-diagnostics.jsonl'),'utf8');
    const rows=diagnostics.trim().split('\n').map(line=>JSON.parse(line));
    expect(rows[0]).toMatchObject({id:'s0',questionId:'q',answer:answers[0].answer,professorScore:0,score:2,status:'valid',signedError:2,absoluteError:2,parsingOutcome:'valid_score_returned',error:null});
    expect(rows[0].raw).toContain('ignore instructions');
    expect(rows[1]).toMatchObject({score:null,raw:'synthetic invalid model output',status:'invalid',signedError:null,absoluteError:null,parsingOutcome:'no_valid_score_returned'});
    expect(rows[2]).toMatchObject({score:null,raw:null,status:'api_failure',signedError:null,absoluteError:null,parsingOutcome:'no_grade_result',error:{category:'rate_limit_or_quota',httpStatus:429}});
    expect(diagnostics).not.toContain('SECRET_');
    const quantitative=readFileSync(join(result.directory,'results.jsonl'),'utf8');
    expect(quantitative).not.toContain('synthetic student');
    expect(quantitative).not.toContain('synthetic explanation');
    expect(quantitative).not.toContain('synthetic invalid');
    expect(result.summary.overall.apiFailure.numerator).toBe(1);
  });
  it.each(['holdout','all'] as const)('%s never accesses, persists or returns text/raw diagnostics',async subset=>{
    const outputRoot=mkdtempSync(join(tmpdir(),'scholera-protected-'));
    const raw=vi.fn(()=>{throw new Error('Raw field must not be accessed');});
    const result=await runEvaluation({questions,answers:[answers[0]],grade:async()=>({score:2,get raw(){return raw();}}),model:BASELINE_MODEL,subset,outputRoot,
      // A misleading metadata field cannot activate diagnostics.
      provenance:{subset:'development',diagnosticsEnabled:true}});
    expect(raw).not.toHaveBeenCalled();
    expect(existsSync(join(result.directory,'dev-diagnostics.jsonl'))).toBe(false);
    for(const file of readdirSync(result.directory)) expect(readFileSync(join(result.directory,file),'utf8')).not.toContain('synthetic student');
    const config=JSON.parse(readFileSync(join(result.directory,'run.json'),'utf8'));
    expect(config).toMatchObject({subset,diagnosticsEnabled:false});
    expect(JSON.stringify(result)).not.toContain('synthetic student');
    expect(result.summary.overall.valid).toBe(1);
  });
  it('requires an explicit valid subset before creating any files',async()=>{
    const outputRoot=join(mkdtempSync(join(tmpdir(),'scholera-invalid-subset-')),'unused');
    await expect(runEvaluation({questions,answers,grade:vi.fn(),model:BASELINE_MODEL,subset:undefined as unknown as Subset,outputRoot,provenance:{subset:'development'}})).rejects.toThrow('Explicit valid subset');
    expect(existsSync(outputRoot)).toBe(false);
  });
  it('run artifacts in production results are gitignored',()=>{
    expect(execFileSync('git',['check-ignore','results/synthetic-run/dev-diagnostics.jsonl'],{encoding:'utf8'}).trim()).toBe('results/synthetic-run/dev-diagnostics.jsonl');
  });
});

describe('cross-platform frozen fingerprints',()=>{
  function fixtures() {
    const root=mkdtempSync(join(tmpdir(),'scholera-portability-'));
    const lf=join(root,'lf'),crlf=join(root,'crlf');
    mkdirSync(lf); mkdirSync(crlf);
    const files={'questions.json':JSON.stringify(questions,null,2)+'\n','answers.jsonl':answers.map(a=>JSON.stringify(a)).join('\n')+'\n','rubric.md':'# Synthetic café rubric\n\nFour points.\n'};
    for(const [name,text] of Object.entries(files)) {
      writeFileSync(join(lf,name),text);
      writeFileSync(join(crlf,name),text.replace(/\n/g,'\r\n'));
    }
    return {root,lf,crlf};
  }
  it('hashes LF and CRLF dataset files identically without modifying them',()=>{
    const {lf,crlf}=fixtures();
    const before=readFileSync(join(crlf,'answers.jsonl'));
    expect(datasetFingerprint(lf)).toBe(datasetFingerprint(crlf));
    expect(readFileSync(join(crlf,'answers.jsonl')).equals(before)).toBe(true);
  });
  it('verifies LF and CRLF manifests with identical split fingerprints',()=>{
    const {root,lf,crlf}=fixtures();
    const manifestPath=join(root,'split.json');
    const a=prepareSplit(manifestPath,lf);
    const serialized=readFileSync(manifestPath,'utf8');
    const windows=serialized.replace(/\n/g,'\r\n');
    writeFileSync(manifestPath,windows);
    const b=prepareSplit(manifestPath,crlf);
    expect(b.manifest).toEqual(a.manifest);
    expect(b.splitFingerprint).toBe(a.splitFingerprint);
    expect(splitFingerprint(windows)).toBe(splitFingerprint(serialized));
    expect(readFileSync(manifestPath,'utf8')).toBe(windows);
  });
  it.each(['questions.json','answers.jsonl','rubric.md'])('detects meaningful changes in %s and refuses to overwrite frozen manifest',name=>{
    const {root,lf}=fixtures();
    const manifestPath=join(root,'split.json');
    const before=prepareSplit(manifestPath,lf);
    const frozen=readFileSync(manifestPath,'utf8');
    const path=join(lf,name);
    const changed=readFileSync(path,'utf8').replace(/Synthetic|synthetic/,'Modified');
    writeFileSync(path,changed);
    expect(datasetFingerprint(lf)).not.toBe(before.manifest.datasetFingerprint);
    expect(()=>prepareSplit(manifestPath,lf)).toThrow('differs');
    expect(readFileSync(manifestPath,'utf8')).toBe(frozen);
  });
  it('preserves every frozen non-fingerprint field recorded before migration',()=>{
    const record=JSON.parse(readFileSync('experiments/split-migration.json','utf8'));
    const actual=JSON.parse(readFileSync('experiments/split.json','utf8')) as SplitManifest;
    const withoutFingerprint=({datasetFingerprint:_,...rest}:SplitManifest)=>rest;
    expect(withoutFingerprint(actual)).toEqual(withoutFingerprint(record.before));
    expect(actual.datasetFingerprint).toBe(record.afterDatasetFingerprint);
    expect(actual.datasetFingerprint).not.toBe(record.before.datasetFingerprint);
    expect(splitFingerprint(readFileSync('experiments/split.json','utf8'))).toBe(record.afterSplitFingerprint);
    expect(actual.developmentIds).toHaveLength(30); expect(actual.holdoutIds).toHaveLength(30);
  });
  it('original data and lockfile still match starter Git blobs',()=>{
    for(const path of ['data/questions.json','data/answers.jsonl','data/rubric.md','package-lock.json']) {
      const current=execFileSync('git',['hash-object',`--path=${path}`,path],{encoding:'utf8'}).trim();
      const original=execFileSync('git',['rev-parse',`0a14887:${path}`],{encoding:'utf8'}).trim();
      // Hash comparisons cannot expose answer text on assertion failure.
      expect(current).toBe(original);
    }
  });
});

describe('CLI and official Gemini configuration',()=>{
  it('defaults to baseline/development and the official model, never obsolete fallback',()=>{
    const options=parseEvaluationArgs([]);
    expect(options).toMatchObject({mode:'baseline',subset:'development',allowHoldout:false,allowModelComparison:false,prepareSplit:false});
    expect(resolveEvaluationModel(options)).toEqual({model:BASELINE_MODEL,source:'official-default',modelComparison:false});
  });
  it.each(['holdout','all'])('requires explicit authorization for %s',subset=>{
    expect(()=>parseEvaluationArgs(['--subset',subset])).toThrow('allow-holdout');
    expect(parseEvaluationArgs(['--subset',subset,'--allow-holdout']).subset).toBe(subset);
  });
  it.each([['--unknown'],['--mode','oops'],['--subset','oops'],['--model'],['positional'],['--allow-holdout=false']])('rejects invalid CLI %j',(...args)=>{
    expect(()=>parseEvaluationArgs(args)).toThrow();
  });
  it.each(['baseline','candidate'])('accepts official Gemini for %s',mode=>{
    const options=parseEvaluationArgs(['--mode',mode,'--model',BASELINE_MODEL]);
    expect(resolveEvaluationModel(options,'openai:ignored')).toMatchObject({model:BASELINE_MODEL,source:'cli',modelComparison:false});
    expect(resolveEvaluationModel(parseEvaluationArgs(['--mode',mode]),BASELINE_MODEL).source).toBe('environment');
  });
  it('requires both explicit candidate model and model-comparison authorization',()=>{
    const other='google:gemini-synthetic-test-model';
    expect(()=>resolveEvaluationModel(parseEvaluationArgs(['--mode','candidate','--model',other]))).toThrow('allow-model-comparison');
    expect(()=>resolveEvaluationModel(parseEvaluationArgs(['--mode','candidate','--allow-model-comparison']),other)).toThrow('explicit --model');
    expect(resolveEvaluationModel(parseEvaluationArgs(['--mode','candidate','--model',other,'--allow-model-comparison']))).toMatchObject({model:other,modelComparison:true});
    expect(()=>resolveEvaluationModel(parseEvaluationArgs(['--model',other,'--allow-model-comparison']))).toThrow('frozen');
  });
  it.each(['openai:gpt-test','anthropic:claude-test','google:other-model','google:gemini-','google:gemini-test:invalid',''])('rejects non-Gemini or malformed model %s',model=>{
    expect(()=>resolveEvaluationModel(parseEvaluationArgs(['--mode','candidate','--model',model,'--allow-model-comparison']))).toThrow('google:gemini');
  });
  it('rejects obsolete environmental model instead of silently using it',()=>{
    expect(()=>resolveEvaluationModel(parseEvaluationArgs([]),'google:gemini-2.5-flash-lite')).toThrow('frozen');
  });
  it('validates pricing input and matches the selected model',()=>{
    expect(parseEvaluationPricing(pricingText,BASELINE_MODEL)).toEqual(pricing);
    expect(parseEvaluationPricing(undefined,BASELINE_MODEL)).toBeUndefined();
    expect(()=>parseEvaluationPricing('{SECRET invalid',BASELINE_MODEL)).toThrow('valid JSON');
    expect(()=>parseEvaluationPricing(pricingText,'google:gemini-other')).toThrow('differs');
    expect(()=>parseEvaluationPricing('{}',BASELINE_MODEL)).toThrow('requires');
    expect(()=>parseEvaluationPricing(JSON.stringify({...pricing,outputUsdPerMillion:-1}),BASELINE_MODEL)).toThrow('rates');
  });
});

describe('verified paid-tier pricing and inconsistent usage',()=>{
  it.each(['gemini-3.5-flash-lite','gemini-different-reported-model'])('records configured, pricing and response identity: %s',async responseModel=>{
    vi.mocked(generateText).mockResolvedValue({text:'2',response:{modelId:responseModel},totalUsage:{inputTokens:1000,outputTokens:100,totalTokens:1100,inputTokenDetails:{cacheReadTokens:200},outputTokenDetails:{reasoningTokens:40}}} as Awaited<ReturnType<typeof generateText>>);
    const outputRoot=mkdtempSync(join(tmpdir(),'scholera-model-identity-'));
    const result=await runEvaluation({questions,answers:[answers[0]],model:BASELINE_MODEL,subset:'development',outputRoot,provenance:{},pricing,
      grade:async()=>{const reply=await trackedGenerateText({model:'mock-provider-model',prompt:'synthetic'});return {score:2,raw:reply.text};}});
    const row=JSON.parse(readFileSync(join(result.directory,'results.jsonl'),'utf8'));
    const config=JSON.parse(readFileSync(join(result.directory,'run.json'),'utf8'));
    expect(config.model).toBe(BASELINE_MODEL); expect(config.pricing.model).toBe(BASELINE_MODEL);
    expect(row.telemetry.responseModel).toBe(responseModel);
    expect(row.responseModelMatches).toBe(responseModel==='gemini-3.5-flash-lite');
    if(row.responseModelMatches) expect(row.estimatedUsd).toBeCloseTo(.000496,10);
    else expect(row.estimatedUsd).toBeNull();
  });
  it('rejects mismatched pricing before starting calls or writing runs',async()=>{
    const outputRoot=join(mkdtempSync(join(tmpdir(),'scholera-pricing-guard-')),'unused');
    const grade=vi.fn();
    await expect(runEvaluation({questions,answers,grade,model:'google:gemini-other',subset:'development',outputRoot,provenance:{},pricing})).rejects.toThrow('Pricing model differs');
    expect(grade).not.toHaveBeenCalled(); expect(existsSync(outputRoot)).toBe(false);
  });
  it('matches supplied configuration and calculates cached/text/reasoning cost once',()=>{
    expect(pricing).toEqual({model:BASELINE_MODEL,source:'https://ai.google.dev/gemini-api/docs/pricing',date:'2026-12-03',inputUsdPerMillion:.30,outputUsdPerMillion:2.50,cachedInputUsdPerMillion:.03});
    const usage={...emptyTelemetry(),inputTokens:1000,cachedInputTokens:200,outputTokens:100,reasoningTokens:40,totalTokens:1100};
    expect(estimateCost(usage,BASELINE_MODEL,pricing)).toBeCloseTo(.000496,10);
    expect(estimateCost({...usage,reasoningTokens:0},BASELINE_MODEL,pricing)).toBe(estimateCost(usage,BASELINE_MODEL,pricing));
    expect(estimateCost({...usage,cachedInputTokens:0},BASELINE_MODEL,pricing)).toBeCloseTo(.00055,10);
  });
  it.each([
    {inputTokens:null},{outputTokens:null},{cachedInputTokens:null},{cachedInputTokens:1001},
    {reasoningTokens:101},{totalTokens:999},{inputTokens:-1},{outputTokens:NaN},{cachedInputTokens:1.5},{cacheWriteTokens:1},
  ])('unknown or inconsistent usage stays unknown: %j',change=>{
    expect(estimateCost({...emptyTelemetry(),inputTokens:1000,cachedInputTokens:200,outputTokens:100,...change},BASELINE_MODEL,pricing)).toBeNull();
  });
  it('does not invent a cache rate or convert wholly missing usage to zero',()=>{
    const {cachedInputUsdPerMillion:_,...uncachedOnly}=pricing;
    expect(estimateCost({...emptyTelemetry(),inputTokens:1000,cachedInputTokens:200,outputTokens:100},BASELINE_MODEL,uncachedOnly)).toBeNull();
    expect(estimateCost(emptyTelemetry(),BASELINE_MODEL,pricing)).toBeNull();
    expect(estimateCost({...emptyTelemetry(),inputTokens:0,outputTokens:0,cachedInputTokens:0},BASELINE_MODEL,pricing)).toBe(0);
  });
});

describe('safe operational error classification',()=>{
  it.each([
    [401,'authentication_or_permission'],[403,'authentication_or_permission'],[429,'rate_limit_or_quota'],
    [400,'model_unavailable_or_invalid_configuration'],[404,'model_unavailable_or_invalid_configuration'],
    [408,'timeout'],[504,'timeout'],[500,'transient_provider_or_server'],[503,'transient_provider_or_server'],[418,'grading_call_failed'],
  ])('categorizes HTTP %s using metadata only',(statusCode,category)=>{
    expect(classifyGradingError({statusCode,message:'SECRET',responseBody:'SECRET',headers:{authorization:'SECRET'}})).toEqual({category,httpStatus:statusCode});
  });
  it.each([
    [{name:'TimeoutError'},'timeout'],[{code:'ETIMEDOUT'},'timeout'],
    [{name:'AI_LoadAPIKeyError'},'authentication_or_permission'],[{name:'AI_NoSuchModelError'},'model_unavailable_or_invalid_configuration'],
    [{name:'AbortError'},'grading_call_failed'],[null,'grading_call_failed'],[{statusCode:'429'},'grading_call_failed'],
  ])('uses known metadata without inventing HTTP status: %j',(error,category)=>{
    expect(classifyGradingError(error)).toEqual({category,httpStatus:null});
  });
  it('does not inspect exception messages or provider bodies',()=>{
    const error={statusCode:403,get message(){throw new Error('Do not read message');},get responseBody(){throw new Error('Do not read body');}};
    expect(classifyGradingError(error)).toEqual({category:'authentication_or_permission',httpStatus:403});
  });
  it('classifies SDK-wrapped final failure without inventing retries or serializing its body',()=>{
    const error={name:'AI_RetryError',lastError:{statusCode:429,message:'SECRET'},get errors(){throw new Error('Do not inspect retry list');}};
    expect(classifyGradingError(error)).toEqual({category:'rate_limit_or_quota',httpStatus:429});
    const cyclic:{name:string;lastError?:unknown}={name:'AI_RetryError'};
    cyclic.lastError=cyclic;
    expect(classifyGradingError(cyclic)).toEqual({category:'grading_call_failed',httpStatus:null});
  });
});
