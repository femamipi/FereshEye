import { daysBetween } from '../valuation/math.js';
import type {
  FactorObservation,
  NormalizationKind,
  PropertyScoreResult,
  ScoreCategory,
  ScoreFactorDefinition,
  ScoreProfile,
} from './contracts.js';

const categories: readonly ScoreCategory[] = [
  'location',
  'valuation',
  'condition',
  'distress',
  'ownership',
  'market',
  'rental',
  'returns',
  'competition',
  'hazard',
  'property',
  'data',
];

function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function normalize(
  value: number,
  kind: NormalizationKind,
  lowerBound: number,
  upperBound: number,
): number {
  if (!Number.isFinite(value)) throw new Error('factor values must be finite');
  if (upperBound <= lowerBound) throw new Error('factor upper bound must exceed lower bound');
  if (kind === 'binary') return value > 0 ? 1 : 0;
  const linear = clamp((value - lowerBound) / (upperBound - lowerBound));
  if (kind === 'inverse_min_max') return 1 - linear;
  if (kind === 'logistic' || kind === 'inverse_logistic') {
    const midpoint = (lowerBound + upperBound) / 2;
    const scale = (upperBound - lowerBound) / 8;
    const logistic = 1 / (1 + Math.exp(-(value - midpoint) / scale));
    return kind === 'inverse_logistic' ? 1 - logistic : logistic;
  }
  return linear;
}

export function scoreProperty(
  profile: ScoreProfile,
  observations: readonly FactorObservation[],
  asOfDate: string,
): PropertyScoreResult {
  if (profile.factors.length < 100) throw new Error('score profile requires at least 100 factors');
  if (profile.reviewThreshold <= profile.declineThreshold) {
    throw new Error('review threshold must exceed decline threshold');
  }
  const byId = new Map<string, FactorObservation>();
  observations.forEach((observation) => {
    if (byId.has(observation.factorId)) throw new Error(`duplicate factor ${observation.factorId}`);
    if (
      !Number.isFinite(observation.confidence) ||
      observation.confidence < 0 ||
      observation.confidence > 1 ||
      !Number.isInteger(observation.sourceCount) ||
      observation.sourceCount < 0
    ) {
      throw new Error(`invalid observation metadata for ${observation.factorId}`);
    }
    byId.set(observation.factorId, observation);
  });
  const factorIds = new Set(profile.factors.map((factor) => factor.id));
  if (factorIds.size !== profile.factors.length)
    throw new Error('profile factor IDs must be unique');
  const unknown = [...byId.keys()].filter((id) => !factorIds.has(id));
  if (unknown.length) throw new Error(`unknown factor ${unknown[0]}`);

  const contributions = profile.factors.map((factor) => {
    const observation = byId.get(factor.id);
    const missing = !observation || observation.value === null || observation.sourceCount === 0;
    const ageDays = observation ? daysBetween(observation.observedAt, asOfDate) : Infinity;
    const freshness = missing ? 0 : clamp(1 - ageDays / Math.max(1, factor.staleAfterDays * 2));
    const confidence = missing ? 0 : observation.confidence * freshness;
    const normalizedValue = missing
      ? factor.missingValue
      : normalize(observation.value!, factor.normalization, factor.lowerBound, factor.upperBound);
    return {
      factorId: factor.id,
      category: factor.category,
      rawValue: missing ? null : observation.value!,
      normalizedValue,
      effectiveWeight: factor.weight,
      contribution: factor.weight * normalizedValue,
      confidence,
      freshness,
      missing,
    };
  });
  const totalWeight = contributions.reduce((sum, factor) => sum + factor.effectiveWeight, 0);
  if (totalWeight <= 0) throw new Error('score profile must have positive total weight');
  let score =
    (100 * contributions.reduce((sum, factor) => sum + factor.contribution, 0)) / totalWeight;
  const confidence =
    contributions.reduce((sum, factor) => sum + factor.effectiveWeight * factor.confidence, 0) /
    totalWeight;

  const criticalFailure = profile.factors.some((factor) => {
    const contribution = contributions.find((item) => item.factorId === factor.id)!;
    return factor.critical && !contribution.missing && contribution.normalizedValue < 0.2;
  });
  if (criticalFailure) score = Math.min(score, 49);
  score = Math.round(score * 1000) / 1000;

  const categoryScores = Object.fromEntries(
    categories.map((category) => {
      const factors = contributions.filter((factor) => factor.category === category);
      const weight = factors.reduce((sum, factor) => sum + factor.effectiveWeight, 0);
      return [
        category,
        weight === 0
          ? 0
          : Math.round(
              (100000 * factors.reduce((sum, factor) => sum + factor.contribution, 0)) / weight,
            ) / 1000,
      ];
    }),
  ) as Record<ScoreCategory, number>;
  const ranked = [...contributions].sort(
    (left, right) =>
      Math.abs(right.contribution - right.effectiveWeight * 0.5) -
      Math.abs(left.contribution - left.effectiveWeight * 0.5),
  );
  const decision =
    confidence < profile.minimumConfidence || score < profile.reviewThreshold
      ? score < profile.declineThreshold && confidence >= profile.minimumConfidence
        ? 'decline'
        : 'review'
      : 'pursue';
  return {
    score,
    confidence: Math.round(confidence * 10000) / 10000,
    decision,
    categoryScores,
    contributions,
    topPositiveFactors: ranked.filter((factor) => factor.normalizedValue >= 0.5).slice(0, 10),
    topNegativeFactors: ranked.filter((factor) => factor.normalizedValue < 0.5).slice(0, 10),
    missingFactors: contributions
      .filter((factor) => factor.missing)
      .map((factor) => factor.factorId),
    staleFactors: contributions
      .filter((factor) => !factor.missing && factor.freshness < 0.5)
      .map((factor) => factor.factorId),
    explanation: {
      formula: '100 * sum(weight * normalized_value) / sum(weight)',
      confidenceFormula: 'sum(weight * source_confidence * freshness) / sum(weight)',
      profileId: profile.profileId,
      profileVersion: profile.version,
      criticalCapApplied: criticalFailure,
    },
  };
}

export function createProfile(
  profileId: string,
  strategy: ScoreProfile['strategy'],
  factors: readonly ScoreFactorDefinition[],
): ScoreProfile {
  const multiplier: Partial<Record<ScoreCategory, number>> =
    strategy === 'flip'
      ? { valuation: 1.25, condition: 1.2, returns: 1.25, rental: 0.5 }
      : strategy === 'rental'
        ? { rental: 1.35, returns: 1.2, market: 1.1, distress: 0.7 }
        : {};
  return {
    profileId,
    version: 1,
    strategy,
    factors: factors.map((factor) => ({
      ...factor,
      weight: factor.weight * (multiplier[factor.category] ?? 1),
    })),
    reviewThreshold: 70,
    declineThreshold: 45,
    minimumConfidence: 0.55,
  };
}
