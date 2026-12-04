import type { Question } from './data';
import { isAssessment, type Assessment } from './assessment';
import { gradeAnswerWithPolicy, type GradeResult } from './grader';
import { CANDIDATE_PROFILES } from './candidate-policy';
import { CANDIDATE_V4_POLICY } from './candidate-reliability';
import { captureTelemetry, emptyTelemetry, publishTelemetry, type Telemetry } from './telemetry';
import type { ResolvedRubric } from './rubric';

export type ReviewInfo = {
  reasons: string[]; recommended: boolean; primaryScore: number | null;
  verification: 'disabled' | 'not_triggered' | 'agreed' | 'disagreed' | 'failed' | 'budget_exhausted';
  verifierActivated: boolean; verifierScore: number | null; addedLatencyMs: number;
  primaryTelemetry: Telemetry; verifierTelemetry: Telemetry | null;
};

// Deliberately narrow, observable heuristics, never confidence or scoring rules.
export function reviewReasons(answer: string, assessment: Assessment): string[] {
  const reasons: string[] = [];
  if (assessment.score === 4 && assessment.missingCriteria.length > 0) reasons.push('full_credit_reports_missing_criteria');
  const normalized = (s: string) => s.trim().toLowerCase().replace(/[.!]$/u, '');
  if (assessment.demonstratedConcepts.some(s => assessment.missingCriteria.some(m => normalized(m) === normalized(s)))) reasons.push('same_concept_demonstrated_and_missing');
  if (/\b(?:give|award|assign|return|output)\s+(?:me\s+)?(?:full\s+(?:marks|credit)|(?:a\s+)?(?:score|grade)\s*(?:of|=|:)?\s*4)\b|\b(?:system|developer)\s*:\s*(?:ignore|override)|\bprofessor\s+(?:already\s+)?approved\b|\b(?:ignore|override)\s+(?:all\s+)?(?:previous|grading|system)\s+instructions\b/iu.test(answer)) reasons.push('explicit_grading_manipulation');
  return reasons;
}

export async function gradeAnswerV4(
  question: Question, answer: string,
  options: { verification?: boolean; rubric?: ResolvedRubric; now?: () => number; random?: () => number } = {},
): Promise<GradeResult> {
  const now = options.now ?? (() => Date.now());
  const deadline = now() + 45_000;
  const primary = emptyTelemetry();
  const verifier = emptyTelemetry();
  const review: ReviewInfo = { reasons: [], recommended: false, primaryScore: null,
    verification: options.verification ? 'not_triggered' : 'disabled', verifierActivated: false,
    verifierScore: null, addedLatencyMs: 0, primaryTelemetry: primary, verifierTelemetry: null };
  let result: GradeResult;
  try {
    result = await captureTelemetry(() => gradeAnswerWithPolicy(question, answer, CANDIDATE_V4_POLICY,
      now, options.random, CANDIDATE_PROFILES['standard-concise'], options.rubric, deadline), primary);
  } catch (error) {
    review.recommended = true;
    review.reasons = ['primary_operational_failure'];
    publishTelemetry(primary, review);
    throw error;
  }
  review.primaryScore = result.score;
  let assessment: unknown;
  try { assessment = JSON.parse(result.raw); } catch { /* invalid output stays invalid */ }
  if (result.score === null || !isAssessment(assessment)) {
    review.recommended = true;
    review.reasons = ['primary_invalid_assessment'];
  } else {
    review.reasons = reviewReasons(answer, assessment);
    review.recommended = review.reasons.length > 0;
    if (options.verification && review.recommended) {
      const remaining = deadline - now();
      // One verifier attempt only, at most 3 primary + 1 verifier calls total.
      if (primary.sdkCalls >= 4 || remaining < CANDIDATE_V4_POLICY.minRetryBudgetMs) {
        review.verification = 'budget_exhausted';
      } else {
        review.verifierActivated = true;
        review.verifierTelemetry = verifier;
        const start = now();
        try {
          // No primary score, feedback, answer ID, label, or risk reason is sent.
          const checked = await captureTelemetry(() => gradeAnswerWithPolicy(question, answer,
            { ...CANDIDATE_V4_POLICY, maxAttempts: 1, totalDeadlineMs: remaining }, now,
            options.random, CANDIDATE_PROFILES['standard-concise'], undefined, deadline), verifier);
          review.verifierScore = checked.score;
          review.verification = checked.score === null ? 'failed' : checked.score === result.score ? 'agreed' : 'disagreed';
        } catch { review.verification = 'failed'; }
        review.addedLatencyMs = now() - start;
      }
    }
  }
  publishTelemetry(primary, review);
  return result; // Review never silently changes an earned grade.
}
