import { Router, type Request, type Response } from 'express';
import type {
  ListingHistoryResponse,
  OwnerPortfolioResponse,
  OwnerSearchResponse,
  PropertyResponse,
  PropertyTimelineResponse,
  PropertyDistressResponse,
  PropertyLegalResponse,
  ValuationListResponse,
  PropertyScoreResponse,
} from '@eagleeye/shared';
import { auditProtectedOperation } from '../auth/audit.js';
import { getSecurityContext } from '../auth/context.js';
import { authenticatePrincipal } from '../auth/principal.js';
import { requirePermission } from '../auth/permissions.js';
import type { SecurityDependencies } from '../app.js';
import { asyncHandler, mutationAudit, parseRequest, propertyIdParamsSchema } from './http.js';
import {
  createPropertySchema,
  updatePropertySchema,
  type PropertyService,
} from './property-service.js';
import { timelineQuerySchema, type PropertyHistoryService } from './property-history-service.js';
import {
  ownerIdParamsSchema,
  ownerPortfolioQuerySchema,
  ownerSearchQuerySchema,
  type OwnerService,
} from './owner-service.js';
import { listingHistoryQuerySchema, type ListingService } from './listing-service.js';
import { distressQuerySchema, type DistressService } from './distress-service.js';
import { legalQuerySchema, type LegalService } from './legal-service.js';
import type { MediaService } from './media-service.js';
import { registerMediaRoutes } from './media-routes.js';
import { valuationQuerySchema, type ValuationService } from './valuation-service.js';
import type { UnderwritingService } from './underwriting-service.js';
import { registerUnderwritingRoutes } from './underwriting-routes.js';
import type { RiskService } from './risk-service.js';
import { registerRiskRoutes } from './risk-routes.js';
import type { ScoreService } from './score-service.js';
import type { SpatialService } from './spatial-service.js';
import { registerSpatialRoutes } from './spatial-routes.js';
import type { SearchService } from './search-service.js';
import { registerSearchRoutes } from './search-routes.js';
import type { WorkflowService } from './workflow-service.js';
import { registerWorkflowRoutes } from './workflow-routes.js';
import type { ReportService } from './report-service.js';
import { registerReportRoutes } from './report-routes.js';

export interface CoreApiDependencies {
  propertyService: PropertyService;
  propertyHistoryService: PropertyHistoryService;
  ownerService: OwnerService;
  listingService: ListingService;
  distressService: DistressService;
  legalService: LegalService;
  mediaService: MediaService;
  valuationService: ValuationService;
  underwritingService: UnderwritingService;
  riskService: RiskService;
  scoreService: ScoreService;
  spatialService: SpatialService;
  searchService?: SearchService;
  workflowService: WorkflowService;
  reportService?: ReportService;
}

