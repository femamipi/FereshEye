import { clamp } from '../valuation/math.js';
import type {
  CompetitionInput,
  CompetitionPrediction,
  MarketTrendPoint,
  MarketTrendPrediction,
  RiskPrediction,
  RiskSignal,
} from './contracts.js';

function finite(name: string, value: number): void {
  if (!Number.isFinite(value)) throw new Error(`${name} must be finite`);
}

function bounded(value: number, minimum: number, maximum: number): number {
  return clamp((value - minimum) / (maximum - minimum));
}

export function predictCompetition(input: CompetitionInput): CompetitionPrediction {
  Object.entries(input).forEach(([name, value]) => finite(name, value));
  if (input.observations < 0 || input.activeListings < 0 || input.pendingListings < 0) {
    throw new Error('competition counts must be non-negative');
  }
  const pendingRatio =
    input.activeListings + input.pendingListings === 0
      ? 0
      : input.pendingListings / (input.activeListings + input.pendingListings);
  const components = {
    pendingPressure: bounded(pendingRatio, 0.05, 0.65),
    velocity: 1 - bounded(input.medianDaysOnMarket, 10, 120),
    pricingPressure: bounded(input.saleToListRatio, 0.85, 1.1),
    investorPressure: bounded(input.investorPurchaseShare, 0.05, 0.6),
    flipDensity: bounded(input.nearbyFlipCount, 0, 30),
    auctionPressure: bounded(input.auctionBidderCount, 0, 25),
    cashPressure: bounded(input.cashBuyerShare, 0.05, 0.75),
  };
  const weights: Record<keyof typeof components, number> = {
    pendingPressure: 0.15,
    velocity: 0.15,
    pricingPressure: 0.15,
    investorPressure: 0.2,
    flipDensity: 0.1,
    auctionPressure: 0.15,
    cashPressure: 0.1,
  };
  const score = Math.round(
    100 *
      Object.entries(components).reduce(
        (sum, [key, value]) => sum + value * weights[key as keyof typeof components],
        0,
      ),
  );
  const confidence = clamp(input.observations / 100);
  return {
    score,
    confidence,
    level: score >= 80 ? 'extreme' : score >= 60 ? 'high' : score >= 35 ? 'moderate' : 'low',
    components,
  };
}

function annualGrowth(first: number, last: number, months: number): number {
  if (first <= 0 || last <= 0 || months <= 0) return 0;
  return Math.pow(last / first, 12 / months) - 1;
}

function volatility(values: number[]): number {
  if (values.length < 3) return 1;
  const changes = values.slice(1).map((value, index) => value / values[index]! - 1);
  const mean = changes.reduce((sum, value) => sum + value, 0) / changes.length;
  return Math.sqrt(
    changes.reduce((sum, value) => sum + Math.pow(value - mean, 2), 0) / changes.length,
  );
}

export function predictMarketTrend(
  points: readonly MarketTrendPoint[],
  asOfDate: string,
): MarketTrendPrediction {
  if (points.length < 6 || points.length > 60) throw new Error('market trend requires 6-60 points');
  const asOf = Date.parse(asOfDate);
  if (!Number.isFinite(asOf)) throw new Error('as-of date must be valid');
  const sorted = [...points].sort(
    (left, right) => Date.parse(left.period) - Date.parse(right.period),
  );
  sorted.forEach((point, index) => {
    const timestamp = Date.parse(point.period);
    if (!Number.isFinite(timestamp) || timestamp > asOf) {
      throw new Error('market evidence must be valid and not after the as-of date');
    }
    if (index > 0 && point.period === sorted[index - 1]!.period) {
      throw new Error('market periods must be unique');
    }
    Object.entries(point)
      .filter(([name]) => name !== 'period')
      .forEach(([name, value]) => {
        finite(name, value as number);
        if ((value as number) < 0) throw new Error('market values must be non-negative');
      });
  });
  const first = sorted[0]!;
  const last = sorted.at(-1)!;
  const elapsedDays = (Date.parse(last.period) - Date.parse(first.period)) / 86_400_000;
  const months = elapsedDays / 30.4375;
  if (months < 4) throw new Error('market trend must span at least four months');
  for (let index = 1; index < sorted.length; index += 1) {
    const gapDays =
      (Date.parse(sorted[index]!.period) - Date.parse(sorted[index - 1]!.period)) / 86_400_000;
    if (gapDays < 20 || gapDays > 45) {
      throw new Error('market trend points must be monthly without material gaps');
    }
  }
  const annualPriceGrowth = annualGrowth(first.medianSalePrice, last.medianSalePrice, months);
  const annualRentGrowth = annualGrowth(first.medianRent, last.medianRent, months);
  const priceMomentum = clamp(annualPriceGrowth / 0.2, -1, 1);
  const priceVolatility = volatility(sorted.map((point) => point.medianSalePrice));
  const domImprovement = bounded(first.medianDaysOnMarket - last.medianDaysOnMarket, -60, 60);
  const salesGrowth = annualGrowth(first.closedSales, last.closedSales, months);
  const inventoryGrowth = annualGrowth(first.activeListings, last.activeListings, months);
  const liquidityTrend = clamp((domImprovement - 0.5) * 1.2 + salesGrowth - inventoryGrowth, -1, 1);
  const score = Math.round(
    100 *
      clamp(
        0.5 +
          annualPriceGrowth * 1.5 +
          annualRentGrowth +
          liquidityTrend * 0.15 -
          priceVolatility * 0.75,
      ),
  );
  const confidence = clamp((sorted.length / 24) * (1 - clamp(priceVolatility / 0.25)));
  return {
    score,
    confidence,
    direction: score >= 58 ? 'rising' : score < 42 ? 'declining' : 'stable',
    annualPriceGrowth,
    annualRentGrowth,
    priceMomentum,
    volatility: priceVolatility,
    liquidityTrend,
  };
}

export function predictRisk(signals: readonly RiskSignal[]): RiskPrediction {
  if (signals.length === 0) throw new Error('at least one risk signal is required');
  const categoryTotals = new Map<string, { weighted: number; weight: number }>();
  let survival = 1;
  let confidenceWeight = 0;
  let confidenceTotal = 0;
  signals.forEach((signal) => {
    [signal.probability, signal.severity, signal.exposure, signal.confidence].forEach((value) => {
      finite('risk value', value);
      if (value < 0 || value > 1) throw new Error('risk values must be between 0 and 1');
    });
    const impact = signal.probability * signal.severity * signal.exposure;
    survival *= 1 - impact;
    const current = categoryTotals.get(signal.category) ?? { weighted: 0, weight: 0 };
    current.weighted += impact * signal.confidence;
    current.weight += signal.confidence;
    categoryTotals.set(signal.category, current);
    confidenceTotal += signal.confidence * Math.max(impact, 0.1);
    confidenceWeight += Math.max(impact, 0.1);
  });
  const score = Math.round(100 * (1 - survival));
  const categoryScores = Object.fromEntries(
    [...categoryTotals].map(([category, total]) => [
      category,
      Math.round(100 * (total.weight === 0 ? 0 : total.weighted / total.weight)),
    ]),
  );
  return {
    score,
    confidence: clamp(confidenceTotal / confidenceWeight),
    level: score >= 80 ? 'critical' : score >= 60 ? 'high' : score >= 30 ? 'moderate' : 'low',
    categoryScores,
    dominantRisks: [...signals]
      .sort(
        (left, right) =>
          right.probability * right.severity * right.exposure -
          left.probability * left.severity * left.exposure,
      )
      .slice(0, 10),
  };
}
