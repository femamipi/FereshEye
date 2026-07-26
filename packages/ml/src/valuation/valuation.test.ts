import { describe, expect, it } from 'vitest';
import {
  calculateFlipReturns,
  calculateRentalReturns,
  estimateArv,
  estimateMonthlyRent,
  recommendFlipOffer,
} from './index.js';
import type {
  ComparableCandidate,
  EstimateResult,
  RentalComparable,
  SubjectProperty,
} from './contracts.js';

const subject: SubjectProperty = {
  propertyId: 'subject',
  asOfDate: '2026-07-01',
  propertyType: 'single_family',
  livingAreaSqft: 1_500,
  bedrooms: 3,
  bathrooms: 2,
  yearBuilt: 1990,
};

const sales: ComparableCandidate[] = [
  {
    propertyId: 'sale-1',
    sourceId: 'event-1',
    price: 240_000,
    distanceMiles: 0.4,
    eventDate: '2026-06-01',
    livingAreaSqft: 1_480,
    bedrooms: 3,
    bathrooms: 2,
    yearBuilt: 1991,
    propertyType: 'single_family',
  },
  {
    propertyId: 'sale-2',
    sourceId: 'event-2',
    price: 250_000,
    distanceMiles: 0.8,
    eventDate: '2026-04-01',
    livingAreaSqft: 1_550,
    bedrooms: 3,
    bathrooms: 2,
    yearBuilt: 1991,
    propertyType: 'single_family',
  },
  {
    propertyId: 'sale-3',
    sourceId: 'event-3',
    price: 235_000,
    distanceMiles: 1.2,
    eventDate: '2026-02-01',
    livingAreaSqft: 1_450,
    bedrooms: 3,
    bathrooms: 2,
    yearBuilt: 1991,
    propertyType: 'single_family',
  },
  {
    propertyId: 'ineligible-outlier',
    price: 500_000,
    distanceMiles: 2,
    eventDate: '2024-01-01',
    livingAreaSqft: 900,
    bedrooms: 1,
    bathrooms: 1,
    yearBuilt: 1991,
    propertyType: 'single_family',
  },
];

