import type {
  RenovationCategory,
  RenovationEstimate,
  RenovationEstimateInput,
  RepairBreakdown,
  RepairCostItem,
  VisionFinding,
} from './contracts.js';
import { clamp, roundCurrency } from '../valuation/math.js';

const REQUIRED_VIEWS = new Set([
  'front_exterior',
  'rear_exterior',
  'roof',
  'kitchen',
  'bathroom',
  'interior',
  'foundation',
  'mechanical',
]);
const HIGH_RISK = new Set<RenovationCategory>([
  'foundation',
  'mold',
  'water_damage',
  'structural_concerns',
  'electrical',
]);

function validateCost(item: RepairCostItem): void {
  if (
    !Number.isFinite(item.lowUnitCost) ||
    !Number.isFinite(item.baseUnitCost) ||
    !Number.isFinite(item.highUnitCost) ||
    item.lowUnitCost < 0 ||
    item.lowUnitCost > item.baseUnitCost ||
    item.baseUnitCost > item.highUnitCost
  ) {
    throw new Error(`Invalid cost range for ${item.category}`);
  }
}

function units(item: RepairCostItem, finding: VisionFinding, sqft: number): number {
  if (item.basis === 'sqft') return sqft;
  if (item.basis === 'quantity') return finding.quantity;
  return 1;
}

export function estimateRenovationCost(input: RenovationEstimateInput): RenovationEstimate {
  if (!Number.isFinite(input.livingAreaSqft) || input.livingAreaSqft <= 0) {
    throw new Error('livingAreaSqft must be positive and finite');
  }
  if (input.images.length < 1 || input.images.length > 100) {
    throw new Error('between one and 100 image results are required');
  }
  if (input.catalog.stateCode !== input.stateCode) {
    throw new Error('cost catalog jurisdiction does not match the property');
  }
  const costByCategory = new Map(
    input.catalog.items.map((item) => {
      validateCost(item);
      return [item.category, item] as const;
    }),
  );
  if (costByCategory.size !== input.catalog.items.length) {
    throw new Error('cost catalog categories must be unique');
  }

  const grouped = new Map<string, VisionFinding[]>();
  for (const image of input.images) {
    for (const finding of image.findings) {
      if (!costByCategory.has(finding.category)) {
        throw new Error(`Missing cost catalog item for ${finding.category}`);
      }
      const key = `${finding.category}:${finding.scopeKey}`;
      grouped.set(key, [...(grouped.get(key) ?? []), finding]);
    }
  }

  const categoryRows = new Map<RenovationCategory, Array<RepairBreakdown>>();
  for (const findings of grouped.values()) {
    const representative = [...findings].sort(
      (left, right) => right.severity * right.confidence - left.severity * left.confidence,
    )[0]!;
    const item = costByCategory.get(representative.category)!;
    const combinedConfidence = clamp(
      1 - findings.reduce((remaining, finding) => remaining * (1 - finding.confidence), 1),
    );
    const severityFactor = 0.25 + representative.severity * 1.25;
    const quantity = units(item, representative, input.livingAreaSqft);
    const row: RepairBreakdown = {
      category: representative.category,
      low: roundCurrency(item.lowUnitCost * quantity * severityFactor),
      estimate: roundCurrency(item.baseUnitCost * quantity * severityFactor),
      high: roundCurrency(item.highUnitCost * quantity * severityFactor),
      confidence: combinedConfidence,
      severity: representative.severity,
      evidenceCount: findings.length,
    };
    categoryRows.set(row.category, [...(categoryRows.get(row.category) ?? []), row]);
  }

  const breakdown = [...categoryRows.entries()]
    .map(([category, rows]): RepairBreakdown => ({
      category,
      low: roundCurrency(rows.reduce((sum, row) => sum + row.low, 0)),
      estimate: roundCurrency(rows.reduce((sum, row) => sum + row.estimate, 0)),
      high: roundCurrency(rows.reduce((sum, row) => sum + row.high, 0)),
      confidence:
        rows.reduce((sum, row) => sum + row.confidence * row.estimate, 0) /
        Math.max(
          1,
          rows.reduce((sum, row) => sum + row.estimate, 0),
        ),
      severity: Math.max(...rows.map((row) => row.severity)),
      evidenceCount: rows.reduce((sum, row) => sum + row.evidenceCount, 0),
    }))
    .sort((left, right) => right.estimate - left.estimate);

  const views = new Set(input.images.map((image) => image.view));
  const viewCoverage = clamp(
    [...views].filter((view) => REQUIRED_VIEWS.has(view)).length / REQUIRED_VIEWS.size,
  );
  const quality =
    input.images.reduce((sum, image) => sum + image.qualityScore, 0) / input.images.length;
  const evidenceConfidence =
    breakdown.length === 0
      ? 0
      : breakdown.reduce((sum, row) => sum + row.confidence, 0) / breakdown.length;
  const confidence = clamp(evidenceConfidence * 0.5 + viewCoverage * 0.3 + quality * 0.2);
  const observedEstimate = breakdown.reduce((sum, row) => sum + row.estimate, 0);
  const observedLow = breakdown.reduce((sum, row) => sum + row.low, 0);
  const observedHigh = breakdown.reduce((sum, row) => sum + row.high, 0);
  const unobservedReserve =
    [...costByCategory.values()].reduce(
      (sum, item) => sum + item.baseUnitCost * (item.basis === 'sqft' ? input.livingAreaSqft : 1),
      0,
    ) *
    (1 - viewCoverage) *
    0.25;
  const uncertaintyReserve = (observedEstimate + unobservedReserve) * (1 - confidence) * 0.2;
  const estimate = observedEstimate + unobservedReserve;
  const highRisk = breakdown.filter((row) => HIGH_RISK.has(row.category) && row.severity >= 0.5);
  const reviewReasons = [
    ...(confidence < 0.65 ? ['low_confidence'] : []),
    ...(viewCoverage < 0.5 ? ['insufficient_view_coverage'] : []),
    ...(quality < 0.5 ? ['low_image_quality'] : []),
    ...highRisk.map((row) => `high_risk_${row.category}`),
  ];
  const maximumSeverity = breakdown.length ? Math.max(...breakdown.map((row) => row.severity)) : 0;
  const riskLevel = highRisk.some((row) => row.severity >= 0.8)
    ? 'critical'
    : highRisk.length > 0
      ? 'high'
      : maximumSeverity >= 0.6
        ? 'moderate'
        : 'low';

  return {
    propertyId: input.propertyId,
    estimate: roundCurrency(estimate),
    low: roundCurrency(Math.max(0, observedLow)),
    high: roundCurrency(observedHigh + unobservedReserve + uncertaintyReserve),
    confidence,
    riskLevel,
    humanReviewRequired: reviewReasons.length > 0,
    reviewReasons,
    imageCount: input.images.length,
    viewCoverage,
    breakdown,
    explanation: {
      method: 'scope_deduplicated_regional_cost_catalog',
      catalogVersion: input.catalog.catalogVersion,
      unobservedReserve: roundCurrency(unobservedReserve),
      uncertaintyReserve: roundCurrency(uncertaintyReserve),
      quality,
    },
  };
}
