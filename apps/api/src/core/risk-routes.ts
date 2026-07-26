import type { Request, Response, Router } from 'express';
import type { RiskAssessmentListResponse, RiskAssessmentResponse } from '@eagleeye/shared';
import { auditProtectedOperation } from '../auth/audit.js';
import { getSecurityContext } from '../auth/context.js';
import { requirePermission } from '../auth/permissions.js';
import type { SecurityDependencies } from '../app.js';
import { asyncHandler, mutationAudit, parseRequest, propertyIdParamsSchema } from './http.js';
import {
  createRiskAssessmentSchema,
  riskAssessmentIdParamsSchema,
  riskListQuerySchema,
  type RiskService,
} from './risk-service.js';

export function registerRiskRoutes(
  router: Router,
  security: SecurityDependencies,
  service: RiskService,
): void {
  router.get(
    '/properties/:propertyId/risk-assessments',
    requirePermission('properties:read'),
    auditProtectedOperation(security.auditWriter, {
      action: 'risk.list',
      resourceType: 'property',
      resourceId: (request) => request.params.propertyId,
    }),
    asyncHandler(async (request: Request, response: Response<RiskAssessmentListResponse>) => {
      const { propertyId } = parseRequest(propertyIdParamsSchema, request.params);
      const parsed = parseRequest(riskListQuerySchema, request.query);
      const limit = parsed.limit ?? 25;
      const context = getSecurityContext(request)!;
      response
        .status(200)
        .json({ data: await service.list(context.tenantId, propertyId, limit), meta: { limit } });
    }),
  );

  router.post(
    '/properties/:propertyId/risk-assessments',
    requirePermission('properties:score'),
    auditProtectedOperation(security.auditWriter, {
      action: 'risk.create',
      resourceType: 'risk_assessment',
      transactionalSuccess: true,
    }),
    asyncHandler(async (request: Request, response: Response<RiskAssessmentResponse>) => {
      const { propertyId } = parseRequest(propertyIdParamsSchema, request.params);
      const input = parseRequest(createRiskAssessmentSchema, request.body);
      const item = await service.create(
        propertyId,
        input,
        mutationAudit(request, 'risk.create', 'risk_assessment'),
      );
      response
        .status(201)
        .location(`/v1/risk-assessments/${item.riskAssessmentId}`)
        .json({ data: item });
    }),
  );

  router.get(
    '/risk-assessments/:riskAssessmentId',
    requirePermission('properties:read'),
    auditProtectedOperation(security.auditWriter, {
      action: 'risk.read',
      resourceType: 'risk_assessment',
      resourceId: (request) => request.params.riskAssessmentId,
    }),
    asyncHandler(async (request: Request, response: Response<RiskAssessmentResponse>) => {
      const { riskAssessmentId } = parseRequest(riskAssessmentIdParamsSchema, request.params);
      const context = getSecurityContext(request)!;
      response.status(200).json({
        data: await service.get(context.tenantId, riskAssessmentId),
      });
    }),
  );
}
