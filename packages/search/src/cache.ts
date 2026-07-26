import { createHash } from 'node:crypto';
import { createClient } from 'redis';
import { z } from 'zod';
import {
  propertySearchDocumentSchema,
  type ClusterQuery,
  type PropertyClusterResult,
  type PropertySearchQuery,
  type PropertySearchResult,
} from './contracts.js';
import type { SearchCacheEpoch } from './indexer.js';
import type { OpenSearchPropertyGateway } from './opensearch.js';

const cacheKeyPartSchema = z.string().regex(/^[A-Za-z0-9:_-]{1,200}$/);

export interface SearchCacheStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  increment(key: string): Promise<number>;
  close(): Promise<void>;
}

interface RedisClientSubset {
  readonly isOpen: boolean;
  connect(): Promise<unknown>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, options: { EX: number }): Promise<unknown>;
  incr(key: string): Promise<number>;
  quit(): Promise<unknown>;
  on(event: 'error', listener: (error: Error) => void): unknown;
}

export class RedisSearchCacheStore implements SearchCacheStore {
  private readonly client: RedisClientSubset;

  public constructor(url: string, requireTls: boolean, client?: RedisClientSubset) {
    const parsed = new URL(url);
    if (!['redis:', 'rediss:'].includes(parsed.protocol)) {
      throw new TypeError('Redis URL must use redis or rediss');
    }
    if (parsed.search || parsed.hash) {
      throw new TypeError('Redis URL must not contain query parameters or a fragment');
    }
    if (requireTls && parsed.protocol !== 'rediss:') {
      throw new TypeError('Redis must use TLS in production');
    }
    this.client =
      client ??
      createClient({
        url,
        socket: {
          connectTimeout: 5_000,
          reconnectStrategy: (retries) =>
            retries > 10 ? false : Math.min(100 * 2 ** retries, 3_000),
        },
      });
    this.client.on('error', () => undefined);
  }

  public async connect(): Promise<void> {
    if (!this.client.isOpen) {
      try {
        await this.client.connect();
      } catch {
        throw new Error('Redis connection failed');
      }
    }
  }

  public async get(key: string): Promise<string | null> {
    cacheKeyPartSchema.parse(key);
    await this.connect();
    try {
      return await this.client.get(key);
    } catch {
      throw new Error('Redis read failed');
    }
  }

  public async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    cacheKeyPartSchema.parse(key);
    if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > 3600) {
      throw new TypeError('Cache TTL must be between 1 and 3600 seconds');
    }
    if (Buffer.byteLength(value) > 2_000_000) {
      throw new TypeError('Cache value exceeds the two-megabyte limit');
    }
    await this.connect();
    try {
      await this.client.set(key, value, { EX: ttlSeconds });
    } catch {
      throw new Error('Redis write failed');
    }
  }

  public async increment(key: string): Promise<number> {
    cacheKeyPartSchema.parse(key);
    await this.connect();
    try {
      return await this.client.incr(key);
    } catch {
      throw new Error('Redis increment failed');
    }
  }

  public async close(): Promise<void> {
    if (this.client.isOpen) await this.client.quit();
  }
}

export class RedisSearchCacheEpoch implements SearchCacheEpoch {
  public constructor(
    private readonly cache: SearchCacheStore,
    private readonly key = 'eagleeye:search:epoch',
  ) {}

  public async advance(): Promise<void> {
    try {
      await this.cache.increment(this.key);
    } catch {
      // Cache invalidation is best effort. Entries also have short, bounded TTLs.
    }
  }
}

export interface PropertySearchGateway {
  search(query: PropertySearchQuery): Promise<PropertySearchResult>;
  clusters(query: ClusterQuery): Promise<PropertyClusterResult>;
}

export class CachedPropertySearchGateway implements PropertySearchGateway {
  public constructor(
    private readonly gateway: Pick<OpenSearchPropertyGateway, 'search' | 'clusters'>,
    private readonly cache: SearchCacheStore,
    private readonly searchTtlSeconds = 30,
    private readonly clusterTtlSeconds = 15,
    private readonly epochKey = 'eagleeye:search:epoch',
  ) {
    for (const ttl of [searchTtlSeconds, clusterTtlSeconds]) {
      if (!Number.isInteger(ttl) || ttl < 1 || ttl > 300) {
        throw new TypeError('Search cache TTL must be between 1 and 300 seconds');
      }
    }
  }

  public async searchForTenant(
    tenantId: string,
    query: PropertySearchQuery,
  ): Promise<PropertySearchResult> {
    return this.cached(
      tenantId,
      'properties',
      query,
      this.searchTtlSeconds,
      () => this.gateway.search(query),
      parseSearchResult,
    );
  }

  public async clustersForTenant(
    tenantId: string,
    query: ClusterQuery,
  ): Promise<PropertyClusterResult> {
    return this.cached(
      tenantId,
      'clusters',
      query,
      this.clusterTtlSeconds,
      () => this.gateway.clusters(query),
      parseClusterResult,
    );
  }

  public async search(query: PropertySearchQuery): Promise<PropertySearchResult> {
    return this.gateway.search(query);
  }

  public async clusters(query: ClusterQuery): Promise<PropertyClusterResult> {
    return this.gateway.clusters(query);
  }

  private async cached<T>(
    tenantId: string,
    namespace: string,
    input: unknown,
    ttlSeconds: number,
    load: () => Promise<T>,
    parse: (value: unknown) => T,
  ): Promise<T> {
    const safeTenantId = z.string().uuid().parse(tenantId);
    let epoch: string;
    try {
      epoch = (await this.cache.get(this.epochKey)) ?? '0';
    } catch {
      return load();
    }
    const digest = createHash('sha256').update(stableStringify(input)).digest('base64url');
    const key = `eagleeye:search:${namespace}:${safeTenantId}:${epoch}:${digest}`;
    try {
      const cached = await this.cache.get(key);
      if (cached !== null) return parse(JSON.parse(cached));
    } catch {
      return load();
    }
    const value = await load();
    try {
      await this.cache.set(key, JSON.stringify(value), ttlSeconds);
    } catch {
      // Search remains available when Redis is degraded.
    }
    return value;
  }
}

const searchResultSchema = z.object({
  items: z.array(
    z.object({
      property: propertySearchDocumentSchema,
      relevance: z.number().nullable(),
    }),
  ),
  total: z.number().int().min(0),
  totalRelation: z.enum(['eq', 'gte']),
  nextCursor: z.string().nullable(),
  tookMs: z.number().min(0),
});

const clusterResultSchema = z.object({
  clusters: z.array(
    z.object({
      key: z.string(),
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      propertyCount: z.number().int().min(0),
      averageScore: z.number().nullable(),
    }),
  ),
  tookMs: z.number().min(0),
});

function parseSearchResult(value: unknown): PropertySearchResult {
  return searchResultSchema.parse(value);
}

function parseClusterResult(value: unknown): PropertyClusterResult {
  return clusterResultSchema.parse(value);
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(',')}}`;
}
