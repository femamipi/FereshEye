import { describe, expect, it, vi } from 'vitest';
import type { PropertySearchResult } from './contracts.js';
import {
  CachedPropertySearchGateway,
  RedisSearchCacheEpoch,
  type SearchCacheStore,
} from './cache.js';

const tenantId = '10000000-0000-4000-8000-000000000001';
const result: PropertySearchResult = {
  items: [],
  total: 0,
  totalRelation: 'eq',
  nextCursor: null,
  tookMs: 2,
};

function memoryCache(): SearchCacheStore & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    get: vi.fn(async (key) => values.get(key) ?? null),
    set: vi.fn(async (key, value) => {
      values.set(key, value);
    }),
    increment: vi.fn(async (key) => {
      const next = Number(values.get(key) ?? 0) + 1;
      values.set(key, String(next));
      return next;
    }),
    close: vi.fn(async () => undefined),
  };
}

describe('CachedPropertySearchGateway', () => {
  it('uses tenant-scoped hashed keys and returns validated cached results', async () => {
    const cache = memoryCache();
    const gateway = {
      search: vi.fn().mockResolvedValue(result),
      clusters: vi.fn(),
    };
    const cached = new CachedPropertySearchGateway(gateway, cache);
    const query = { stateCode: 'LA' as const, sort: 'score_desc' as const, limit: 25 };

    await expect(cached.searchForTenant(tenantId, query)).resolves.toEqual(result);
    await expect(cached.searchForTenant(tenantId, query)).resolves.toEqual(result);

    expect(gateway.search).toHaveBeenCalledOnce();
    const storedKey = [...cache.values.keys()].find((key) => key.includes(':properties:'));
    expect(storedKey).toContain(`:${tenantId}:`);
    expect(storedKey).not.toContain('stateCode');
  });

  it('fails open when Redis reads or writes are unavailable', async () => {
    const cache = memoryCache();
    vi.mocked(cache.get).mockRejectedValue(new Error('redis secret endpoint'));
    const gateway = {
      search: vi.fn().mockResolvedValue(result),
      clusters: vi.fn(),
    };

    await expect(
      new CachedPropertySearchGateway(gateway, cache).searchForTenant(tenantId, {
        sort: 'relevance',
        limit: 25,
      }),
    ).resolves.toEqual(result);
  });

  it('advances cache epochs without turning cache failure into index failure', async () => {
    const cache = memoryCache();
    const epoch = new RedisSearchCacheEpoch(cache);
    await epoch.advance();
    expect(cache.values.get('eagleeye:search:epoch')).toBe('1');

    vi.mocked(cache.increment).mockRejectedValue(new Error('unavailable'));
    await expect(epoch.advance()).resolves.toBeUndefined();
  });
});
