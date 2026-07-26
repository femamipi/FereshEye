import type {
  ComparableAdjustmentPolicy,
  ComparableCandidate,
  EstimateResult,
  SubjectProperty,
} from './contracts.js';
import { selectComparableSales } from './comparables.js';
import { clamp, roundCurrency, weightedMean, weightedStandardDeviation } from './math.js';

export function estimateArv(
  subject: SubjectProperty,
  candidates: readonly ComparableCandidate[],
  policy?: ComparableAdjustmentPolicy,
): EstimateResult {
  const comparables = selectComparableSales(subject, candidates, policy);
  if (comparables.length < 3) {
    throw new Error('at least three eligible comparable sales are required');
  }
  const values = comparables.map((comparable) => comparable.adjustedPrice);
  const weights = comparables.map((comparable) => comparable.weight);
  const estimate = weightedMean(values, weights);
  const dispersion = weightedStandardDeviation(values, weights, estimate);
  const averageSimilarity = weightedMean(
    comparables.map((comparable) => comparable.similarity),
    weights,
  );
  const countScore = clamp(comparables.length / 8);
  const dispersionScore = clamp(1 - dispersion / Math.max(estimate * 0.25, 1));
  const completenessScore =
    [subject.livingAreaSqft, subject.bedrooms, subject.bathrooms, subject.yearBuilt].filter(
      (value) => value !== null,
    ).length / 4;
  const confidence = clamp(
    countScore * 0.3 + averageSimilarity * 0.35 + dispersionScore * 0.25 + completenessScore * 0.1,
  );
  const halfWidth = Math.max(dispersion * 1.96, estimate * (0.18 - confidence * 0.1));

  return {
    estimate: roundCurrency(estimate),
    low: roundCurrency(Math.max(0, estimate - halfWidth)),
    high: roundCurrency(estimate + halfWidth),
    confidence,
    comparableCount: comparables.length,
    comparables,
    explanation: {
      method: 'similarity_and_recency_weighted_adjusted_sales',
      averageSimilarity,
      dispersion,
      countScore,
      completenessScore,
    },
  };
}
