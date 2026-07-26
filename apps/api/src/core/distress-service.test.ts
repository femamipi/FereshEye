import { describe, expect, it, vi } from 'vitest';
import type { CoreDatabaseClient, TenantTransactionRunner } from './database.js';
import { distressQuerySchema, PostgresDistressService } from './distress-service.js';

describe('distress service', () => {
  it('bounds distress history', () => {
    expect(distressQuerySchema.parse({}).limit).toBe(100);
    expect(() => distressQuerySchema.parse({ limit: 0 })).toThrow();
  });

  it('loads every required distress category without raw payloads', async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const client = { query, release: vi.fn() } as unknown as CoreDatabaseClient;
    const transactions: TenantTransactionRunner = {
      read: vi.fn(async (_tenant, work) => work(client)),
      mutate: vi.fn(),
    };

    const result = await new PostgresDistressService(transactions).get(
      'tenant-1',
      'property-1',
      100,
    );

    expect(Object.keys(result)).toEqual([
      'taxAssessments',
      'taxBills',
      'taxDelinquencies',
      'auctions',
      'foreclosures',
      'vacancyIndicators',
    ]);
    expect(query).toHaveBeenCalledTimes(6);
    const sql = query.mock.calls.map((call) => call[0] as string).join('\n');
    expect(sql).not.toContain('raw_payload');
    expect(sql).not.toContain('terms');
  });
});
