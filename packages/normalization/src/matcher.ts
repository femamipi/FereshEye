import type {
  MatchDecision,
  NormalizationProfile,
  NormalizedPropertyRecord,
  PropertyCandidate,
} from './contracts.js';

export function resolvePropertyMatch(
  record: NormalizedPropertyRecord,
  candidates: PropertyCandidate[],
  profile: Pick<NormalizationProfile, 'autoMatchThreshold' | 'reviewThreshold'>,
): MatchDecision {
  const sameCounty = candidates.filter((candidate) => candidate.countyFips === record.countyFips);
  const parcelMatches = record.apn
    ? sameCounty.filter((candidate) => candidate.apn === record.apn)
    : [];
  if (parcelMatches.length === 1) {
    return decision('matched', parcelMatches[0]?.propertyId ?? null, 'parcel_exact', 1, [
      'county_apn_exact',
    ]);
  }
  const addressMatches = sameCounty.filter(
    (candidate) => candidate.normalizedAddress === record.address.normalized,
  );
  if (addressMatches.length === 1) {
    return decision('matched', addressMatches[0]?.propertyId ?? null, 'address_exact', 0.98, [
      'county_address_exact',
    ]);
  }

  const ranked = sameCounty
    .map((candidate) => ({
      candidate,
      score: weightedScore(record, candidate),
    }))
    .sort((left, right) => right.score - left.score);
  const best = ranked[0];
  const runnerUp = ranked[1];
  if (!best || best.score < profile.reviewThreshold) {
    return decision('new', null, 'none', best?.score ?? 0, ['no_candidate_above_review_threshold']);
  }
  const separated = !runnerUp || best.score - runnerUp.score >= 0.05;
  if (best.score >= profile.autoMatchThreshold && separated) {
    return decision('matched', best.candidate.propertyId, 'weighted', best.score, [
      'weighted_threshold',
      'candidate_separation',
    ]);
  }
  return decision('review', best.candidate.propertyId, 'weighted', best.score, [
    separated ? 'below_auto_match_threshold' : 'ambiguous_candidates',
  ]);
}

function weightedScore(record: NormalizedPropertyRecord, candidate: PropertyCandidate): number {
  const address = dice(record.address.normalized, candidate.normalizedAddress);
  const postal =
    record.address.postalCode && candidate.postalCode
      ? record.address.postalCode === candidate.postalCode
        ? 1
        : 0
      : 0.5;
  const streetNumber =
    record.address.streetNumber && candidate.streetNumber
      ? record.address.streetNumber === candidate.streetNumber
        ? 1
        : 0
      : 0.5;
  const parcel = record.apn && candidate.apn ? (record.apn === candidate.apn ? 1 : 0) : 0.5;
  return round(address * 0.55 + parcel * 0.25 + streetNumber * 0.1 + postal * 0.1);
}

function dice(left: string, right: string): number {
  if (left === right) return 1;
  if (left.length < 2 || right.length < 2) return 0;
  const pairs = new Map<string, number>();
  for (let index = 0; index < left.length - 1; index += 1) {
    const pair = left.slice(index, index + 2);
    pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
  }
  let overlap = 0;
  for (let index = 0; index < right.length - 1; index += 1) {
    const pair = right.slice(index, index + 2);
    const count = pairs.get(pair) ?? 0;
    if (count > 0) {
      overlap += 1;
      pairs.set(pair, count - 1);
    }
  }
  return (2 * overlap) / (left.length + right.length - 2);
}

function decision(
  value: MatchDecision['decision'],
  propertyId: string | null,
  method: MatchDecision['method'],
  score: number,
  reasons: string[],
): MatchDecision {
  return { decision: value, propertyId, method, score: round(score), reasons };
}

function round(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
