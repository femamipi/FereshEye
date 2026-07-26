import { Sha256 } from '@aws-crypto/sha256-js';
import { defaultProvider } from '@aws-sdk/credential-provider-node';
import { HttpRequest } from '@smithy/protocol-http';
import { SignatureV4 } from '@smithy/signature-v4';
import {
  clusterQuerySchema,
  propertySearchDocumentSchema,
  type ClusterQuery,
  type PropertyClusterResult,
  type PropertySearchDocument,
  type PropertySearchQuery,
  type PropertySearchResult,
} from './contracts.js';
import { PROPERTY_SEARCH_INDEX_ALIAS, PROPERTY_SEARCH_SCHEMA_VERSION } from './index-constants.js';
import type { SearchAfterValue, SearchCursorCodec } from './cursor.js';

export interface OpenSearchTransport {
  request<T>(
    method: 'GET' | 'PUT' | 'POST' | 'DELETE',
    path: string,
    body?: unknown,
    contentType?: string,
  ): Promise<T>;
}

export class FetchOpenSearchTransport implements OpenSearchTransport {
  private readonly origin: URL;
  private readonly signer: SignatureV4 | undefined;

  public constructor(
    endpoint: string,
    private readonly timeoutMs = 5_000,
    private readonly maxResponseBytes = 5_000_000,
    awsRegion?: string,
  ) {
    this.origin = new URL(endpoint);
    if (!['http:', 'https:'].includes(this.origin.protocol)) {
      throw new TypeError('OpenSearch endpoint must use HTTP or HTTPS');
    }
    if (
      this.origin.username ||
      this.origin.password ||
      this.origin.search ||
      this.origin.hash ||
      (this.origin.pathname !== '' && this.origin.pathname !== '/')
    ) {
      throw new TypeError('OpenSearch endpoint must be an origin without credentials or path');
    }
    this.signer = awsRegion
      ? new SignatureV4({
          credentials: defaultProvider(),
          region: awsRegion,
          service: 'es',
          sha256: Sha256,
        })
      : undefined;
  }

  public async request<T>(
    method: 'GET' | 'PUT' | 'POST' | 'DELETE',
    path: string,
    body?: unknown,
    contentType = 'application/json',
  ): Promise<T> {
    if (!path.startsWith('/') || path.includes('..')) {
      throw new TypeError('OpenSearch path must be absolute and normalized');
    }
    let response: Response;
    const url = new URL(path, this.origin);
    const serializedBody =
      body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
    let headers: Record<string, string> = body === undefined ? {} : { 'content-type': contentType };
    if (this.signer) {
      const query: Record<string, string | string[]> = {};
      for (const [key, value] of url.searchParams) {
        const current = query[key];
        query[key] =
          current === undefined
            ? value
            : Array.isArray(current)
              ? [...current, value]
              : [current, value];
      }
      const signed = await this.signer.sign(
        new HttpRequest({
          protocol: url.protocol,
          hostname: url.hostname,
          port: url.port ? Number(url.port) : undefined,
          method,
          path: url.pathname,
          query,
          headers: { ...headers, host: url.host },
          body: serializedBody,
        }),
      );
      headers = signed.headers;
    }
    try {
      response = await fetch(url, {
        method,
        headers,
        body: serializedBody,
        signal: AbortSignal.timeout(this.timeoutMs),
        redirect: 'error',
      });
    } catch {
      throw new OpenSearchError(503, 'OpenSearch request failed');
    }
    const contentLength = Number(response.headers.get('content-length') ?? 0);
    if (contentLength > this.maxResponseBytes) {
      throw new Error('OpenSearch response exceeded configured byte limit');
    }
    const text = await response.text();
    if (Buffer.byteLength(text) > this.maxResponseBytes) {
      throw new Error('OpenSearch response exceeded configured byte limit');
    }
    if (!response.ok) {
      throw new OpenSearchError(response.status, sanitizeOpenSearchError(text));
    }
    return (text ? JSON.parse(text) : {}) as T;
  }
}

export class OpenSearchError extends Error {
  public constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'OpenSearchError';
  }
}

