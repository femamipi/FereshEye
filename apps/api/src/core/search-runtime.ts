import {
  CachedPropertySearchGateway,
  FetchOpenSearchTransport,
  OpenSearchPropertyGateway,
  RedisSearchCacheStore,
  SearchCursorCodec,
} from '@eagleeye/search';
import type { ApiConfig } from '../config.js';
import { GatewaySearchService, type SearchService } from './search-service.js';

export interface SearchRuntime {
  service: SearchService;
  initialize(): Promise<void>;
  close(): Promise<void>;
}

export function createSearchRuntime(config: ApiConfig): SearchRuntime | undefined {
  if (!config.SEARCH_ENABLED) return undefined;
  const cache = new RedisSearchCacheStore(config.REDIS_URL!, config.NODE_ENV === 'production');
  const gateway = new OpenSearchPropertyGateway(
    new FetchOpenSearchTransport(
      config.OPENSEARCH_URL!,
      5_000,
      5_000_000,
      config.OPENSEARCH_AWS_REGION,
    ),
    new SearchCursorCodec(config.SEARCH_CURSOR_SECRET!),
  );
  const cached = new CachedPropertySearchGateway(
    gateway,
    cache,
    config.SEARCH_CACHE_TTL_SECONDS,
    config.CLUSTER_CACHE_TTL_SECONDS,
  );
  return {
    service: new GatewaySearchService(cached),
    initialize: async () => undefined,
    close: () => cache.close(),
  };
}
