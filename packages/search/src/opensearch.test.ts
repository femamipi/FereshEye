import { describe, expect, it, vi } from 'vitest';
import { SearchCursorCodec } from './cursor.js';
import {
  FetchOpenSearchTransport,
  OpenSearchError,
  OpenSearchPropertyGateway,
  propertyIndexMapping,
  type OpenSearchTransport,
} from './opensearch.js';

const document = {
  schemaVersion: 1 as const,
  propertyId: '51000000-0000-4000-8000-000000000001',
  normalizedAddress: '123 Sample St',
  stateCode: 'LA' as const,
  countyName: 'Orleans',
  propertyType: 'single_family',
  lifecycleStage: 'lead',
  dataConfidenceScore: 0.91,
  updatedAt: '2026-07-25T00:00:00.000Z',
};

type RequestFake = (
  method: 'GET' | 'PUT' | 'POST' | 'DELETE',
  path: string,
  body?: unknown,
  contentType?: string,
) => Promise<unknown>;

function transportWith(request: RequestFake): OpenSearchTransport {
  return {
    request: async <T>(
      method: 'GET' | 'PUT' | 'POST' | 'DELETE',
      path: string,
      body?: unknown,
      contentType?: string,
    ): Promise<T> => (await request(method, path, body, contentType)) as T,
  };
}

describe('OpenSearchPropertyGateway', () => {
  const cursor = new SearchCursorCodec('a-production-grade-test-secret-with-32-bytes');

  it('uses a strict bounded index mapping', () => {
    expect(propertyIndexMapping.mappings.dynamic).toBe('strict');
    expect(propertyIndexMapping.settings.index.max_result_window).toBe(1000);
    expect(propertyIndexMapping.mappings.properties.location.type).toBe('geo_point');
  });

  it('creates the versioned index and write alias when absent', async () => {
    const request = vi
      .fn<RequestFake>()
      .mockRejectedValueOnce(new OpenSearchError(404, 'missing'))
      .mockResolvedValueOnce({});
    const gateway = new OpenSearchPropertyGateway(transportWith(request), cursor);

    await expect(gateway.ensureIndex()).resolves.toBe('eagleeye-properties-v1');
    expect(request).toHaveBeenLastCalledWith(
      'PUT',
      '/eagleeye-properties-v1',
      expect.objectContaining({ aliases: { 'eagleeye-properties': { is_write_index: true } } }),
      undefined,
    );
  });

  it('bulk indexes and deletes with external generations', async () => {
    const request = vi.fn<RequestFake>().mockResolvedValue({
      errors: false,
      items: [
        { index: { _id: document.propertyId, status: 201 } },
        { delete: { _id: '52000000-0000-4000-8000-000000000002', status: 200 } },
      ],
    });
    const gateway = new OpenSearchPropertyGateway(transportWith(request), cursor);

    await expect(
      gateway.apply([
        { propertyId: document.propertyId, generation: 3, document },
        {
          propertyId: '52000000-0000-4000-8000-000000000002',
          generation: 4,
          document: null,
        },
      ]),
    ).resolves.toEqual([
      { propertyId: document.propertyId, succeeded: true },
      { propertyId: '52000000-0000-4000-8000-000000000002', succeeded: true },
    ]);
    const body = request.mock.calls[0]?.[2] as string;
    expect(body).toContain('"version_type":"external_gte"');
    expect(body).toContain('"delete"');
  });

  it('uses search_after and returns a signed next cursor', async () => {
    const request = vi.fn<RequestFake>().mockResolvedValue({
      took: 4,
      hits: {
        total: { value: 1, relation: 'eq' },
        hits: [{ _score: 2.1, _source: document, sort: [2.1, document.propertyId] }],
      },
    });
    const gateway = new OpenSearchPropertyGateway(transportWith(request), cursor);

    const result = await gateway.search({
      query: 'Sample',
      sort: 'relevance',
      limit: 1,
    });
    expect(result.items[0]?.property.propertyId).toBe(document.propertyId);
    expect(result.nextCursor).toBeTruthy();
    expect(
      cursor.decode(result.nextCursor!, {
        query: 'Sample',
        sort: 'relevance',
        limit: 1,
        cursor: undefined,
      }),
    ).toEqual([2.1, document.propertyId]);
  });

  it('builds bounded geotile clustering instead of returning raw points', async () => {
    const request = vi.fn<RequestFake>().mockResolvedValue({
      took: 3,
      aggregations: {
        clusters: {
          buckets: [
            {
              key: '6/15/26',
              doc_count: 12,
              center: { location: { lat: 30.1, lon: -90.9 } },
              average_score: { value: 81.2 },
            },
          ],
        },
      },
    });
    const gateway = new OpenSearchPropertyGateway(transportWith(request), cursor);

    await expect(
      gateway.clusters({
        minLatitude: 30,
        maxLatitude: 31,
        minLongitude: -92,
        maxLongitude: -91,
        zoom: 8,
      }),
    ).resolves.toMatchObject({ clusters: [{ propertyCount: 12, averageScore: 81.2 }] });
    const body = request.mock.calls[0]?.[2] as Record<string, unknown>;
    expect(body).toMatchObject({ size: 0 });
  });
});

describe('FetchOpenSearchTransport', () => {
  it('sanitizes network failures as service-unavailable errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('socket secret')));
    const transport = new FetchOpenSearchTransport('http://localhost:9200');
    await expect(transport.request('GET', '/_cluster/health')).rejects.toMatchObject({
      statusCode: 503,
      message: 'OpenSearch request failed',
    });
    vi.unstubAllGlobals();
  });

  it('signs managed OpenSearch requests with the ECS task-role credential chain', async () => {
    vi.stubEnv('AWS_ACCESS_KEY_ID', 'AKIAIOSFODNN7EXAMPLE');
    vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'test-secret-access-key');
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('{"status":"yellow"}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const transport = new FetchOpenSearchTransport(
      'https://search.example.us-east-1.es.amazonaws.com',
      5_000,
      5_000_000,
      'us-east-1',
    );

    await expect(
      transport.request('GET', '/_cluster/health?wait_for_status=yellow'),
    ).resolves.toEqual({ status: 'yellow' });
    const headers = new Headers(fetchMock.mock.calls[0]![1].headers);
    expect(headers.get('authorization')).toContain('AWS4-HMAC-SHA256');
    expect(headers.get('authorization')).toContain('/us-east-1/es/aws4_request');
    expect(headers.get('x-amz-date')).toMatch(/^\d{8}T\d{6}Z$/);
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
});
