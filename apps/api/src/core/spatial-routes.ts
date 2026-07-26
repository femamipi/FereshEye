import type { Request, Response, Router } from 'express';
import type { PropertyMapResponse, PropertySpatialContextResponse } from '@eagleeye/shared';
import { auditProtectedOperation } from '../auth/audit.js';
import { getSecurityContext } from '../auth/context.js';
import { requirePermission } from '../auth/permissions.js';
import type { SecurityDependencies } from '../app.js';
import { asyncHandler, parseRequest, propertyIdParamsSchema } from './http.js';
import { viewportQuerySchema, type SpatialService } from './spatial-service.js';

export function registerSpatialRoutes(
  router: Router,
  security: SecurityDependencies,
  service: SpatialService,
): void {
  router.get(
    '/properties/:propertyId/spatial-context',
    requirePermission('properties:read'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.spatial_context.read',
      resourceType: 'property',
      resourceId: (request) => request.params.propertyId,
    }),
    asyncHandler(async (request: Request, response: Response<PropertySpatialContextResponse>) => {
      const { propertyId } = parseRequest(propertyIdParamsSchema, request.params);
      const context = getSecurityContext(request)!;
      response.status(200).json({ data: await service.getContext(context.tenantId, propertyId) });
    }),
  );

  router.get(
    '/map/properties',
    requirePermission('properties:read'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.map.read',
      resourceType: 'property_map',
    }),
    asyncHandler(async (request: Request, response: Response<PropertyMapResponse>) => {
      const parsed = parseRequest(viewportQuerySchema, request.query);
      const context = getSecurityContext(request)!;
      const result = await service.listViewport(context.tenantId, parsed);
      response.status(200).json({
        data: { type: 'FeatureCollection', features: result.features },
        meta: { limit: parsed.limit, nextCursor: result.nextCursor },
      });
    }),
  );
}
