import { it, expect, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
vi.mock('ai',()=>({generateText:vi.fn()}));
vi.mock('../src/model',()=>({getModel:()=> 'mock-model'}));
import { generateText } from 'ai';
import { gradeAnswer as baseline } from '../src/baseline';
import { gradeAnswer } from '../src/grader';
import { captureTelemetry, emptyTelemetry } from '../src/telemetry';
const q={id:'unseen',text:'Synthetic question?',rubricSummary:'Synthetic rubric.'};

it('baseline source equals original commit except instrumentation import',()=>{
  const original=execFileSync('git',['show','0a14887:src/grader.ts'],{encoding:'utf8'}).replace(/\r\n/g,'\n').trim();
  const preserved=readFileSync('src/baseline.ts','utf8').replace('import { trackedGenerateText as generateText } from "./telemetry";','import { generateText } from "ai";').replace(/\r\n/g,'\n').trim();
  expect(preserved).toBe(original);
  const candidate=readFileSync('src/grader.ts','utf8').replace('import { trackedGenerateText as generateText } from "./telemetry";','import { generateText } from "ai";').replace(/\r\n/g,'\n').trim();
  expect(candidate).toBe(original);
});
it.each(['0','1','2','3 - explanation','4','-1','4.5','10','Question 2: score 4','5','','no number'])('preserves original decisions and exact options for %s',async text=>{
  vi.mocked(generateText).mockResolvedValue({text} as Awaited<ReturnType<typeof generateText>>);
  const expectedMatch=text.match(/\d/);
  const expectedScore=expectedMatch?Number(expectedMatch[0]):null;
  const expected={score:expectedScore!==null && expectedScore<=4?expectedScore:null,raw:text};
  const a=await baseline(q,'synthetic answer');
  const first=vi.mocked(generateText).mock.calls.at(-1)![0];
  const b=await gradeAnswer(q,'synthetic answer');
  expect(a).toEqual(expected); expect(b).toEqual(expected);
  expect(Object.keys(b).sort()).toEqual(['raw','score']);
  expect(vi.mocked(generateText).mock.calls.at(-1)![0]).toEqual(first);
  expect(Object.keys(first).sort()).toEqual(['model','prompt']);
});
it('captures available usage outside GradeResult and preserves rejection',async()=>{
  vi.mocked(generateText).mockResolvedValue({text:'2',totalUsage:{inputTokens:10,outputTokens:5,totalTokens:15,inputTokenDetails:{cacheReadTokens:0},outputTokenDetails:{reasoningTokens:2}},finishReason:'stop',response:{modelId:'mock'},steps:[{}]} as Awaited<ReturnType<typeof generateText>>);
  const t=emptyTelemetry();
  expect(await captureTelemetry(()=>baseline(q,''),t)).toEqual({score:2,raw:'2'});
  expect(t).toMatchObject({inputTokens:10,outputTokens:5,reasoningTokens:2,totalTokens:15,completedSteps:1,sdkCalls:1,requestCount:null,retryCount:null});
  vi.mocked(generateText).mockRejectedValue(new Error('synthetic failure'));
  await expect(baseline(q,'')).rejects.toThrow('synthetic failure');
  await expect(gradeAnswer(q,'')).rejects.toThrow('synthetic failure');
});
