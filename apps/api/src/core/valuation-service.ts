import { z } from 'zod';
import type { ValuationResource } from '@eagleeye/shared';
import type { TenantTransactionRunner } from './database.js';

export const valuationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

interface JsonRow {
  [key: string]: unknown;
  item: unknown;
}

export interface ValuationService {
  list(tenantId: string, propertyId: string, limit: number): Promise<ValuationResource[]>;
}

export class PostgresValuationService implements ValuationService {
  public constructor(private readonly transactions: TenantTransactionRunner) {}

  public async list(
    tenantId: string,
    propertyId: string,
    limit: number,
  ): Promise<ValuationResource[]> {
    return this.transactions.read(tenantId, async (client) => {
      const result = await client.query<JsonRow>(
        `SELECT jsonb_build_object(
                  'valuationId', valuation_id,
                  'propertyId', property_id,
                  'valuationType', valuation_type,
                  'modelVersionId', model_version_id,
                  'estimatedValue', estimated_value,
                  'lowValue', low_value,
                  'highValue', high_value,
                  'confidenceScore', confidence_score,
                  'valuationDate', valuation_date,
                  'explanation', explanation,
                  'featureSnapshotId', feature_snapshot_id,
                  'createdAt', created_at
                ) AS item
         FROM valuations
         WHERE property_id = $1
         ORDER BY valuation_date DESC, created_at DESC, valuation_id DESC
         LIMIT $2;`,
        [propertyId, limit],
      );
      return result.rows.map((row) => row.item as ValuationResource);
    });
  }
}
