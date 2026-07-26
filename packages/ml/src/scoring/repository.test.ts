import { describe, expect, it, vi } from 'vitest';
import { PostgresScoringRepository } from './repository.js';

describe('PostgresScoringRepository', () => {
  it('persists the complete score atomically and serializes factor lineage as JSON', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ property_score_id: 'score-1' }] });
    const repository = new PostgresScoringRepository({ query } as never);
    await expect(
      repository.persistScore({
        propertyId: 'property-1',
        modelVersionId: null,
        scoreProfileVersionId: 'profile-version-1',
        evidenceAsOf: '2026-07-25T00:00:00.000Z',
        idempotencyKey: 'score:test',
        score: {
          score: 80,
          confidence: 0.9,
          decision: 'pursue',
          categoryScores: {
            location: 80,
            valuation: 80,
            condition: 80,
            distress: 80,
            ownership: 80,
            market: 80,
            rental: 80,
            returns: 80,
            competition: 80,
            hazard: 80,
            property: 80,
            data: 80,
          },
          contributions: [],
          topPositiveFactors: [],
          topNegativeFactors: [],
          missingFactors: [],
          staleFactors: [],
          explanation: {},
        },
        competition: { score: 20, confidence: 0.8, level: 'low', components: {} },
        marketTrend: {
          score: 70,
          confidence: 0.8,
          direction: 'rising',
          annualPriceGrowth: 0.05,
          annualRentGrowth: 0.03,
          priceMomentum: 0.25,
          volatility: 0.02,
          liquidityTrend: 0.1,
        },
      }),
    ).resolves.toBe('score-1');
    expect(query).toHaveBeenCalledOnce();
    expect(JSON.parse(query.mock.calls[0]![1]![7] as string)).toEqual([]);
  });
});