describe('valuation engines', () => {
  it('selects and adjusts eligible sales to estimate ARV with bounded confidence', () => {
    const result = estimateArv(subject, sales);
    expect(result.comparableCount).toBe(3);
    expect(result.estimate).toBeGreaterThan(225_000);
    expect(result.estimate).toBeLessThan(265_000);
    expect(result.low).toBeLessThan(result.estimate);
    expect(result.high).toBeGreaterThan(result.estimate);
    expect(result.confidence).toBeGreaterThan(0);
    expect(result.confidence).toBeLessThanOrEqual(1);
  });

  it('requires at least three eligible comparable sales', () => {
    expect(() => estimateArv(subject, sales.slice(0, 2))).toThrow(
      'at least three eligible comparable sales',
    );
  });

  it('estimates monthly rent from adjusted rental observations', () => {
    const rents: RentalComparable[] = [1_900, 2_000, 1_850].map((monthlyRent, index) => ({
      propertyId: `rental-${index}`,
      sourceId: `listing-${index}`,
      observedAt: `2026-0${6 - index}-01`,
      monthlyRent,
      distanceMiles: index * 0.4,
      propertyType: 'single_family',
      livingAreaSqft: 1_450 + index * 50,
      bedrooms: 3,
      bathrooms: 2,
    }));
    const result = estimateMonthlyRent(subject, rents);
    expect(result.estimate).toBeGreaterThan(1_800);
    expect(result.estimate).toBeLessThan(2_100);
    expect(result.comparableCount).toBe(3);
  });

  it('calculates flip economics without conflating proceeds and basis', () => {
    const result = calculateFlipReturns({
      purchasePrice: 150_000,
      arv: 250_000,
      renovationCost: 30_000,
      acquisitionClosingCost: 5_000,
      dispositionCostRate: 0.08,
      holdingCost: 8_000,
      financingCost: 7_000,
      holdingMonths: 6,
    });
    expect(result.totalCostBasis).toBe(200_000);
    expect(result.netSaleProceeds).toBe(230_000);
    expect(result.expectedProfit).toBe(30_000);
    expect(result.roi).toBe(0.15);
  });

  it('calculates rental NOI, cap rate, cash yield, and DSCR', () => {
    const result = calculateRentalReturns({
      purchasePrice: 200_000,
      monthlyRent: 2_000,
      vacancyRate: 0.05,
      annualOperatingExpenses: 7_800,
      annualDebtService: 10_000,
      cashInvested: 50_000,
    });
    expect(result.netOperatingIncome).toBe(15_000);
    expect(result.capRate).toBe(0.075);
    expect(result.annualCashFlow).toBe(5_000);
    expect(result.cashOnCashReturn).toBe(0.1);
    expect(result.dscr).toBe(1.5);
  });

  it('produces a confidence-aware offer with downside and upside cases', () => {
    const arv: EstimateResult = {
      estimate: 250_000,
      low: 225_000,
      high: 275_000,
      confidence: 0.8,
      comparableCount: 5,
      comparables: [],
      explanation: {},
    };
    const repairs: EstimateResult = {
      estimate: 30_000,
      low: 25_000,
      high: 40_000,
      confidence: 0.7,
      comparableCount: 0,
      comparables: [],
      explanation: {},
    };
    const result = recommendFlipOffer(arv, repairs, {
      targetProfit: 35_000,
      targetRoi: 0.2,
      acquisitionClosingCost: 5_000,
      dispositionCostRate: 0.08,
      holdingCost: 8_000,
      financingCost: 7_000,
      riskBufferRate: 0.03,
      minimumConfidence: 0.65,
    });
    expect(result.maximumAllowableOffer).toBe(141_666.67);
    expect(result.recommendedOffer).toBeLessThan(result.maximumAllowableOffer);
    expect(result.scenarios.downside).toBeLessThan(result.scenarios.upside);
    expect(result.decision).toBe('pursue');
  });

  it('uses the stricter of target profit and target ROI for the offer ceiling', () => {
    const estimate = (value: number): EstimateResult => ({
      estimate: value,
      low: value,
      high: value,
      confidence: 1,
      comparableCount: 3,
      comparables: [],
      explanation: {},
    });
    const result = recommendFlipOffer(estimate(200_000), estimate(50_000), {
      targetProfit: 1,
      targetRoi: 0.5,
      acquisitionClosingCost: 0,
      dispositionCostRate: 0,
      holdingCost: 0,
      financingCost: 0,
      riskBufferRate: 0,
      minimumConfidence: 0,
    });
    expect(result.maximumAllowableOffer).toBe(83_333.33);
    expect(result.explanation.bindingConstraint).toBe('target_roi');
  });

  it('rejects future-dated evidence', () => {
    expect(() =>
      estimateArv(subject, [...sales.slice(0, 2), { ...sales[2]!, eventDate: '2026-08-01' }]),
    ).toThrow('evidence date must not be after');
  });

  it('rejects invalid rates and non-finite finance inputs', () => {
    expect(() =>
      calculateRentalReturns({
        purchasePrice: 1,
        monthlyRent: Number.NaN,
        vacancyRate: 0.05,
        annualOperatingExpenses: 0,
        cashInvested: 1,
      }),
    ).toThrow('monthlyRent must be finite');
    expect(() =>
      calculateFlipReturns({
        purchasePrice: 1,
        arv: 2,
        renovationCost: 0,
        acquisitionClosingCost: 0,
        dispositionCostRate: 1.1,
        holdingCost: 0,
        financingCost: 0,
        holdingMonths: 1,
      }),
    ).toThrow('dispositionCostRate');
  });
});
