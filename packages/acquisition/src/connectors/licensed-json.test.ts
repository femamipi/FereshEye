import { describe, expect, it, vi } from 'vitest';
import { SecureHttpClient } from '../http.js';
import { LicensedJsonConnector, type CredentialResolver } from './licensed-json.js';

const license = {
  type: 'licensed_internal_use_only',
  redistributionAllowed: false,
  commercialUseAllowed: true,
};

function context(
  cursor: string | null = null,
  window: { start: string; end: string } | null = null,
) {
  return {
    dataSourceId: '13000000-0000-4000-8000-000000000003',
    checkpoint: cursor ? { streamName: 'listings', cursor: { value: cursor }, version: 3 } : null,
    maxPages: 5,
    maxRecords: 10,
    window,
    signal: new AbortController().signal,
  };
}

describe('licensed JSON connector', () => {
  it('resolves credentials just in time and paginates without exposing the secret', async () => {
    const resolver: CredentialResolver = {
      resolve: vi.fn().mockResolvedValue({ kind: 'bearer', token: 'licensed-secret' }),
    };
    const fetchImplementation = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              records: [
                {
                  listing: { id: 'MLS-1' },
                  modified_at: '2026-07-24T12:00:00Z',
                  price: 175000,
                },
              ],
              next: 'cursor-2',
            },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { records: [], next: null } }), { status: 200 }),
      );
    const http = new SecureHttpClient({
      baseUrl: 'https://licensed.example.com/v1/listings',
      requestTimeoutMs: 1_000,
      maxResponseBytes: 10_000,
      rateLimitPerMinute: 6_000,
      fetchImplementation,
    });
    const connector = new LicensedJsonConnector(
      {
        recordType: 'mls.listing',
        sourceKeyField: 'listing.id',
        observedAtField: 'modified_at',
        recordsPath: 'data.records',
        nextCursorPath: 'data.next',
        pageSize: 100,
        windowStartParameter: 'modified_from',
        windowEndParameter: 'modified_before',
        staticQuery: { market: 'LA' },
      },
      'secrets/eagleeye/mls-feed',
      license,
      resolver,
      http,
    );

    const pages = [];
    for await (const page of connector.read(
      context('cursor-1', {
        start: '2026-07-24T10:00:00.000Z',
        end: '2026-07-24T12:00:00.000Z',
      }),
    )) {
      pages.push(page);
    }

    expect(resolver.resolve).toHaveBeenCalledWith(
      'secrets/eagleeye/mls-feed',
      expect.any(AbortSignal),
    );
    expect(fetchImplementation.mock.calls[0]?.[1]?.headers).toMatchObject({
      authorization: 'Bearer licensed-secret',
    });
    expect(pages[0]?.records[0]).toMatchObject({
      sourceRecordKey: 'MLS-1',
      recordType: 'mls.listing',
      metadata: { credentialReferenceUsed: true },
    });
    expect(JSON.stringify(pages)).not.toContain('licensed-secret');
    expect(pages[0]?.nextCursor).toEqual({ value: 'cursor-2' });
    const firstUrl = new URL(String(fetchImplementation.mock.calls[0]?.[0]));
    expect(firstUrl.searchParams.get('cursor')).toBe('cursor-1');
    expect(firstUrl.searchParams.get('market')).toBe('LA');
    expect(firstUrl.searchParams.get('modified_from')).toBe('2026-07-24T10:00:00.000Z');
    expect(firstUrl.searchParams.get('modified_before')).toBe('2026-07-24T12:00:00.000Z');
    expect(pages[0]?.sourceSnapshotUri).toContain('cursor=%5BREDACTED%5D');
    expect(pages[0]?.records[0]?.sourceUri).not.toContain('cursor-1');
  });

  it('requires commercial licensed terms and validates custom credential headers', async () => {
    const resolver: CredentialResolver = {
      resolve: vi.fn().mockResolvedValue({
        kind: 'header',
        name: 'Host',
        value: 'attacker.example',
      }),
    };
    const fetchImplementation = vi.fn<typeof fetch>();
    const http = new SecureHttpClient({
      baseUrl: 'https://licensed.example.com/v1/listings',
      requestTimeoutMs: 1_000,
      maxResponseBytes: 10_000,
      rateLimitPerMinute: 6_000,
      fetchImplementation,
    });

    expect(
      () =>
        new LicensedJsonConnector(
          {
            recordType: 'mls.listing',
            sourceKeyField: 'id',
          },
          'secret/ref',
          { ...license, commercialUseAllowed: false },
          resolver,
          http,
        ),
    ).toThrow('commercial-use');

    const connector = new LicensedJsonConnector(
      { recordType: 'mls.listing', sourceKeyField: 'id' },
      'secret/ref',
      license,
      resolver,
      http,
    );
    await expect(connector.read(context())[Symbol.asyncIterator]().next()).rejects.toThrow(
      'header is invalid',
    );
    expect(fetchImplementation).not.toHaveBeenCalled();
  });
});
