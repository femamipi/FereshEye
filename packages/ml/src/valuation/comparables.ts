import type {
  AdjustedComparable,
  ComparableAdjustmentPolicy,
  ComparableCandidate,
  SubjectProperty,
} from './contracts.js';
import {
  clamp,
  daysBetween,
  differenceSimilarity,
  ratioSimilarity,
  roundCurrency,
} from './math.js';

export const DEFAULT_COMPARABLE_POLICY: ComparableAdjustmentPolicy = {
  annualMarketAppreciation: 0.03,
  valuePerSqft: 125,
  valuePerBedroom: 12_500,
  valuePerBathroom: 15_000,
  maxDistanceMiles: 5,
  maxAgeDays: 730,
  maxGrossAdjustmentRatio: 0.4,
};

export function comparableSimilarity(
  subject: SubjectProperty,
  candidate: ComparableCandidate,
  policy: ComparableAdjustmentPolicy = DEFAULT_COMPARABLE_POLICY,
): number {
  const ageDays = daysBetween(candidate.eventDate, subject.asOfDate);
  const typeScore = subject.propertyType === candidate.propertyType ? 1 : 0;
  return clamp(
    typeScore * 0.2 +
      clamp(1 - candidate.distanceMiles / policy.maxDistanceMiles) * 0.17 +
      Math.exp((-Math.LN2 * ageDays) / 180) * 0.18 +
      ratioSimilarity(subject.livingAreaSqft, candidate.livingAreaSqft) * 0.2 +
      differenceSimilarity(subject.bedrooms, candidate.bedrooms, 4) * 0.1 +
      differenceSimilarity(subject.bathrooms, candidate.bathrooms, 3) * 0.1 +
      differenceSimilarity(subject.yearBuilt, candidate.yearBuilt, 50) * 0.05,
  );
}

export function adjustComparable(
  subject: SubjectProperty,
  candidate: ComparableCandidate,
  policy: ComparableAdjustmentPolicy = DEFAULT_COMPARABLE_POLICY,
): AdjustedComparable | null {
  if (
    candidate.price <= 0 ||
    candidate.distanceMiles < 0 ||
    candidate.distanceMiles > policy.maxDistanceMiles
  )
    return null;
  const ageDays = daysBetween(candidate.eventDate, subject.asOfDate);
  if (ageDays > policy.maxAgeDays || candidate.propertyType !== subject.propertyType) return null;

  const adjustments = {
    market: candidate.price * (Math.pow(1 + policy.annualMarketAppreciation, ageDays / 365.25) - 1),
    livingArea:
      subject.livingAreaSqft !== null && candidate.livingAreaSqft !== null
        ? (subject.livingAreaSqft - candidate.livingAreaSqft) * policy.valuePerSqft
        : 0,
    bedrooms:
      subject.bedrooms !== null && candidate.bedrooms !== null
        ? (subject.bedrooms - candidate.bedrooms) * policy.valuePerBedroom
        : 0,
    bathrooms:
      subject.bathrooms !== null && candidate.bathrooms !== null
        ? (subject.bathrooms - candidate.bathrooms) * policy.valuePerBathroom
        : 0,
  };
  const values = Object.values(adjustments);
  const grossAdjustment = values.reduce((sum, value) => sum + Math.abs(value), 0);
  if (grossAdjustment / candidate.price > policy.maxGrossAdjustmentRatio) return null;
  const netAdjustment = values.reduce((sum, value) => sum + value, 0);
  const similarity = comparableSimilarity(subject, candidate, policy);

  return {
    propertyId: candidate.propertyId,
    ...(candidate.sourceId === undefined ? {} : { sourceId: candidate.sourceId }),
    eventDate: candidate.eventDate,
    sourcePrice: roundCurrency(candidate.price),
    adjustedPrice: roundCurrency(Math.max(0, candidate.price + netAdjustment)),
    similarity,
    weight: Math.max(0.0001, similarity * similarity * Math.exp((-Math.LN2 * ageDays) / 365)),
    grossAdjustment: roundCurrency(grossAdjustment),
    netAdjustment: roundCurrency(netAdjustment),
    distanceMiles: candidate.distanceMiles,
    ageDays,
    adjustments: Object.fromEntries(
      Object.entries(adjustments).map(([key, value]) => [key, roundCurrency(value)]),
    ),
  };
}

export function selectComparableSales(
  subject: SubjectProperty,
  candidates: readonly ComparableCandidate[],
  policy: ComparableAdjustmentPolicy = DEFAULT_COMPARABLE_POLICY,
  limit = 12,
): AdjustedComparable[] {
  if (!Number.isInteger(limit) || limit < 3 || limit > 50) {
    throw new Error('comparable limit must be an integer between 3 and 50');
  }
  return candidates
    .map((candidate) => adjustComparable(subject, candidate, policy))
    .filter((candidate): candidate is AdjustedComparable => candidate !== null)
    .sort(
      (left, right) => right.weight - left.weight || right.eventDate.localeCompare(left.eventDate),
    )
    .slice(0, limit);
}
