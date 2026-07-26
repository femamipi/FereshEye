import {
  OpenSearchError,
  type CachedPropertySearchGateway,
  type ClusterQuery,
  type PropertyClusterResult,
  type PropertySearchQuery,
  type PropertySearchResult,
} from '@eagleeye/search';
import { API_ERROR_CODES } from '@eagleeye/shared';
import { ApiError } from '../errors.js';

export interface SearchService {
  search(tenantId: string, query: PropertySearchQuery): Promise<PropertySearchResult>;
  clusters(tenantId: string, query: ClusterQuery): Promise<PropertyClusterResult>;
}

export class GatewaySearchService implements SearchService {
  public constructor(private readonly gateway: CachedPropertySearchGateway) {}

  public async search(tenantId: string, query: PropertySearchQuery): Promise<PropertySearchResult> {
    try {
      return await this.gateway.searchForTenant(tenantId, query);
    } catch (error) {
      throw normalizeSearchError(error);
    }
  }

  public async clusters(tenantId: string, query: ClusterQuery): Promise<PropertyClusterResult> {
    try {
      return await this.gateway.clustersForTenant(tenantId, query);
    } catch (error) {
      throw normalizeSearchError(error);
    }
  }
}

function normalizeSearchError(error: unknown): unknown {
  if (error instanceof OpenSearchError || error instanceof DOMException) {
    return new ApiError(
      503,
      API_ERROR_CODES.SERVICE_UNAVAILABLE,
      'Property search is temporarily unavailable',
    );
  }
  if (error instanceof TypeError && error.message === 'Invalid search cursor') {
    return new ApiError(400, API_ERROR_CODES.VALIDATION_ERROR, 'Invalid search cursor');
  }
  return error;
}
