import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { loadAnswers, loadQuestions, validateDataset, type StudentAnswer } from "./data";

export const SEED = 42;
export const ALGORITHM = "grouped-score-dp-v1";
export const hash = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");
export const canonicalText = (text: string) => text.replace(/\r\n/g, "\n");
export const splitFingerprint = (serialized: string) => hash(canonicalText(serialized));
export const normalizeAnswer = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
export function datasetFingerprint(dataDirectory = "data") {
  const digest = createHash("sha256");
  for (const name of ["questions.json", "answers.jsonl", "rubric.md"]) {
    const bytes = Buffer.from(canonicalText(readFileSync(join(dataDirectory, name), "utf8")), "utf8");
    digest.update(`${name}:${bytes.length}:`).update(bytes);
  }
  return digest.digest("hex");
}
const counts = (answers: StudentAnswer[]) => Array.from({ length: 5 }, (_, score) => answers.filter(a => a.professorScore === score).length);
export function makeSplit(answers: StudentAnswer[], fingerprint: string) {
  const developmentIds: string[] = [];
  const holdoutIds: string[] = [];
  const distributions: Record<string, { total: number; development: number[]; holdout: number[]; targetPerSubset: number; deviation: number; exactDuplicateGroups: number; normalizedDuplicateGroups: number }> = {};
  for (const questionId of [...new Set(answers.map(a => a.questionId))].sort()) {
    const rows = answers.filter(a => a.questionId === questionId).sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const grouped = new Map<string, StudentAnswer[]>();
    const exact = new Map<string, number>();
    for (const a of rows) {
      const key = normalizeAnswer(a.answer);
      grouped.set(key, [...(grouped.get(key) ?? []), a]);
      exact.set(a.answer, (exact.get(a.answer) ?? 0) + 1);
    }
    const groups = [...grouped.values()].sort((a,b) => {
      const x = hash(JSON.stringify([SEED, questionId, a.map(v => v.id)]));
      const y = hash(JSON.stringify([SEED, questionId, b.map(v => v.id)]));
      return x < y ? -1 : x > y ? 1 : 0;
    });
    // One deterministic representative per score-count vector; whole groups only.
    let states = new Map<string, { bins: number[]; ids: string[] }>([["0,0,0,0,0", { bins: [0,0,0,0,0], ids: [] }]]);
    for (const group of groups) {
      const next = new Map(states);
      const delta = counts(group);
      for (const state of states.values()) {
        const bins = state.bins.map((n,i) => n + delta[i]);
        const key = bins.join(",");
        if (!next.has(key)) next.set(key, { bins, ids: [...state.ids, ...group.map(a => a.id)] });
      }
      states = next;
    }
    const totals = counts(rows);
    const target = rows.length / 2;
    const objective = (s: { bins: number[] }) => [Math.abs(s.bins.reduce((a,b) => a+b,0) - target), s.bins.reduce((sum,n,i) => sum + (n - totals[i]/2) ** 2, 0)];
    const best = [...states.values()].sort((a,b) => { const x=objective(a), y=objective(b); return x[0]-y[0] || x[1]-y[1]; })[0];
    const selected = new Set(best.ids);
    developmentIds.push(...best.ids);
    holdoutIds.push(...rows.filter(a => !selected.has(a.id)).map(a => a.id));
    distributions[questionId] = { total: rows.length, development: best.bins, holdout: totals.map((n,i) => n-best.bins[i]), targetPerSubset: target, deviation: best.ids.length-target, exactDuplicateGroups: [...exact.values()].filter(n => n>1).length, normalizedDuplicateGroups: groups.filter(g => g.length>1).length };
  }
  return { seed: SEED, algorithm: ALGORITHM, normalization: "NFKC, lowercase, collapse whitespace, trim; within question", datasetFingerprint: fingerprint, developmentIds: developmentIds.sort(), holdoutIds: holdoutIds.sort(), distributions };
}
export type SplitManifest = ReturnType<typeof makeSplit>;
export function verifyManifest(serialized: string, expected: SplitManifest) {
  if (canonicalText(serialized) !== JSON.stringify(expected, null, 2) + "\n") throw new Error("Split manifest differs from deterministic dataset split; review explicitly, do not overwrite");
}
export function prepareSplit(path = "experiments/split.json", dataDirectory = "data") {
  const data = validateDataset(loadQuestions(join(dataDirectory, "questions.json")), loadAnswers(join(dataDirectory, "answers.jsonl")));
  const manifest = makeSplit(data.answers, datasetFingerprint(dataDirectory));
  const serialized = JSON.stringify(manifest, null, 2) + "\n";
  if (existsSync(path)) {
    verifyManifest(readFileSync(path, "utf8"), manifest);
  } else {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, serialized, { flag: "wx" });
  }
  return { ...data, manifest, splitFingerprint: splitFingerprint(serialized) };
}
