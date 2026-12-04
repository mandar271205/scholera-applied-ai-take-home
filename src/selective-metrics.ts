import type { Outcome } from './metrics';
import { estimateCost, estimateObservedCost, type Telemetry, type Pricing } from './telemetry';

export function selectiveMetrics(rows: Array<Outcome & {telemetry: Telemetry}>, model: string, pricing?: Pricing) {
  const ratio = (numerator: number, denominator: number) => ({numerator, denominator, value: denominator ? numerator / denominator : null});
  const valid = rows.filter(r => r.status === 'valid');
  const reviewed = rows.filter(r => r.telemetry.review?.recommended === true);
  const accepted = valid.filter(r => !r.telemetry.review?.recommended);
  const exact = (rs: typeof rows) => rs.filter(r => r.status === 'valid' && r.score === r.professorScore).length;
  const errors = (rs: typeof rows) => rs.filter(r => r.status === 'valid' && r.score !== r.professorScore).length;
  const active = rows.filter(r => r.telemetry.review?.verifierActivated);
  const disagreements = active.filter(r => r.telemetry.review?.verification === 'disagreed').length;
  const completed = active.filter(r => ['agreed','disagreed'].includes(r.telemetry.review!.verification));
  const telemetry = active.map(r => r.telemetry.review!.verifierTelemetry!);
  const modelMatches = (t: Telemetry) => (t.attemptOutcomes ?? []).every(a => a.responseModel === null || a.responseModel.replace(/^google:/,'') === model.replace(/^google:/,''));
  const completeCosts = telemetry.map(t => modelMatches(t) ? estimateCost(t, model, pricing) : null);
  const observedCosts = telemetry.map(t => modelMatches(t) ? estimateObservedCost(t, model, pricing) : null);
  return { selected: rows.length, validCoverage: ratio(valid.length, rows.length), review: ratio(reviewed.length, rows.length),
    automaticallyAccepted: ratio(accepted.length, rows.length), exactAll: ratio(exact(rows), rows.length),
    exactValid: ratio(exact(valid), valid.length), exactAccepted: ratio(exact(accepted), accepted.length),
    reviewedErrors: errors(reviewed), acceptedErrors: errors(accepted),
    severeAcceptedErrors: accepted.filter(r => Math.abs(r.score! - r.professorScore) >= 2).length,
    activation: ratio(active.length, rows.length), disagreement: ratio(disagreements, completed.length),
    verificationFailures: active.length - completed.length,
    addedLatencyMs: rows.reduce((n,r) => n + (r.telemetry.review?.addedLatencyMs ?? 0), 0),
    addedInputTokens: telemetry.reduce((n,t) => n + (t.inputTokens ?? 0), 0),
    addedOutputTokens: telemetry.reduce((n,t) => n + (t.outputTokens ?? 0), 0),
    addedTokenUsageComplete: telemetry.every(t => t.usageCompleteness === 'complete'),
    addedCompleteEstimatedUsd: completeCosts.every(c => c !== null) ? completeCosts.reduce<number>((n,c) => n + c!, 0) : null,
    addedObservedEstimatedUsd: !active.length || observedCosts.some(c => c !== null) ? observedCosts.reduce<number>((n,c) => n + (c ?? 0), 0) : null,
    addedUnknownCostCount: completeCosts.filter(c => c === null).length,
  };
}
