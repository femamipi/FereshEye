import { describe, expect, it, vi } from 'vitest';
import type { AuditRecord } from '../auth/audit.js';
import type { CoreDatabaseClient, TenantTransactionRunner } from './database.js';
import {
  createUnderwritingScenarioSchema,
  PostgresUnderwritingService,
  updateUnderwritingScenarioSchema,
} from './underwriting-service.js';

const audit: AuditRecord = {
  tenantId: 'tenant-1',
  userId: 'user-1',
  actorType: 'user',
  action: 'underwriting.create',
  resourceType: 'underwriting_scenario',
  outcome: 'succeeded',
};

describe('underwriting service', () => {
  it('does not accept server-owned calculated outputs', () => {
    const result = createUnderwritingScenarioSchema.parse({
      strategy: 'flip',
      purchasePrice: 100_000,
      projectedRoi: 999,
    });
    expect(result).not.toHaveProperty('projectedRoi');
    expect(() => updateUnderwritingScenarioSchema.parse({})).toThrow();
  });

  it('creates a tenant and user-owned scenario', async () => {
    const item = { scenarioId: 'scenario-1' };
    const query = vi.fn(async () => ({ rows: [{ item }], rowCount: 1 }));
    const client = { query, release: vi.fn() } as unknown as CoreDatabaseClient;
    const transactions: TenantTransactionRunner = {
      read: vi.fn(),
      mutate: vi.fn(async (_audit, work) => work(client)),
    };

    await expect(
      new PostgresUnderwritingService(transactions).create(
        'property-1',
        'user-1',
        { strategy: 'flip' },
        audit,
      ),
    ).resolves.toBe(item);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO underwriting_scenarios'),
      expect.arrayContaining(['tenant-1', 'property-1', 'user-1']),
    );
  });

  it('archives instead of deleting a scenario', async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 1 }));
    const client = { query, release: vi.fn() } as unknown as CoreDatabaseClient;
    const transactions: TenantTransactionRunner = {
      read: vi.fn(),
      mutate: vi.fn(async (_audit, work) => work(client)),
    };

    await new PostgresUnderwritingService(transactions).archive('scenario-1', audit);
    expect(query.mock.calls[0]?.[0]).toContain('SET is_active = false');
    expect(query.mock.calls[0]?.[0]).not.toContain('DELETE FROM');
  });
});
