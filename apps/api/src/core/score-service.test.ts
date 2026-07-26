import { describe, expect, it, vi } from 'vitest';
import type { CoreDatabaseClient, TenantTransactionRunner } from './database.js';
import { PostgresScoreService } from './score-service.js';

describe('score service', () => {
  it('prefers tenant-specific scores before the global fallback', async () => {
    const item = { propertyScoreId: 'score-1', unifiedScore: 88 };
    const query = vi.fn(async () => ({ rows: [{ item }], rowCount: 1 }));
    const client = { query, release: vi.fn() } as unknown as CoreDatabaseClient;
    const transactions: TenantTransactionRunner = {
      read: vi.fn(async (_tenant, work) => work(client)),
      mutate: vi.fn(),
    };

    await expect(
      new PostgresScoreService(transactions).latest('tenant-1', 'property-1'),
    ).resolves.toBe(item);
    expect(query.mock.calls[0]?.[0]).toContain('(tenant_id IS NOT NULL) DESC');
    expect(query.mock.calls[0]?.[0]).toContain('LIMIT 1');
  });

  it('returns not found before any scoring run', async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const client = { query, release: vi.fn() } as unknown as CoreDatabaseClient;
    const transactions: TenantTransactionRunner = {
      read: vi.fn(async (_tenant, work) => work(client)),
      mutate: vi.fn(),
    };

    await expect(
      new PostgresScoreService(transactions).latest('tenant-1', 'property-1'),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});