export function createCoreRouter(
  security: SecurityDependencies,
  core: CoreApiDependencies,
): Router {
  const router = Router();
  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('Pragma', 'no-cache');
    next();
  });
  router.use(authenticatePrincipal(security));
  registerMediaRoutes(router, security, core.mediaService);
  registerUnderwritingRoutes(router, security, core.underwritingService);
  registerRiskRoutes(router, security, core.riskService);
  registerSpatialRoutes(router, security, core.spatialService);
  registerWorkflowRoutes(router, security, core.workflowService);
  if (core.reportService) registerReportRoutes(router, security, core.reportService);
  if (core.searchService) registerSearchRoutes(router, security, core.searchService);

  router.get(
    '/properties/:propertyId/scores/latest',
    requirePermission('properties:read'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.score.read',
      resourceType: 'property',
      resourceId: (request) => request.params.propertyId,
    }),
    asyncHandler(async (request: Request, response: Response<PropertyScoreResponse>) => {
      const { propertyId } = parseRequest(propertyIdParamsSchema, request.params);
      const context = getSecurityContext(request)!;
      response
        .status(200)
        .json({ data: await core.scoreService.latest(context.tenantId, propertyId) });
    }),
  );

  router.get(
    '/properties/:propertyId/valuations',
    requirePermission('properties:read'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.valuations.read',
      resourceType: 'property',
      resourceId: (request) => request.params.propertyId,
    }),
    asyncHandler(async (request: Request, response: Response<ValuationListResponse>) => {
      const { propertyId } = parseRequest(propertyIdParamsSchema, request.params);
      const parsed = parseRequest(valuationQuerySchema, request.query);
      const limit = parsed.limit ?? 25;
      const context = getSecurityContext(request)!;
      const valuations = await core.valuationService.list(context.tenantId, propertyId, limit);
      response.status(200).json({ data: valuations, meta: { limit } });
    }),
  );

  router.post(
    '/properties',
    requirePermission('properties:review'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.create',
      resourceType: 'property',
      transactionalSuccess: true,
    }),
    asyncHandler(async (request: Request, response: Response<PropertyResponse>) => {
      const input = parseRequest(createPropertySchema, request.body);
      const property = await core.propertyService.create(
        input,
        mutationAudit(request, 'property.create', 'property'),
      );
      response
        .status(201)
        .location(`/v1/properties/${property.propertyId}`)
        .json({ data: property });
    }),
  );

  router.get(
    '/owners',
    requirePermission('properties:read'),
    auditProtectedOperation(security.auditWriter, {
      action: 'owner.search',
      resourceType: 'owner',
      complianceRelevant: true,
    }),
    asyncHandler(async (request: Request, response: Response<OwnerSearchResponse>) => {
      const parsed = parseRequest(ownerSearchQuerySchema, request.query);
      const limit = parsed.limit ?? 25;
      const context = getSecurityContext(request)!;
      const owners = await core.ownerService.search(context.tenantId, parsed.query, limit);
      response.status(200).json({ data: owners, meta: { query: parsed.query, limit } });
    }),
  );

  router.get(
    '/owners/:ownerId/properties',
    requirePermission('properties:read'),
    auditProtectedOperation(security.auditWriter, {
      action: 'owner.portfolio.read',
      resourceType: 'owner',
      resourceId: (request) => request.params.ownerId,
      complianceRelevant: true,
    }),
    asyncHandler(async (request: Request, response: Response<OwnerPortfolioResponse>) => {
      const { ownerId } = parseRequest(ownerIdParamsSchema, request.params);
      const { limit, cursor } = parseRequest(ownerPortfolioQuerySchema, request.query);
      const context = getSecurityContext(request)!;
      const portfolio = await core.ownerService.portfolio(context.tenantId, ownerId, limit, cursor);
      response.status(200).json({
        data: portfolio.items,
        meta: { limit, nextCursor: portfolio.nextCursor },
      });
    }),
  );

  router.get(
    '/properties/:propertyId/legal-events',
    requirePermission('properties:read'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.legal.read',
      resourceType: 'property',
      resourceId: (request) => request.params.propertyId,
      complianceRelevant: true,
    }),
    asyncHandler(async (request: Request, response: Response<PropertyLegalResponse>) => {
      const { propertyId } = parseRequest(propertyIdParamsSchema, request.params);
      const parsed = parseRequest(legalQuerySchema, request.query);
      const limit = parsed.limit ?? 100;
      const context = getSecurityContext(request)!;
      const legal = await core.legalService.get(context.tenantId, propertyId, limit);
      response.status(200).json({ data: legal, meta: { limit } });
    }),
  );

  router.get(
    '/properties/:propertyId/distress',
    requirePermission('properties:read'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.distress.read',
      resourceType: 'property',
      resourceId: (request) => request.params.propertyId,
    }),
    asyncHandler(async (request: Request, response: Response<PropertyDistressResponse>) => {
      const { propertyId } = parseRequest(propertyIdParamsSchema, request.params);
      const parsed = parseRequest(distressQuerySchema, request.query);
      const limit = parsed.limit ?? 100;
      const context = getSecurityContext(request)!;
      const distress = await core.distressService.get(context.tenantId, propertyId, limit);
      response.status(200).json({ data: distress, meta: { limit } });
    }),
  );

  router.get(
    '/properties/:propertyId/listings',
    requirePermission('properties:read'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.listings.read',
      resourceType: 'property',
      resourceId: (request) => request.params.propertyId,
    }),
    asyncHandler(async (request: Request, response: Response<ListingHistoryResponse>) => {
      const { propertyId } = parseRequest(propertyIdParamsSchema, request.params);
      const parsed = parseRequest(listingHistoryQuerySchema, request.query);
      const limit = parsed.limit ?? 100;
      const context = getSecurityContext(request)!;
      const history = await core.listingService.history(context.tenantId, propertyId, limit);
      response.status(200).json({ data: history, meta: { limit } });
    }),
  );

  router.get(
    '/properties/:propertyId/history',
    requirePermission('properties:read'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.history.read',
      resourceType: 'property',
      resourceId: (request) => request.params.propertyId,
    }),
    asyncHandler(async (request: Request, response: Response<PropertyTimelineResponse>) => {
      const { propertyId } = parseRequest(propertyIdParamsSchema, request.params);
      const { limit: requestedLimit } = parseRequest(timelineQuerySchema, request.query);
      const limit = requestedLimit ?? 100;
      const context = getSecurityContext(request)!;
      const events = await core.propertyHistoryService.getTimeline(
        context.tenantId,
        propertyId,
        limit,
      );
      response.status(200).json({ data: events, meta: { limit } });
    }),
  );

  router.get(
    '/properties/:propertyId',
    requirePermission('properties:read'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.read',
      resourceType: 'property',
      resourceId: (request) => request.params.propertyId,
    }),
    asyncHandler(async (request: Request, response: Response<PropertyResponse>) => {
      const { propertyId } = parseRequest(propertyIdParamsSchema, request.params);
      const context = getSecurityContext(request)!;
      const property = await core.propertyService.get(context.tenantId, propertyId);
      response.status(200).json({ data: property });
    }),
  );

  router.patch(
    '/properties/:propertyId',
    requirePermission('properties:review'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.update',
      resourceType: 'property',
      resourceId: (request) => request.params.propertyId,
      transactionalSuccess: true,
    }),
    asyncHandler(async (request: Request, response: Response<PropertyResponse>) => {
      const { propertyId } = parseRequest(propertyIdParamsSchema, request.params);
      const input = parseRequest(updatePropertySchema, request.body);
      const property = await core.propertyService.update(
        propertyId,
        input,
        mutationAudit(request, 'property.update', 'property', propertyId),
      );
      response.status(200).json({ data: property });
    }),
  );

  router.delete(
    '/properties/:propertyId',
    requirePermission('properties:review'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.archive',
      resourceType: 'property',
      resourceId: (request) => request.params.propertyId,
      transactionalSuccess: true,
    }),
    asyncHandler(async (request: Request, response: Response) => {
      const { propertyId } = parseRequest(propertyIdParamsSchema, request.params);
      await core.propertyService.archive(
        propertyId,
        mutationAudit(request, 'property.archive', 'property', propertyId),
      );
      response.status(204).end();
    }),
  );

  return router;
}
