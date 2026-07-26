const EPSILON = 1e-9;

export function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) throw new Error(`${name} must be finite`);
}

export function assertNonNegative(name: string, value: number): void {
  assertFinite(name, value);
  if (value < 0) throw new Error(`${name} must be non-negative`);
}

export function assertRate(name: string, value: number): void {
  assertFinite(name, value);
  if (value < 0 || value > 1) throw new Error(`${name} must be between 0 and 1`);
}

export function clamp(value: number, minimum = 0, maximum = 1): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function daysBetween(earlier: string, later: string): number {
  const start = Date.parse(earlier);
  const end = Date.parse(later);
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    throw new Error('dates must be valid ISO date values');
  }
  if (start > end) throw new Error('evidence date must not be after the as-of date');
  return (end - start) / 86_400_000;
}

export function ratioSimilarity(left: number | null, right: number | null): number {
  if (left === null || right === null || left <= 0 || right <= 0) return 0.5;
  return Math.min(left, right) / Math.max(left, right);
}

export function differenceSimilarity(
  left: number | null,
  right: number | null,
  tolerance: number,
): number {
  if (left === null || right === null) return 0.5;
  return clamp(1 - Math.abs(left - right) / tolerance);
}

export function weightedMean(values: readonly number[], weights: readonly number[]): number {
  if (values.length === 0 || values.length !== weights.length) {
    throw new Error('weighted values and weights must have equal non-zero length');
  }
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  if (totalWeight <= EPSILON) throw new Error('total weight must be positive');
  return values.reduce((sum, value, index) => sum + value * weights[index]!, 0) / totalWeight;
}

export function weightedStandardDeviation(
  values: readonly number[],
  weights: readonly number[],
  mean: number,
): number {
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  if (totalWeight <= EPSILON) return 0;
  const variance =
    values.reduce((sum, value, index) => sum + weights[index]! * Math.pow(value - mean, 2), 0) /
    totalWeight;
  return Math.sqrt(Math.max(0, variance));
}
