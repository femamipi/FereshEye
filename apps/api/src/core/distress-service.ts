import { z } from 'zod';
import type {
  DistressEventResource,
  TaxAssessmentResource,
  TaxBillResource,
} from '@eagleeye/shared';
import type { CoreDatabaseClient, TenantTransactionRunner } from './database.js';

export const distressQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(250).default(100),
});

interface JsonRow {
  [key: string]: unknown;
  item: unknown;
}

export interface PropertyDistress {
  taxAssessments: TaxAssessmentResource[];
  taxBills: TaxBillResource[];
  taxDelinquencies: DistressEventResource[];
  auctions: DistressEventResource[];
  foreclosures: DistressEventResource[];
  vacancyIndicators: DistressEventResource[];
}

export interface DistressService {
  get(tenantId: string, propertyId: string, limit: number): Promise<PropertyDistress>;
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

export class PostgresDistressService implements DistressService {
  public constructor(private readonly transactions: TenantTransactionRunner) {}

  public async get(tenantId: string, propertyId: string, limit: number): Promise<PropertyDistress> {
    return this.transactions.read(tenantId, async (client) => {
      const taxAssessments = await items<TaxAssessmentResource>(
        client,
        `SELECT jsonb_build_object(
                  'assessmentId', tax_assessment_id,
                  'taxYear', tax_year,
                  'assessedTotalValue', assessed_total_value,
                  'marketTotalValue', market_total_value,
                  'exemptionAmount', exemption_amount,
                  'exemptionType', exemption_type,
                  'status', assessment_status
                ) AS item
         FROM tax_assessments
         WHERE property_id = $1
           AND app_can_access_data_source(data_source_id)
         ORDER BY tax_year DESC, tax_assessment_id DESC
         LIMIT $2;`,
        propertyId,
        limit,
      );
      const taxBills = await items<TaxBillResource>(
        client,
        `SELECT jsonb_build_object(
                  'taxBillId', tax_bill_id,
                  'taxYear', tax_year,
                  'taxAmount', tax_amount,
                  'amountPaid', amount_paid,
                  'amountDue', amount_due,
                  'delinquentAmount', delinquent_amount,
                  'dueDate', due_date,
                  'paidDate', paid_date,
                  'status', delinquency_status
                ) AS item
         FROM tax_bills
         WHERE property_id = $1
           AND app_can_access_data_source(data_source_id)
         ORDER BY tax_year DESC, tax_bill_id DESC
         LIMIT $2;`,
        propertyId,
        limit,
      );
      const taxDelinquencies = await items<DistressEventResource>(
        client,
        `SELECT jsonb_build_object(
                  'eventId', tax_delinquency_event_id,
                  'eventType', event_type,
                  'status', status,
                  'eventDate', event_date,
                  'amount', delinquent_amount,
                  'deadline', redemption_deadline,
                  'details', jsonb_build_object('taxSaleDate', tax_sale_date)
                ) AS item
         FROM tax_delinquency_events
         WHERE property_id = $1
           AND app_can_access_data_source(data_source_id)
         ORDER BY event_date DESC, tax_delinquency_event_id DESC
         LIMIT $2;`,
        propertyId,
        limit,
      );
      const auctions = await items<DistressEventResource>(
        client,
        `SELECT jsonb_build_object(
                  'eventId', auction_event_id,
                  'eventType', auction_type,
                  'status', auction_status,
                  'eventDate', auction_date,
                  'amount', opening_bid,
                  'deadline', NULL,
                  'details', jsonb_build_object(
                    'reservePrice', reserve_price,
                    'finalBid', final_bid,
                    'location', location,
                    'caseNumber', case_number,
                    'sourceUrl', source_url
                  )
                ) AS item
         FROM auction_events
         WHERE property_id = $1
           AND app_can_access_data_source(auction_source_id)
         ORDER BY auction_date DESC NULLS LAST, auction_event_id DESC
         LIMIT $2;`,
        propertyId,
        limit,
      );
      const foreclosures = await items<DistressEventResource>(
        client,
        `SELECT jsonb_build_object(
                  'eventId', foreclosure_event_id,
                  'eventType', event_type,
                  'status', event_status,
                  'eventDate', event_date,
                  'amount', COALESCE(default_amount, unpaid_balance),
                  'deadline', reinstatement_deadline,
                  'details', jsonb_build_object(
                    'auctionDate', auction_date,
                    'lenderName', lender_name,
                    'trusteeName', trustee_name,
                    'caseNumber', case_number,
                    'sourceUrl', source_url
                  )
                ) AS item
         FROM foreclosure_events
         WHERE property_id = $1
           AND app_can_access_data_source(data_source_id)
         ORDER BY event_date DESC, foreclosure_event_id DESC
         LIMIT $2;`,
        propertyId,
        limit,
      );
      const vacancyIndicators = await items<DistressEventResource>(
        client,
        `SELECT jsonb_build_object(
                  'eventId', vacancy_indicator_id,
                  'eventType', indicator_type,
                  'status', status,
                  'eventDate', indicator_date,
                  'amount', NULL,
                  'deadline', NULL,
                  'details', jsonb_build_object(
                    'confidenceScore', confidence_score,
                    'evidence', evidence
                  )
                ) AS item
         FROM vacancy_indicators
         WHERE property_id = $1
           AND app_can_access_data_source(data_source_id)
         ORDER BY indicator_date DESC, vacancy_indicator_id DESC
         LIMIT $2;`,
        propertyId,
        limit,
      );

      return {
        taxAssessments,
        taxBills,
        taxDelinquencies,
        auctions,
        foreclosures,
        vacancyIndicators,
      };
    });
  }
}