function sanitizeOpenSearchError(body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: { type?: string } | string };
    const type = typeof parsed.error === 'string' ? parsed.error : parsed.error?.type;
    return `OpenSearch request failed${type ? `: ${type}` : ''}`;
  } catch {
    return 'OpenSearch request failed';
  }
}

export const propertyIndexMapping = {
  settings: {
    index: {
      number_of_shards: 3,
      number_of_replicas: 1,
      refresh_interval: '5s',
      max_result_window: 1000,
    },
    analysis: {
      normalizer: {
        lowercase_keyword: { type: 'custom', filter: ['lowercase'] },
      },
    },
  },
  mappings: {
    dynamic: 'strict',
    properties: {
      schemaVersion: { type: 'integer' },
      propertyId: { type: 'keyword' },
      normalizedAddress: {
        type: 'text',
        fields: { keyword: { type: 'keyword', ignore_above: 500 } },
      },
      stateCode: { type: 'keyword' },
      countyName: { type: 'keyword', normalizer: 'lowercase_keyword' },
      city: { type: 'keyword', normalizer: 'lowercase_keyword' },
      postalCode: { type: 'keyword' },
      propertyType: { type: 'keyword' },
      bedrooms: { type: 'float' },
      bathrooms: { type: 'float' },
      buildingSqft: { type: 'integer' },
      lotSqft: { type: 'long' },
      location: { type: 'geo_point' },
      lifecycleStage: { type: 'keyword' },
      dataConfidenceScore: { type: 'scaled_float', scaling_factor: 10000 },
      unifiedScore: { type: 'scaled_float', scaling_factor: 1000 },
      riskScore: { type: 'scaled_float', scaling_factor: 1000 },
      marketValue: { type: 'double' },
      arv: { type: 'double' },
      rentEstimate: { type: 'double' },
      updatedAt: { type: 'date' },
    },
  },
} as const;

interface AliasResponse {
  [index: string]: unknown;
}

interface SearchResponse {
  took: number;
  hits: {
    total: { value: number; relation: 'eq' | 'gte' };
    hits: Array<{
      _score: number | null;
      _source: unknown;
      sort?: SearchAfterValue[];
    }>;
  };
}

interface ClusterResponse {
  took: number;
  aggregations: {
    clusters: {
      buckets: Array<{
        key: string;
        doc_count: number;
        center: { location: { lat: number; lon: number } };
        average_score: { value: number | null };
      }>;
    };
  };
}

interface BulkResponse {
  errors: boolean;
  items: Array<
    Record<'index' | 'delete', { _id: string; status: number; error?: { type: string } }>
  >;
}

export interface SearchProjectionOperation {
  propertyId: string;
  generation: number;
  document: PropertySearchDocument | null;
}

export interface SearchProjectionOutcome {
  propertyId: string;
  succeeded: boolean;
  errorCode?: string;
}

export class OpenSearchPropertyGateway {
  public constructor(
    private readonly transport: OpenSearchTransport,
    private readonly cursorCodec?: SearchCursorCodec,
    private readonly alias = PROPERTY_SEARCH_INDEX_ALIAS,
  ) {}

  public async ensureIndex(): Promise<string> {
    try {
      const aliases = await this.transport.request<AliasResponse>(
        'GET',
        `/_alias/${encodeURIComponent(this.alias)}`,
      );
      const existing = Object.keys(aliases);
      if (existing.length !== 1) {
        throw new Error('Property search alias must resolve to exactly one index');
      }
      return existing[0]!;
    } catch (error) {
      if (!(error instanceof OpenSearchError) || error.statusCode !== 404) throw error;
    }

    const indexName = `${this.alias}-v${PROPERTY_SEARCH_SCHEMA_VERSION}`;
    try {
      await this.transport.request('PUT', `/${encodeURIComponent(indexName)}`, {
        ...propertyIndexMapping,
        aliases: { [this.alias]: { is_write_index: true } },
      });
    } catch (error) {
      if (!(error instanceof OpenSearchError) || error.statusCode !== 400) throw error;
      const aliases = await this.transport.request<AliasResponse>(
        'GET',
        `/_alias/${encodeURIComponent(this.alias)}`,
      );
      if (!Object.keys(aliases).length) throw error;
    }
    return indexName;
  }

