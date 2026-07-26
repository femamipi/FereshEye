import { describe, expect, it } from 'vitest';
import { PROFESSIONAL_FACTOR_CATALOG } from './catalog.js';
import { predictCompetition, predictMarketTrend, predictRisk } from './engines.js';
import { createProfile, scoreProperty } from './scorer.js';

describe('professional scoring catalog', () => {
  it('defines more than 100 unique, bounded, positively weighted factors', () => {
    expect(PROFESSIONAL_FACTOR_CATALOG.length).toBeGreaterThan(100);
    expect(new Set(PROFESSIONAL_FACTOR_CATALOG.map((factor) => factor.id)).size).toBe(
      PROFESSIONAL_FACTOR_CATALOG.length,
    );
    PROFESSIONAL_FACTOR_CATALOG.forEach((factor) => {
      expect(factor.upperBound).toBeGreaterThan(factor.lowerBound);
      expect(factor.weight).toBeGreaterThan(0);
      expect(factor.missingValue).toBeGreaterThanOrEqual(0);
      expect(factor.missingValue).toBeLessThanOrEqual(1);
    });
  });
});

describe('property scoring', () => {
  const profile = createProfile('balanced-v1', 'balanced', PROFESSIONAL_FACTOR_CATALOG);

  it('normalizes factors, preserves lineage, and prevents missing evidence inflating confidence', () => {
    const result = scoreProperty(
      profile,
      [
        {
          factorId: 'arv_discount',
          value: 0.5,
          confidence: 0.9,
          sourceCount: 5,
          observedAt: '2026-07-20',
        },
        {
          factorId: 'flood_risk',
          value: 0,
          confidence: 1,
          sourceCount: 1,
          observedAt: '2026-01-01',
        },
      ],
      '2026-07-25',
    );
    expect(result.contributions).toHaveLength(PROFESSIONAL_FACTOR_CATALOG.length);
    expect(result.missingFactors.length).toBe(PROFESSIONAL_FACTOR_CATALOG.length - 2);
    expect(result.confidence).toBeLessThan(0.1);
    expect(result.decision).toBe('review');
    expect(result.explanation.profileId).toBe('balanced-v1');
  });

  it('caps the investment score when an observed critical factor fails', () => {
    const observations = PROFESSIONAL_FACTOR_CATALOG.map((factor) => ({
      factorId: factor.id,
      value:
        factor.id === 'foundation_condition'
          ? 0
          : factor.normalization.startsWith('inverse')
            ? factor.lowerBound
            : factor.upperBound,
      confidence: 1,
      sourceCount: 2,
      observedAt: '2026-07-25',
    }));
    const result = scoreProperty(profile, observations, '2026-07-25');
    expect(result.score).toBeLessThanOrEqual(49);
    expect(result.explanation.criticalCapApplied).toBe(true);
  });

  it('rejects future evidence and duplicate observations', () => {
    const observation = {
      factorId: 'arv_discount',
      value: 0.2,
      confidence: 1,
      sourceCount: 1,
      observedAt: '2026-08-01',
    };
    expect(() => scoreProperty(profile, [observation], '2026-07-25')).toThrow(
      'evidence date must not be after',
    );
    expect(() =>
      scoreProperty(
        profile,
        [
          { ...observation, observedAt: '2026-07-01' },
          { ...observation, observedAt: '2026-07-01' },
        ],
        '2026-07-25',
      ),
    ).toThrow('duplicate factor');
  });
});

describe('supporting predictions', () => {
  it('predicts competition from market pressure with explicit confidence', () => {
    const prediction = predictCompetition({
      activeListings: 20,
      pendingListings: 30,
      medianDaysOnMarket: 12,
      saleToListRatio: 1.08,
      investorPurchaseShare: 0.55,
      nearbyFlipCount: 25,
      auctionBidderCount: 20,
      cashBuyerShare: 0.65,
      observations: 80,
    });
    expect(prediction.score).toBeGreaterThan(70);
    expect(prediction.confidence).toBe(0.8);
  });

  it('rejects temporal leakage and classifies rising market series', () => {
    const points = Array.from({ length: 12 }, (_, index) => ({
      period: new Date(Date.UTC(2025, index, 1)).toISOString().slice(0, 10),
      medianSalePrice: 200_000 + index * 3_000,
      medianRent: 1_500 + index * 15,
      medianDaysOnMarket: 50 - index,
      activeListings: 100 - index,
      closedSales: 60 + index,
    }));
    expect(predictMarketTrend(points, '2026-01-01').direction).toBe('rising');
    expect(() =>
      predictMarketTrend(
        [...points.slice(0, -1), { ...points.at(-1)!, period: '2027-01-01' }],
        '2026-01-01',
      ),
    ).toThrow('not after');
    expect(() =>
      predictMarketTrend(
        [...points.slice(0, -1), { ...points.at(-1)!, period: '2025-12-25' }],
        '2026-01-01',
      ),
    ).toThrow('monthly');
  });

  it('aggregates independent risks with noisy-or rather than averaging them away', () => {
    const result = predictRisk([
      { category: 'flood', probability: 0.7, severity: 0.9, exposure: 1, confidence: 0.9 },
      { category: 'title', probability: 0.4, severity: 0.8, exposure: 0.8, confidence: 0.8 },
    ]);
    expect(result.score).toBeGreaterThan(70);
    expect(result.dominantRisks[0]?.category).toBe('flood');
  });
});
