import { describe, expect, it, vi } from 'vitest';
import { OpenSearchError } from '@eagleeye/search';
import { GatewaySearchService } from './search-service.js';

describe('GatewaySearchService', () => {
  it('maps OpenSearch outages to a safe 503 response error', async () => {
    const service = new GatewaySearchService({
      searchForTenant: vi.fn().mockRejectedValue(new OpenSearchError(503, 'node secret')),
    } as never);

    await expect(
      service.search('10000000-0000-4000-8000-000000000001', {
        sort: 'relevance',
        limit: 25,
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'SERVICE_UNAVAILABLE',
      message: 'Property search is temporarily unavailable',
    });
  });

  it('maps tampered cursor failures to validation errors', async () => {
    const service = new GatewaySearchService({
      searchForTenant: vi.fn().mockRejectedValue(new TypeError('Invalid search cursor')),
    } as never);

    await expect(
      service.search('10000000-0000-4000-8000-000000000001', {
        sort: 'relevance',
        limit: 25,
        cursor: 'tampered',
      }),
    ).rejects.toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
  });
});
