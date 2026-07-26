import type { Request, Response, Router } from 'express';
import type {
  AcquisitionSummaryResponse,
  DealExportResource,
  OpportunityExportResource,
} from '@eagleeye/shared';
import { auditProtectedOperation } from '../auth/audit.js';
import { getSecurityContext } from '../auth/context.js';
import { requirePermission } from '../auth/permissions.js';
import type { SecurityDependencies } from '../app.js';
import { encodeCsv } from './csv.js';
import { asyncHandler, parseRequest } from './http.js';
import {
  exportQuerySchema,
  opportunityExportQuerySchema,
  type ReportService,
} from './report-service.js';

export function registerReportRoutes(
  router: Router,
  security: SecurityDependencies,
  service: ReportService,
): void {
  router.get(
    '/reports/acquisition-summary',
    requirePermission('deals:read'),
    audited(security, 'report.acquisition_summary.read', 'report'),
    asyncHandler(async (request: Request, response: Response<AcquisitionSummaryResponse>) => {
      const context = getSecurityContext(request)!;
      response.status(200).json({ data: await service.summary(context.tenantId) });
    }),
  );

  router.get(
    '/exports/opportunities.csv',
    requirePermission('data:export'),
    audited(security, 'data.opportunities.export', 'data_export'),
    asyncHandler(async (request: Request, response: Response) => {
      const input = parseRequest(opportunityExportQuerySchema, request.query);
      const context = getSecurityContext(request)!;
      const result = await service.opportunities(context.tenantId, input);
      sendCsv(
        response,
        'eagleeye-opportunities.csv',
        OPPORTUNITY_HEADERS,
        result.items.map(opportunityCsvRow),
        result.nextCursor,
      );
    }),
  );

  router.get(
    '/exports/deals.csv',
    requirePermission('data:export'),
    audited(security, 'data.deals.export', 'data_export'),
    asyncHandler(async (request: Request, response: Response) => {
      const input = parseRequest(exportQuerySchema, request.query);
      const context = getSecurityContext(request)!;
      const result = await service.deals(context.tenantId, input);
      sendCsv(
        response,
        'eagleeye-deals.csv',
        DEAL_HEADERS,
        result.items.map(dealCsvRow),
        result.nextCursor,
      );
    }),
  );
}

const OPPORTUNITY_HEADERS = [
  'lead_id',
  'property_id',
  'address',
  'city',
  'state',
  'postal_code',
  'property_type',
  'lead_status',
  'priority',
  'score',
  'confidence',
  'discovered_at',
  'deal_stage',
  'target_offer_price',
] as const;

const DEAL_HEADERS = [
  'deal_id',
  'lead_id',
  'property_id',
  'address',
  'city',
  'state',
  'deal_stage',
  'target_offer_price',
  'approved_offer_price',
  'submitted_offer_price',
  'accepted_price',
  'acquisition_status',
  'owner_user_id',
  'updated_at',
] as const;

function opportunityCsvRow(item: OpportunityExportResource) {
  return [
    item.leadId,
    item.propertyId,
    item.normalizedAddress,
    item.city,
    item.stateCode,
    item.postalCode,
    item.propertyType,
    item.leadStatus,
    item.priority,
    item.score,
    item.confidenceScore,
    item.discoveredAt,
    item.dealStage,
    item.targetOfferPrice,
  ];
}

function dealCsvRow(item: DealExportResource) {
  return [
    item.dealId,
    item.leadId,
    item.propertyId,
    item.normalizedAddress,
    item.city,
    item.stateCode,
    item.dealStage,
    item.targetOfferPrice,
    item.approvedOfferPrice,
    item.submittedOfferPrice,
    item.acceptedPrice,
    item.acquisitionStatus,
    item.ownerUserId,
    item.updatedAt,
  ];
}

function sendCsv(
  response: Response,
  filename: string,
  headers: readonly string[],
  rows: readonly (readonly (number | string | null)[])[],
  nextCursor: string | null,
): void {
  response.status(200);
  response.setHeader('Content-Type', 'text/csv; charset=utf-8');
  response.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  response.setHeader('X-Export-Next-Cursor', nextCursor ?? '');
  response.send(encodeCsv(headers, rows));
}

function audited(security: SecurityDependencies, action: string, resourceType: string) {
  return auditProtectedOperation(security.auditWriter, {
    action,
    resourceType,
    complianceRelevant: true,
  });
}
