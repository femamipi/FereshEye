import { describe, expect, it, vi } from 'vitest';
import type { CoreDatabaseClient, TenantTransactionRunner } from './database.js';
import { PostgresValuationService, valuationQuerySchema } from './valuation-service.js';

describe('valuation service', () => {
  it('bounds valuation history', () => {
    expect(valuationQuerySchema.parse({}).limit).toBe(25);
    expect(() => valuationQuerySchema.parse({ limit: 101 })).toThrow();
  });

  it('returns a stable empty shell with explicit model lineage', async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const client = { query, release: vi.fn() } as unknown as CoreDatabaseClient;
    const transactions: TenantTransactionRunner = {
      read: vi.fn(async (_tenant, work) => work(client)),
      mutate: vi.fn(),
    };

    await expect(
      new PostgresValuationService(transactions).list('tenant-1', 'property-1', 25),
    ).resolves.toEqual([]);
    const sql = query.mock.calls[0]?.[0] as string;
    expect(sql).toContain("'modelVersionId', model_version_id");
    expect(sql).not.toContain('SELECT *');
  });
});
