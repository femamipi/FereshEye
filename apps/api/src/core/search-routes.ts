import type { Request, Response, Router } from 'express';
import { clusterQuerySchema, propertySearchQuerySchema } from '@eagleeye/search';
import type { PropertyClusterResponse, PropertySearchResponse } from '@eagleeye/shared';
import { auditProtectedOperation } from '../auth/audit.js';
import { getSecurityContext } from '../auth/context.js';
import { requirePermission } from '../auth/permissions.js';
import type { SecurityDependencies } from '../app.js';
import { asyncHandler, parseRequest } from './http.js';
import type { SearchService } from './search-service.js';

export function registerSearchRoutes(
  router: Router,
  security: SecurityDependencies,
  service: SearchService,
): void {
  router.get(
    '/properties/search',
    requirePermission('properties:read'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.search',
      resourceType: 'property_search',
    }),
    asyncHandler(async (request: Request, response: Response<PropertySearchResponse>) => {
      const query = parseRequest(propertySearchQuerySchema, request.query);
      const context = getSecurityContext(request)!;
      const result = await service.search(context.tenantId, query);
      response.status(200).json({
        data: result.items,
        meta: {
          total: result.total,
          totalRelation: result.totalRelation,
          limit: query.limit,
          nextCursor: result.nextCursor,
          tookMs: result.tookMs,
        },
      });
    }),
  );

  router.get(
    '/map/property-clusters',
    requirePermission('properties:read'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.clusters.read',
      resourceType: 'property_clusters',
    }),
    asyncHandler(async (request: Request, response: Response<PropertyClusterResponse>) => {
      const query = parseRequest(clusterQuerySchema, request.query);
      const context = getSecurityContext(request)!;
      const result = await service.clusters(context.tenantId, query);
      response.status(200).json({ data: result.clusters, meta: { tookMs: result.tookMs } });
    }),
  );
}
