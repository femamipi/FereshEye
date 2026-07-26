import { describe, expect, it, vi } from 'vitest';
import { ArcGisFeatureServiceConnector } from './arcgis.js';
import { SecureHttpClient } from '../http.js';

const license = {
  type: 'public_record',
  redistributionAllowed: true,
  commercialUseAllowed: true,
};

function context(
  cursor: { offset: number } | null = null,
  window: { start: string; end: string } | null = null,
) {
  return {
    dataSourceId: '13000000-0000-4000-8000-000000000001',
    checkpoint: cursor ? { streamName: 'parcels', cursor, version: 1 } : null,
    maxPages: 5,
    maxRecords: 10,
    window,
    signal: new AbortController().signal,
  };
}

describe('ArcGIS Feature Service connector', () => {
  it('paginates features and emits resumable source records', async () => {
    const fetchImplementation = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            features: [
              {
                attributes: { PARCEL_ID: 'A-1', UPDATED_AT: 1_784_932_800_000 },
                geometry: { x: -90.07, y: 29.95 },
              },
            ],
            exceededTransferLimit: true,
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            features: [{ attributes: { PARCEL_ID: 'A-2', UPDATED_AT: 1_784_932_900_000 } }],
            exceededTransferLimit: false,
          }),
          { status: 200 },
        ),
      );
    const http = new SecureHttpClient({
      baseUrl: 'https://gis.example.gov/arcgis/rest/services/Parcels/FeatureServer/0/',
      requestTimeoutMs: 1_000,
      maxResponseBytes: 10_000,
      rateLimitPerMinute: 6_000,
      fetchImplementation,
    });
    const connector = new ArcGisFeatureServiceConnector(
      {
        recordType: 'assessor.parcel',
        sourceKeyField: 'PARCEL_ID',
        observedAtField: 'UPDATED_AT',
        pageSize: 1,
        orderByFields: ['PARCEL_ID ASC'],
      },
      license,
      http,
    );

    const pages = [];
    for await (const page of connector.read(context())) {
      pages.push(page);
    }

    expect(pages).toHaveLength(2);
    expect(pages[0]?.records[0]).toMatchObject({
      sourceRecordKey: 'A-1',
      recordType: 'assessor.parcel',
      payload: { geometry: { x: -90.07, y: 29.95 } },
    });
    expect(pages[0]?.nextCursor).toEqual({ offset: 1 });
    expect(pages[1]?.nextCursor).toBeNull();
    const secondUrl = new URL(String(fetchImplementation.mock.calls[1]?.[0]));
    expect(secondUrl.searchParams.get('resultOffset')).toBe('1');
    expect(secondUrl.searchParams.get('orderByFields')).toBe('PARCEL_ID ASC');
  });

  it('adds a half-open incremental window to the approved base predicate', async () => {
    const fetchImplementation = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ features: [] }), { status: 200 }));
    const connector = new ArcGisFeatureServiceConnector(
      {
        recordType: 'assessor.parcel',
        sourceKeyField: 'PARCEL_ID',
        observedAtField: 'UPDATED_AT',
        where: 'ACTIVE = 1',
        orderByFields: ['PARCEL_ID ASC'],
      },
      license,
      new SecureHttpClient({
        baseUrl: 'https://gis.example.gov/layer/',
        requestTimeoutMs: 1_000,
        maxResponseBytes: 10_000,
        rateLimitPerMinute: 6_000,
        fetchImplementation,
      }),
    );

    await connector
      .read(
        context(null, {
          start: '2026-07-24T11:00:00.000Z',
          end: '2026-07-24T12:00:00.000Z',
        }),
      )
      [Symbol.asyncIterator]()
      .next();

    const url = new URL(String(fetchImplementation.mock.calls[0]?.[0]));
    expect(url.searchParams.get('where')).toBe(
      "(ACTIVE = 1) AND (UPDATED_AT >= TIMESTAMP '2026-07-24 11:00:00' AND UPDATED_AT < TIMESTAMP '2026-07-24 12:00:00')",
    );
  });

  it('resumes from a checkpoint and rejects malformed provider envelopes', async () => {
    const fetchImplementation = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ error: { code: 400 } }), { status: 200 }));
    const http = new SecureHttpClient({
      baseUrl: 'https://gis.example.gov/layer/',
      requestTimeoutMs: 1_000,
      maxResponseBytes: 10_000,
      rateLimitPerMinute: 6_000,
      fetchImplementation,
    });
    const connector = new ArcGisFeatureServiceConnector(
      {
        recordType: 'assessor.parcel',
        sourceKeyField: 'PARCEL_ID',
        orderByFields: ['PARCEL_ID ASC'],
      },
      license,
      http,
    );

    await expect(async () => {
      await connector
        .read(context({ offset: 25 }))
        [Symbol.asyncIterator]()
        .next();
    }).rejects.toThrow('error envelope');
    const url = new URL(String(fetchImplementation.mock.calls[0]?.[0]));
    expect(url.searchParams.get('resultOffset')).toBe('25');
  });

  it('rejects non-scalar source keys before they can collide', async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ features: [{ attributes: { PARCEL_ID: { id: 1 } } }] }), {
        status: 200,
      }),
    );
    const connector = new ArcGisFeatureServiceConnector(
      {
        recordType: 'assessor.parcel',
        sourceKeyField: 'PARCEL_ID',
        orderByFields: ['PARCEL_ID ASC'],
      },
      license,
      new SecureHttpClient({
        baseUrl: 'https://gis.example.gov/layer/',
        requestTimeoutMs: 1_000,
        maxResponseBytes: 10_000,
        rateLimitPerMinute: 6_000,
        fetchImplementation,
      }),
    );

    await expect(connector.read(context())[Symbol.asyncIterator]().next()).rejects.toThrow(
      'scalar source key',
    );
  });
});
