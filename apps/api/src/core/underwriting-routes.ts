import type { Request, Response, Router } from 'express';
import type {
  UnderwritingScenarioListResponse,
  UnderwritingScenarioResponse,
} from '@eagleeye/shared';
import { auditProtectedOperation } from '../auth/audit.js';
import { getSecurityContext } from '../auth/context.js';
import { requirePermission } from '../auth/permissions.js';
import type { SecurityDependencies } from '../app.js';
import {
  asyncHandler,
  mutationAudit,
  parseRequest,
  propertyIdParamsSchema,
  requireUserId,
} from './http.js';
import {
  createUnderwritingScenarioSchema,
  scenarioIdParamsSchema,
  underwritingListQuerySchema,
  updateUnderwritingScenarioSchema,
  type UnderwritingService,
} from './underwriting-service.js';

export function registerUnderwritingRoutes(
  router: Router,
  security: SecurityDependencies,
  service: UnderwritingService,
): void {
  router.get(
    '/properties/:propertyId/underwriting-scenarios',
    requirePermission('deals:read'),
    auditProtectedOperation(security.auditWriter, {
      action: 'underwriting.list',
      resourceType: 'property',
      resourceId: (request) => request.params.propertyId,
    }),
    asyncHandler(async (request: Request, response: Response<UnderwritingScenarioListResponse>) => {
      const { propertyId } = parseRequest(propertyIdParamsSchema, request.params);
      const parsed = parseRequest(underwritingListQuerySchema, request.query);
      const limit = parsed.limit ?? 25;
      const includeInactive = parsed.includeInactive ?? false;
      const context = getSecurityContext(request)!;
      const scenarios = await service.list(context.tenantId, propertyId, limit, includeInactive);
      response.status(200).json({ data: scenarios, meta: { limit, includeInactive } });
    }),
  );

  router.post(
    '/properties/:propertyId/underwriting-scenarios',
    requirePermission('deals:write'),
    auditProtectedOperation(security.auditWriter, {
      action: 'underwriting.create',
      resourceType: 'underwriting_scenario',
      transactionalSuccess: true,
    }),
    asyncHandler(async (request: Request, response: Response<UnderwritingScenarioResponse>) => {
      const { propertyId } = parseRequest(propertyIdParamsSchema, request.params);
      const input = parseRequest(createUnderwritingScenarioSchema, request.body);
      const item = await service.create(
        propertyId,
        requireUserId(request),
        input,
        mutationAudit(request, 'underwriting.create', 'underwriting_scenario'),
      );
      response
        .status(201)
        .location(`/v1/underwriting-scenarios/${item.scenarioId}`)
        .json({ data: item });
    }),
  );

  router.get(
    '/underwriting-scenarios/:scenarioId',
    requirePermission('deals:read'),
    auditProtectedOperation(security.auditWriter, {
      action: 'underwriting.read',
      resourceType: 'underwriting_scenario',
      resourceId: (request) => request.params.scenarioId,
    }),
    asyncHandler(async (request: Request, response: Response<UnderwritingScenarioResponse>) => {
      const { scenarioId } = parseRequest(scenarioIdParamsSchema, request.params);
      const context = getSecurityContext(request)!;
      response.status(200).json({ data: await service.get(context.tenantId, scenarioId) });
    }),
  );

  router.patch(
    '/underwriting-scenarios/:scenarioId',
    requirePermission('deals:write'),
    auditProtectedOperation(security.auditWriter, {
      action: 'underwriting.update',
      resourceType: 'underwriting_scenario',
      resourceId: (request) => request.params.scenarioId,
      transactionalSuccess: true,
    }),
    asyncHandler(async (request: Request, response: Response<UnderwritingScenarioResponse>) => {
      const { scenarioId } = parseRequest(scenarioIdParamsSchema, request.params);
      const input = parseRequest(updateUnderwritingScenarioSchema, request.body);
      const item = await service.update(
        scenarioId,
        input,
        mutationAudit(request, 'underwriting.update', 'underwriting_scenario', scenarioId),
      );
      response.status(200).json({ data: item });
    }),
  );

  router.delete(
    '/underwriting-scenarios/:scenarioId',
    requirePermission('deals:write'),
    auditProtectedOperation(security.auditWriter, {
      action: 'underwriting.archive',
      resourceType: 'underwriting_scenario',
      resourceId: (request) => request.params.scenarioId,
      transactionalSuccess: true,
    }),
    asyncHandler(async (request: Request, response: Response) => {
      const { scenarioId } = parseRequest(scenarioIdParamsSchema, request.params);
      await service.archive(
        scenarioId,
        mutationAudit(request, 'underwriting.archive', 'underwriting_scenario', scenarioId),
      );
      response.status(204).end();
    }),
  );
}
