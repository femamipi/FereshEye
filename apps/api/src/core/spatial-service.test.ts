import { describe, expect, it, vi } from 'vitest';
import type { CoreDatabaseClient, TenantTransactionRunner } from './database.js';
import { PostgresSpatialService, viewportQuerySchema } from './spatial-service.js';

const tenantId = '20000000-0000-4000-8000-000000000001';
const propertyId = '51000000-0000-4000-8000-000000000001';

function harness(rows: unknown[]) {
  const query = vi.fn().mockResolvedValue({ rows, rowCount: rows.length });
  const client = { query, release: vi.fn() } as unknown as CoreDatabaseClient;
  const transactions: TenantTransactionRunner = {
    read: vi.fn(async (_tenantId, work) => work(client)),
    mutate: vi.fn(),
  };
  return { service: new PostgresSpatialService(transactions), query, transactions };
}

describe('spatial service', () => {
  it('validates ordered, bounded viewport dimensions and limits', () => {
    expect(
      viewportQuerySchema.parse({
        minLongitude: '-91',
        minLatitude: '30',
        maxLongitude: '-90',
        maxLatitude: '31',
      }).limit,
    ).toBe(500);
    expect(() =>
      viewportQuerySchema.parse({
        minLongitude: -120,
        minLatitude: 30,
        maxLongitude: -100,
        maxLatitude: 31,
      }),
    ).toThrow();
    expect(() =>
      viewportQuerySchema.parse({
        minLongitude: -91,
        minLatitude: 29,
        maxLongitude: -89.9,
        maxLatitude: 30,
      }),
    ).toThrow(/one degree/);
    expect(() =>
      viewportQuerySchema.parse({
        minLongitude: -90,
        minLatitude: 31,
        maxLongitude: -91,
        maxLatitude: 30,
      }),
    ).toThrow();
  });

  it('reads one entitlement-filtered property spatial context under tenant scope', async () => {
    const item = {
      propertyId,
      coordinate: null,
      neighborhoods: [],
      schools: [],
      crime: null,
      flood: null,
      hazards: [],
      environmentalRisks: [],
    };
    const { service, query, transactions } = harness([{ item }]);

    await expect(service.getContext(tenantId, propertyId)).resolves.toEqual(item);
    expect(transactions.read).toHaveBeenCalledWith(tenantId, expect.any(Function));
    expect(query.mock.calls[0]?.[0]).toContain('app_can_access_data_source');
    expect(query.mock.calls[0]?.[0]).not.toContain('zone.geometry');
  });

  it('uses PostGIS bounds and one extra row for keyset pagination', async () => {
    const feature = {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-90.07, 29.95] },
      properties: {
        propertyId,
        normalizedAddress: '100 Main St',
        stateCode: 'LA',
        propertyType: 'single_family',
        unifiedScore: 82,
      },
    };
    const { service, query } = harness([{ item: feature }, { item: feature }]);

    const result = await service.listViewport(tenantId, {
      minLongitude: -91,
      minLatitude: 29,
      maxLongitude: -90,
      maxLatitude: 30,
      limit: 1,
    });

    expect(result).toEqual({ features: [feature], nextCursor: propertyId });
    expect(query.mock.calls[0]?.[0]).toContain(
      'property.geom && ST_MakeEnvelope($1, $2, $3, $4, 4326)',
    );
    expect(query.mock.calls[0]?.[0]).toContain('property.property_id > $5');
    expect(query.mock.calls[0]?.[1]).toEqual([-91, 29, -90, 30, null, 2]);
  });

  it('returns not found when the property is outside the readable surface', async () => {
    const { service } = harness([]);
    await expect(service.getContext(tenantId, propertyId)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});
