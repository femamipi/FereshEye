import type {
  AdjustedComparable,
  EstimateResult,
  RentalComparable,
  SubjectProperty,
} from './contracts.js';
import {
  clamp,
  daysBetween,
  differenceSimilarity,
  ratioSimilarity,
  roundCurrency,
  weightedMean,
  weightedStandardDeviation,
} from './math.js';

export interface RentalPolicy {
  maxDistanceMiles: number;
  maxAgeDays: number;
  monthlyValuePerSqft: number;
  monthlyValuePerBedroom: number;
  monthlyValuePerBathroom: number;
  maxGrossAdjustmentRatio: number;
}

export const DEFAULT_RENTAL_POLICY: RentalPolicy = {
  maxDistanceMiles: 5,
  maxAgeDays: 365,
  monthlyValuePerSqft: 0.65,
  monthlyValuePerBedroom: 125,
  monthlyValuePerBathroom: 150,
  maxGrossAdjustmentRatio: 0.4,
};

export function estimateMonthlyRent(
  subject: SubjectProperty,
  candidates: readonly RentalComparable[],
  policy: RentalPolicy = DEFAULT_RENTAL_POLICY,
): EstimateResult {
  const comparables = candidates
    .filter(
      (candidate) =>
        candidate.monthlyRent > 0 &&
        candidate.distanceMiles >= 0 &&
        candidate.distanceMiles <= policy.maxDistanceMiles &&
        candidate.propertyType === subject.propertyType,
    )
    .map((candidate): AdjustedComparable | null => {
      const ageDays = daysBetween(candidate.observedAt, subject.asOfDate);
      if (ageDays > policy.maxAgeDays) return null;
      const adjustments = {
        livingArea:
          subject.livingAreaSqft !== null && candidate.livingAreaSqft !== null
            ? (subject.livingAreaSqft - candidate.livingAreaSqft) * policy.monthlyValuePerSqft
            : 0,
        bedrooms:
          subject.bedrooms !== null && candidate.bedrooms !== null
            ? (subject.bedrooms - candidate.bedrooms) * policy.monthlyValuePerBedroom
            : 0,
        bathrooms:
          subject.bathrooms !== null && candidate.bathrooms !== null
            ? (subject.bathrooms - candidate.bathrooms) * policy.monthlyValuePerBathroom
            : 0,
      };
      const netAdjustment = Object.values(adjustments).reduce((sum, value) => sum + value, 0);
      const grossAdjustment = Object.values(adjustments).reduce(
        (sum, value) => sum + Math.abs(value),
        0,
      );
      if (grossAdjustment / candidate.monthlyRent > policy.maxGrossAdjustmentRatio) return null;
      const similarity =
        clamp(1 - candidate.distanceMiles / policy.maxDistanceMiles) * 0.2 +
        Math.exp((-Math.LN2 * ageDays) / 90) * 0.2 +
        ratioSimilarity(subject.livingAreaSqft, candidate.livingAreaSqft) * 0.3 +
        differenceSimilarity(subject.bedrooms, candidate.bedrooms, 4) * 0.15 +
        differenceSimilarity(subject.bathrooms, candidate.bathrooms, 3) * 0.15;
      return {
        propertyId: candidate.propertyId,
        ...(candidate.sourceId === undefined ? {} : { sourceId: candidate.sourceId }),
        eventDate: candidate.observedAt,
        sourcePrice: roundCurrency(candidate.monthlyRent),
        adjustedPrice: roundCurrency(Math.max(0, candidate.monthlyRent + netAdjustment)),
        similarity,
        weight: Math.max(0.0001, similarity * similarity * Math.exp((-Math.LN2 * ageDays) / 180)),
        grossAdjustment: roundCurrency(grossAdjustment),
        netAdjustment: roundCurrency(netAdjustment),
        distanceMiles: candidate.distanceMiles,
        ageDays,
        adjustments,
      };
    })
    .filter((candidate): candidate is AdjustedComparable => candidate !== null)
    .sort((left, right) => right.weight - left.weight)
    .slice(0, 12);

  if (comparables.length < 3) {
    throw new Error('at least three eligible rental comparables are required');
  }
  const values = comparables.map((comparable) => comparable.adjustedPrice);
  const weights = comparables.map((comparable) => comparable.weight);
  const estimate = weightedMean(values, weights);
  const dispersion = weightedStandardDeviation(values, weights, estimate);
  const averageSimilarity = weightedMean(
    comparables.map((comparable) => comparable.similarity),
    weights,
  );
  const confidence = clamp(
    clamp(comparables.length / 8) * 0.35 +
      averageSimilarity * 0.4 +
      clamp(1 - dispersion / Math.max(estimate * 0.2, 1)) * 0.25,
  );
  const halfWidth = Math.max(dispersion * 1.96, estimate * (0.15 - confidence * 0.08));

  return {
    estimate: roundCurrency(estimate),
    low: roundCurrency(Math.max(0, estimate - halfWidth)),
    high: roundCurrency(estimate + halfWidth),
    confidence,
    comparableCount: comparables.length,
    comparables,
    explanation: {
      method: 'similarity_and_recency_weighted_adjusted_rents',
      averageSimilarity,
      dispersion,
    },
  };
}