  public async apply(operations: SearchProjectionOperation[]): Promise<SearchProjectionOutcome[]> {
    if (operations.length < 1 || operations.length > 1000) {
      throw new TypeError('Search projection batch must contain between 1 and 1000 operations');
    }
    const lines: string[] = [];
    for (const operation of operations) {
      const action = operation.document ? 'index' : 'delete';
      lines.push(
        JSON.stringify({
          [action]: {
            _index: this.alias,
            _id: operation.propertyId,
            version: operation.generation,
            version_type: 'external_gte',
          },
        }),
      );
      if (operation.document) {
        lines.push(JSON.stringify(propertySearchDocumentSchema.parse(operation.document)));
      }
    }
    const response = await this.transport.request<BulkResponse>(
      'POST',
      '/_bulk',
      `${lines.join('\n')}\n`,
      'application/x-ndjson',
    );
    return response.items.map((item) => {
      const result = item.index ?? item.delete;
      const succeeded =
        (result.status >= 200 && result.status < 300) ||
        result.status === 409 ||
        (Boolean(item.delete) && result.status === 404);
      return {
        propertyId: result._id,
        succeeded,
        ...(succeeded ? {} : { errorCode: classifyBulkError(result.status, result.error?.type) }),
      };
    });
  }

  public async search(query: PropertySearchQuery): Promise<PropertySearchResult> {
    if (!this.cursorCodec) {
      throw new Error('Search cursor codec is required for property queries');
    }
    const cursorContext = { ...query, cursor: undefined };
    const filters = buildFilters(query);
    const must = query.query
      ? [
          {
            multi_match: {
              query: query.query,
              fields: ['normalizedAddress^4', 'city^2', 'countyName'],
              type: 'best_fields',
              fuzziness: 'AUTO',
              prefix_length: 2,
            },
          },
        ]
      : [{ match_all: {} }];
    const sort = buildSort(query.sort, Boolean(query.query));
    const response = await this.transport.request<SearchResponse>(
      'POST',
      `/${encodeURIComponent(this.alias)}/_search`,
      {
        size: query.limit,
        track_total_hits: 10_000,
        query: { bool: { must, filter: filters } },
        sort,
        ...(query.cursor
          ? { search_after: this.cursorCodec.decode(query.cursor, cursorContext) }
          : {}),
      },
    );
    const hits = response.hits.hits.map((hit) => ({
      property: propertySearchDocumentSchema.parse(hit._source),
      relevance: hit._score,
    }));
    const finalSort = response.hits.hits.at(-1)?.sort;
    return {
      items: hits,
      total: response.hits.total.value,
      totalRelation: response.hits.total.relation,
      nextCursor:
        hits.length === query.limit && finalSort
          ? this.cursorCodec.encode(finalSort, cursorContext)
          : null,
      tookMs: response.took,
    };
  }

  public async clusters(input: ClusterQuery): Promise<PropertyClusterResult> {
    const query = clusterQuerySchema.parse(input);
    const filters = buildFilters({ ...query, limit: 1, sort: 'relevance' });
    const precision = Math.min(12, Math.max(1, query.zoom + 2));
    const response = await this.transport.request<ClusterResponse>(
      'POST',
      `/${encodeURIComponent(this.alias)}/_search`,
      {
        size: 0,
        query: { bool: { filter: filters } },
        aggregations: {
          clusters: {
            geotile_grid: {
              field: 'location',
              precision,
              size: 5000,
              bounds: {
                top_left: { lat: query.maxLatitude, lon: query.minLongitude },
                bottom_right: { lat: query.minLatitude, lon: query.maxLongitude },
              },
            },
            aggregations: {
              center: { geo_centroid: { field: 'location' } },
              average_score: { avg: { field: 'unifiedScore' } },
            },
          },
        },
      },
    );
    return {
      clusters: response.aggregations.clusters.buckets.map((bucket) => ({
        key: bucket.key,
        latitude: bucket.center.location.lat,
        longitude: bucket.center.location.lon,
        propertyCount: bucket.doc_count,
        averageScore: bucket.average_score.value,
      })),
      tookMs: response.took,
    };
  }
}

