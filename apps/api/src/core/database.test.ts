import { describe, expect, it, vi } from 'vitest';
import type { AuditRecord } from '../auth/audit.js';
import {
  PostgresTenantTransactionRunner,
  type CoreDatabase,
  type CoreDatabaseClient,
} from './database.js';

const audit: AuditRecord = {
  tenantId: '20000000-0000-4000-8000-000000000001',
  userId: '21000000-0000-4000-8000-000000000001',
  actorType: 'user',
  action: 'property.create',
  resourceType: 'property',
  requestId: 'request-1',
  complianceRelevant: false,
  outcome: 'succeeded',
  metadata: {},
};

function databaseHarness() {
  const statements: string[] = [];
  const client: CoreDatabaseClient = {
    query: vi.fn(async (sql: string) => {
      statements.push(sql.trim());
      return { rows: [], rowCount: 0 };
    }),
    release: vi.fn(),
  };
  const database: CoreDatabase = {
    connect: vi.fn(async () => client),
  };
  return { statements, client, database };
}

describe('tenant transaction runner', () => {
  it('sets tenant context and commits mutation plus success audit atomically', async () => {
    const harness = databaseHarness();
    const runner = new PostgresTenantTransactionRunner(harness.database);

    await runner.mutate(audit, async (client) => {
      await client.query('UPDATE properties SET updated_at = now();');
      return 'done';
    });

    expect(harness.statements[0]).toBe('BEGIN;');
    expect(harness.statements[1]).toContain("set_config('app.tenant_id'");
    expect(harness.statements[2]).toContain('UPDATE properties');
    expect(harness.statements[3]).toContain('INSERT INTO audit_logs');
    expect(harness.statements[4]).toBe('COMMIT;');
    expect(harness.client.release).toHaveBeenCalledOnce();
  });

  it('records a generated resource identifier in the successful audit', async () => {
    const harness = databaseHarness();
    const runner = new PostgresTenantTransactionRunner(harness.database);

    await runner.mutate(
      audit,
      async () => ({ propertyId: '30000000-0000-4000-8000-000000000001' }),
      (property) => property.propertyId,
    );

    const auditCall = vi
      .mocked(harness.client.query)
      .mock.calls.find(([sql]) => sql.includes('INSERT INTO audit_logs'));
    expect(auditCall?.[1]?.[6]).toBe('30000000-0000-4000-8000-000000000001');
  });

  it('rolls back a failed domain mutation without writing a success audit', async () => {
    const harness = databaseHarness();
    const runner = new PostgresTenantTransactionRunner(harness.database);

    await expect(
      runner.mutate(audit, async () => {
        throw new Error('write failed');
      }),
    ).rejects.toThrow('write failed');

    expect(
      harness.statements.some((statement) => statement.includes('INSERT INTO audit_logs')),
    ).toBe(false);
    expect(harness.statements.at(-1)).toBe('ROLLBACK;');
  });
});
