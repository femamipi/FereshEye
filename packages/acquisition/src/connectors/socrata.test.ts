import { describe, expect, it, vi } from 'vitest';
import { SecureHttpClient } from '../http.js';
import { SocrataConnector } from './socrata.js';

const license = {
  type: 'public_record',
  redistributionAllowed: true,
  commercialUseAllowed: true,
};

function context(offset = 0, window: { start: string; end: string } | null = null) {
  return {
    dataSourceId: '13000000-0000-4000-8000-000000000002',
    checkpoint: offset > 0 ? { streamName: 'violations', cursor: { offset }, version: 2 } : null,
    maxPages: 5,
    maxRecords: 10,
    window,
    signal: new AbortController().signal,
  };
}

describe('Socrata connector', () => {
  it('uses stable bounded pagination and maps public records', async () => {
    const fetchImplementation = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            { violation_id: 'V-1', updated_at: '2026-07-24T10:00:00Z', status: 'open' },
          ]),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response('[]', { status: 200 }));
    const http = new SecureHttpClient({
      baseUrl: 'https://data.example.gov/resource/abcd-1234.json',
      requestTimeoutMs: 1_000,
      maxResponseBytes: 10_000,
      rateLimitPerMinute: 6_000,
      fetchImplementation,
    });
    const connector = new SocrataConnector(
      {
        recordType: 'code.violation',
        sourceKeyField: 'violation_id',
        observedAtField: 'updated_at',
        pageSize: 1,
        order: 'violation_id ASC',
        select: 'violation_id,updated_at,status',
        where: "status = 'open'",
      },
      license,
      http,
    );

    const pages = [];
    for await (const page of connector.read(
      context(20, {
        start: '2026-07-24T09:00:00.000Z',
        end: '2026-07-24T11:00:00.000Z',
      }),
    )) {
      pages.push(page);
    }

    expect(pages).toHaveLength(2);
    expect(pages[0]?.records[0]).toMatchObject({
      sourceRecordKey: 'V-1',
      recordType: 'code.violation',
      observedAt: '2026-07-24T10:00:00.000Z',
    });
    expect(pages[0]?.nextCursor).toEqual({ offset: 21 });
    const firstUrl = new URL(String(fetchImplementation.mock.calls[0]?.[0]));
    expect(firstUrl.pathname).toBe('/resource/abcd-1234.json');
    expect(firstUrl.searchParams.get('$offset')).toBe('20');
    expect(firstUrl.searchParams.get('$order')).toBe('violation_id ASC');
    expect(firstUrl.searchParams.get('$where')).toBe(
      "(status = 'open') AND (updated_at >= '2026-07-24T09:00:00.000Z' AND updated_at < '2026-07-24T11:00:00.000Z')",
    );
  });

  it('rejects non-array responses and rows without a stable source key', async () => {
    const fetchImplementation = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('{"error":true}', { status: 200 }))
      .mockResolvedValueOnce(new Response('[{"value":1}]', { status: 200 }));
    const http = new SecureHttpClient({
      baseUrl: 'https://data.example.gov/resource/abcd-1234.json',
      requestTimeoutMs: 1_000,
      maxResponseBytes: 10_000,
      rateLimitPerMinute: 6_000,
      fetchImplementation,
    });
    const connector = new SocrataConnector(
      {
        recordType: 'code.violation',
        sourceKeyField: 'violation_id',
        pageSize: 100,
        order: 'violation_id ASC',
      },
      license,
      http,
    );

    await expect(connector.read(context())[Symbol.asyncIterator]().next()).rejects.toThrow('array');
    await expect(connector.read(context())[Symbol.asyncIterator]().next()).rejects.toThrow(
      'source key',
    );
  });

  it('rejects object-valued source keys', async () => {
    const fetchImplementation = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('[{"violation_id":{"nested":1}}]', { status: 200 }));
    const connector = new SocrataConnector(
      {
        recordType: 'code.violation',
        sourceKeyField: 'violation_id',
        order: 'violation_id ASC',
      },
      license,
      new SecureHttpClient({
        baseUrl: 'https://data.example.gov/resource/abcd-1234.json',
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
