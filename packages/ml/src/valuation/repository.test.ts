import { describe, expect, it, vi } from 'vitest';
import { PostgresValuationRepository } from './repository.js';
import type { EstimateResult } from './contracts.js';

describe('PostgresValuationRepository', () => {
  it('maps PostgreSQL numeric and date candidate values safely', async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [
        {
          property_id: 'property-1',
          source_id: 'sale-1',
          event_date: new Date('2026-06-01T00:00:00.000Z'),
          price: '250000.00',
          distance_miles: '1.2500',
          property_type: 'single_family',
          living_area_sqft: 1500,
          bedrooms: '3.00',
          bathrooms: '2.00',
          year_built: 1990,
        },
      ],
    });
    const repository = new PostgresValuationRepository({ query } as never);
    await expect(repository.findSaleCandidates('subject', '2026-07-01')).resolves.toEqual([
      {
        propertyId: 'property-1',
        sourceId: 'sale-1',
        eventDate: '2026-06-01',
        price: 250000,
        distanceMiles: 1.25,
        propertyType: 'single_family',
        livingAreaSqft: 1500,
        bedrooms: 3,
        bathrooms: 2,
        yearBuilt: 1990,
      },
    ]);
  });

  it('serializes ranked comparable evidence through the persistence function', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ valuation_id: 'valuation-1' }] });
    const repository = new PostgresValuationRepository({ query } as never);
    const result: EstimateResult = {
      estimate: 250000,
      low: 225000,
      high: 275000,
      confidence: 0.8,
      comparableCount: 3,
      explanation: { method: 'test' },
      comparables: [1, 2, 3].map((rank) => ({
        propertyId: `property-${rank}`,
        sourceId: `sale-${rank}`,
        eventDate: '2026-06-01',
        sourcePrice: 240000,
        adjustedPrice: 250000,
        similarity: 0.9,
        weight: 0.8,
        grossAdjustment: 10000,
        netAdjustment: 10000,
        distanceMiles: rank,
        ageDays: 30,
        adjustments: { market: 10000 },
      })),
    };

    await expect(
      repository.persistArv(
        'subject',
        null,
        'valuation-1.0.0',
        '2026-07-01',
        result,
        {},
        'arv:subject:20260701',
      ),
    ).resolves.toBe('valuation-1');
    expect(JSON.parse(query.mock.calls[0]![1]![10] as string)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source_id: 'sale-1', rank_order: 1 }),
        expect.objectContaining({ source_id: 'sale-3', rank_order: 3 }),
      ]),
    );
  });

  it('refuses to persist evidence without durable source identifiers', async () => {
    const repository = new PostgresValuationRepository({ query: vi.fn() } as never);
    const result: EstimateResult = {
      estimate: 1,
      low: 1,
      high: 1,
      confidence: 1,
      comparableCount: 1,
      explanation: {},
      comparables: [
        {
          propertyId: 'property-1',
          eventDate: '2026-01-01',
          sourcePrice: 1,
          adjustedPrice: 1,
          similarity: 1,
          weight: 1,
          grossAdjustment: 0,
          netAdjustment: 0,
          distanceMiles: 1,
          ageDays: 1,
          adjustments: {},
        },
      ],
    };
    await expect(
      repository.persistArv('subject', null, '1.0.0', '2026-01-01', result, {}, 'key'),
    ).rejects.toThrow('source identifiers');
  });
});
