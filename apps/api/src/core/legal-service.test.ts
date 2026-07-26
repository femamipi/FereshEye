import { describe, expect, it, vi } from 'vitest';
import type { CoreDatabaseClient, TenantTransactionRunner } from './database.js';
import { legalQuerySchema, PostgresLegalService } from './legal-service.js';

describe('legal service', () => {
  it('bounds legal history', () => {
    expect(legalQuerySchema.parse({}).limit).toBe(100);
    expect(() => legalQuerySchema.parse({ limit: 251 })).toThrow();
  });

  it('loads legal categories through minimized projections', async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const client = { query, release: vi.fn() } as unknown as CoreDatabaseClient;
    const transactions: TenantTransactionRunner = {
      read: vi.fn(async (_tenant, work) => work(client)),
      mutate: vi.fn(),
    };

    const result = await new PostgresLegalService(transactions).get('tenant-1', 'property-1', 100);

    expect(Object.keys(result)).toEqual([
      'legalEvents',
      'codeViolations',
      'probateCases',
      'bankruptcyCases',
    ]);
    expect(query).toHaveBeenCalledTimes(4);
    const sql = query.mock.calls.map((call) => call[0] as string).join('\n');
    for (const privateField of [
      'raw_payload',
      'inspector_notes',
      'parties',
      'evidence',
      'decedent_name',
      'estate_representative_name',
      'debtor_name',
    ]) {
      expect(sql).not.toContain(privateField);
    }
  });
});
