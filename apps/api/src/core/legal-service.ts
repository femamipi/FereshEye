import { z } from 'zod';
import type {
  BankruptcyResource,
  CodeViolationResource,
  LegalEventResource,
  ProbateResource,
} from '@eagleeye/shared';
import type { CoreDatabaseClient, TenantTransactionRunner } from './database.js';

export const legalQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(250).default(100),
});

interface JsonRow {
  [key: string]: unknown;
  item: unknown;
}

export interface PropertyLegalRecords {
  legalEvents: LegalEventResource[];
  codeViolations: CodeViolationResource[];
  probateCases: ProbateResource[];
  bankruptcyCases: BankruptcyResource[];
}

export interface LegalService {
  get(tenantId: string, propertyId: string, limit: number): Promise<PropertyLegalRecords>;
}

async function items<T>(
  client: CoreDatabaseClient,
  sql: string,
  propertyId: string,
  limit: number,
): Promise<T[]> {
  const result = await client.query<JsonRow>(sql, [propertyId, limit]);
  return result.rows.map((row) => row.item as T);
}

export class PostgresLegalService implements LegalService {
  public constructor(private readonly transactions: TenantTransactionRunner) {}

  public async get(
    tenantId: string,
    propertyId: string,
    limit: number,
  ): Promise<PropertyLegalRecords> {
    return this.transactions.read(tenantId, async (client) => {
      const legalEvents = await items<LegalEventResource>(
        client,
        `SELECT jsonb_build_object(
                  'eventId', legal_event_id,
                  'eventType', event_type,
                  'jurisdiction', jurisdiction,
                  'filingDate', filing_date,
                  'recordingDate', recording_date,
                  'caseNumber', case_number,
                  'documentNumber', document_number,
                  'status', event_status,
                  'confidenceScore', confidence_score
                ) AS item
         FROM legal_events
         WHERE property_id = $1
           AND app_can_access_data_source(data_source_id)
         ORDER BY filing_date DESC NULLS LAST, legal_event_id DESC
         LIMIT $2;`,
        propertyId,
        limit,
      );
      const codeViolations = await items<CodeViolationResource>(
        client,
        `SELECT jsonb_build_object(
                  'violationId', code_violation_id,
                  'jurisdiction', jurisdiction,
                  'violationNumber', violation_number,
                  'violationType', violation_type,
                  'description', description,
                  'severity', severity,
                  'status', status,
                  'openedDate', opened_date,
                  'closedDate', closed_date,
                  'fineAmount', fine_amount,
                  'lienFlag', lien_flag
                ) AS item
         FROM code_violations
         WHERE property_id = $1
           AND app_can_access_data_source(data_source_id)
         ORDER BY opened_date DESC NULLS LAST, code_violation_id DESC
         LIMIT $2;`,
        propertyId,
        limit,
      );
      const probateCases = await items<ProbateResource>(
        client,
        `SELECT jsonb_build_object(
                  'probateCaseId', pc.probate_case_id,
                  'caseNumber', pc.case_number,
                  'caseType', pc.case_type,
                  'filingDate', pc.filing_date,
                  'status', pc.case_status,
                  'courtName', pc.court_name,
                  'sourceUrl', pc.source_url,
                  'linkType', link.link_type,
                  'confidenceScore', link.confidence_score
                ) AS item
         FROM property_probate_links AS link
         JOIN probate_cases AS pc ON pc.probate_case_id = link.probate_case_id
         WHERE link.property_id = $1
           AND app_can_access_data_source(pc.data_source_id)
         ORDER BY pc.filing_date DESC NULLS LAST, pc.probate_case_id DESC
         LIMIT $2;`,
        propertyId,
        limit,
      );
      const bankruptcyCases = await items<BankruptcyResource>(
        client,
        `SELECT jsonb_build_object(
                  'bankruptcyCaseId', bc.bankruptcy_case_id,
                  'courtDistrict', bc.court_district,
                  'caseNumber', bc.case_number,
                  'chapter', bc.chapter,
                  'filingDate', bc.filing_date,
                  'dischargeDate', bc.discharge_date,
                  'dismissalDate', bc.dismissal_date,
                  'status', bc.case_status,
                  'linkType', link.link_type,
                  'confidenceScore', link.confidence_score
                ) AS item
         FROM property_bankruptcy_links AS link
         JOIN bankruptcy_cases AS bc ON bc.bankruptcy_case_id = link.bankruptcy_case_id
         WHERE link.property_id = $1
           AND app_can_access_data_source(bc.data_source_id)
         ORDER BY bc.filing_date DESC NULLS LAST, bc.bankruptcy_case_id DESC
         LIMIT $2;`,
        propertyId,
        limit,
      );

      return { legalEvents, codeViolations, probateCases, bankruptcyCases };
    });
  }
}