function classifyBulkError(status: number, type?: string): string {
  if (status === 409) return 'STALE_VERSION';
  if (status === 429) return 'SEARCH_THROTTLED';
  if (status >= 500) return 'SEARCH_UNAVAILABLE';
  if (type === 'mapper_parsing_exception') return 'INVALID_DOCUMENT';
  return 'SEARCH_REJECTED';
}

function range(field: string, gte?: number, lte?: number): unknown[] {
  if (gte === undefined && lte === undefined) return [];
  return [
    {
      range: {
        [field]: { ...(gte === undefined ? {} : { gte }), ...(lte === undefined ? {} : { lte }) },
      },
    },
  ];
}

function buildFilters(query: Partial<PropertySearchQuery> & Partial<ClusterQuery>): unknown[] {
  const filters: unknown[] = [];
  if (query.stateCode) filters.push({ term: { stateCode: query.stateCode } });
  if ('countyName' in query && query.countyName)
    filters.push({ term: { countyName: query.countyName.toLowerCase() } });
  if ('city' in query && query.city) filters.push({ term: { city: query.city.toLowerCase() } });
  if ('postalCode' in query && query.postalCode)
    filters.push({ term: { postalCode: query.postalCode } });
  if ('propertyTypes' in query && query.propertyTypes?.length)
    filters.push({ terms: { propertyType: query.propertyTypes } });
  if ('lifecycleStages' in query && query.lifecycleStages?.length)
    filters.push({ terms: { lifecycleStage: query.lifecycleStages } });
  filters.push(
    ...range(
      'bedrooms',
      'minBedrooms' in query ? query.minBedrooms : undefined,
      'maxBedrooms' in query ? query.maxBedrooms : undefined,
    ),
  );
  filters.push(
    ...range(
      'bathrooms',
      'minBathrooms' in query ? query.minBathrooms : undefined,
      'maxBathrooms' in query ? query.maxBathrooms : undefined,
    ),
  );
  filters.push(
    ...range(
      'buildingSqft',
      'minBuildingSqft' in query ? query.minBuildingSqft : undefined,
      'maxBuildingSqft' in query ? query.maxBuildingSqft : undefined,
    ),
  );
  filters.push(...range('unifiedScore', query.minScore, undefined));
  filters.push(...range('riskScore', undefined, query.maxRisk));
  filters.push(
    ...range(
      'marketValue',
      'minMarketValue' in query ? query.minMarketValue : undefined,
      'maxMarketValue' in query ? query.maxMarketValue : undefined,
    ),
  );
  if (
    query.minLatitude !== undefined &&
    query.maxLatitude !== undefined &&
    query.minLongitude !== undefined &&
    query.maxLongitude !== undefined
  ) {
    filters.push({
      geo_bounding_box: {
        location: {
          top_left: { lat: query.maxLatitude, lon: query.minLongitude },
          bottom_right: { lat: query.minLatitude, lon: query.maxLongitude },
        },
      },
    });
  }
  return filters;
}

function buildSort(
  sort: PropertySearchQuery['sort'],
  hasQuery: boolean,
): Array<Record<string, unknown>> {
  const tieBreaker = { propertyId: { order: 'asc' } };
  switch (sort) {
    case 'score_desc':
      return [{ unifiedScore: { order: 'desc', missing: '_last' } }, tieBreaker];
    case 'risk_asc':
      return [{ riskScore: { order: 'asc', missing: '_last' } }, tieBreaker];
    case 'updated_desc':
      return [{ updatedAt: { order: 'desc' } }, tieBreaker];
    case 'market_value_asc':
      return [{ marketValue: { order: 'asc', missing: '_last' } }, tieBreaker];
    case 'relevance':
      return hasQuery
        ? [{ _score: { order: 'desc' } }, tieBreaker]
        : [{ unifiedScore: { order: 'desc', missing: '_last' } }, tieBreaker];
  }
}
