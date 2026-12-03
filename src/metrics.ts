export type Outcome = { questionId: string; professorScore: number; score: number | null; status: "valid" | "invalid" | "api_failure" };
export const isScore = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 4;
const rate = (numerator: number, denominator: number) => ({ value: denominator ? numerator / denominator : null, numerator, denominator });
export function metrics(rows: Outcome[]) {
  for (const r of rows) {
    if (!isScore(r.professorScore)) throw new Error("Invalid reference score");
    if (!["valid", "invalid", "api_failure"].includes(r.status) || (r.status === "valid" ? !isScore(r.score) : r.score !== null)) throw new Error("Inconsistent outcome status/score");
  }
  const valid = rows.filter(r => r.status === "valid");
  const n = valid.length, total = rows.length;
  const errors = valid.map(r => r.score! - r.professorScore);
  const confusion = Array.from({length:5}, () => Array<number>(5).fill(0));
  for (const r of valid) confusion[r.professorScore][r.score!]++;
  const actual = confusion.map(row => row.reduce((a,b)=>a+b,0));
  const predicted = Array.from({length:5}, (_,j)=>confusion.reduce((sum,row)=>sum+row[j],0));
  const observed = errors.reduce((sum,e)=>sum+e*e,0);
  let expected = 0;
  if (n) for (let i=0;i<5;i++) for (let j=0;j<5;j++) expected += (i-j)**2 * actual[i]*predicted[j]/n;
  return {
    selected: total, valid: n,
    exactAgreement: rate(errors.filter(e=>e===0).length,total),
    withinOneAgreement: rate(errors.filter(e=>Math.abs(e)<=1).length,total),
    mae: { value: n ? errors.reduce((s,e)=>s+Math.abs(e),0)/n : null, denominator:n },
    rmse: { value: n ? Math.sqrt(observed/n) : null, denominator:n },
    qwk: { value: n && expected ? 1-observed/expected : null, denominator:n, undefinedReason: !n ? "no valid pairs" : !expected ? "zero expected disagreement" : null },
    severeErrors: rate(errors.filter(e=>Math.abs(e)>=2).length,n),
    overgrading: rate(errors.filter(e=>e>0).length,n),
    undergrading: rate(errors.filter(e=>e<0).length,n),
    bias: { value:n ? errors.reduce((s,e)=>s+e,0)/n : null, denominator:n },
    coverage: rate(n,total), invalidOutput: rate(rows.filter(r=>r.status==="invalid").length,total),
    apiFailure: rate(rows.filter(r=>r.status==="api_failure").length,total),
    confusion: { rows:"professor score 0..4", columns:"AI score 0..4", denominator:n, matrix:confusion },
  };
}
export function summarizeMetrics(rows: Outcome[]) {
  return { overall: metrics(rows), perQuestion: Object.fromEntries([...new Set(rows.map(r=>r.questionId))].sort().map(id=>[id,metrics(rows.filter(r=>r.questionId===id))])) };
}
