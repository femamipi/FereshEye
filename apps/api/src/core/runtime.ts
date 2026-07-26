import type { Pool } from 'pg';
import { PostgresCoreDatabase, PostgresTenantTransactionRunner } from './database.js';
import { PostgresPropertyService } from './property-service.js';
import { PostgresPropertyHistoryService } from './property-history-service.js';
import { PostgresOwnerService } from './owner-service.js';
import { PostgresListingService } from './listing-service.js';
import { PostgresDistressService } from './distress-service.js';
import { PostgresLegalService } from './legal-service.js';
import { PostgresMediaService } from './media-service.js';
import { PostgresValuationService } from './valuation-service.js';
import { PostgresUnderwritingService } from './underwriting-service.js';
import { PostgresRiskService } from './risk-service.js';
import { PostgresScoreService } from './score-service.js';
import { PostgresSpatialService } from './spatial-service.js';
import type { CoreApiDependencies } from './routes.js';
import type { SearchService } from './search-service.js';
import { PostgresWorkflowService } from './workflow-service.js';
import { PostgresReportService } from './report-service.js';

export function createCoreApiDependencies(
  pool: Pool,
  searchService?: SearchService,
): CoreApiDependencies {
  const transactions = new PostgresTenantTransactionRunner(new PostgresCoreDatabase(pool));
  return {
    propertyService: new PostgresPropertyService(transactions),
    propertyHistoryService: new PostgresPropertyHistoryService(transactions),
    ownerService: new PostgresOwnerService(transactions),
    listingService: new PostgresListingService(transactions),
    distressService: new PostgresDistressService(transactions),
    legalService: new PostgresLegalService(transactions),
    mediaService: new PostgresMediaService(transactions),
    valuationService: new PostgresValuationService(transactions),
    underwritingService: new PostgresUnderwritingService(transactions),
    riskService: new PostgresRiskService(transactions),
    scoreService: new PostgresScoreService(transactions),
    spatialService: new PostgresSpatialService(transactions),
    workflowService: new PostgresWorkflowService(transactions),
    reportService: new PostgresReportService(transactions),
    ...(searchService ? { searchService } : {}),
  };
}
