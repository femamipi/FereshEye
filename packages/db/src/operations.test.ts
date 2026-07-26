import { describe, expect, it } from 'vitest';
import type { DatabaseClient } from './migrations.js';
import {
  ensureRawSourceRecordPartitions,
  refreshCurrentPropertySnapshot,
  setCurrentTenant,
} from './operations.js';

class OperationsClient implements DatabaseClient {
  public readonly queries: Array<{ sql: string; params?: readonly unknown[] }> = [];
  public failRefresh = false;

  async query(sql: string, params?: readonly unknown[]): Promise<unknown> {
    this.queries.push({ sql, params });
    if (sql.includes('RETURNING property_snapshot_refresh_id')) {
      return { rows: [{ property_snapshot_refresh_id: 'refresh-1' }] };
    }
    if (sql.includes('REFRESH MATERIALIZED VIEW') && this.failRefresh) {
      throw new Error('refresh failed');
    }
    if (sql.includes('SELECT count(*)::bigint')) {
      return { rows: [{ row_count: '12' }] };
    }
    return { rows: [] };
  }
}

describe('database operations', () => {
  it('refreshes and records a concurrent property snapshot refresh without opening a transaction', async () => {
    const client = new OperationsClient();

    await expect(refreshCurrentPropertySnapshot(client)).resolves.toEqual({
      refreshId: 'refresh-1',
      refreshedRowCount: 12,
    });

    expect(
      client.queries.some((query) => query.sql.includes('REFRESH MATERIALIZED VIEW CONCURRENTLY')),
    ).toBe(true);
    expect(client.queries.some((query) => query.sql === 'BEGIN;')).toBe(false);
    expect(client.queries.some((query) => query.sql.includes("status = 'succeeded'"))).toBe(true);
  });

  it('records a failed snapshot refresh before rethrowing the failure', async () => {
    const client = new OperationsClient();
    client.failRefresh = true;

    await expect(refreshCurrentPropertySnapshot(client)).rejects.toThrow('refresh failed');
    expect(client.queries.some((query) => query.sql.includes("status = 'failed'"))).toBe(true);
  });

  it('validates partition horizons and binds tenant context transaction-locally', async () => {
    const client = new OperationsClient();

    await expect(ensureRawSourceRecordPartitions(client, -1)).rejects.toThrow('between 0 and 24');
    await ensureRawSourceRecordPartitions(client, 6);
    await setCurrentTenant(client, '20000000-0000-4000-8000-000000000001');

    expect(
      client.queries.some((query) => query.sql.includes('ensure_raw_source_record_partitions')),
    ).toBe(true);
    expect(client.queries.some((query) => query.sql.includes("set_config('app.tenant_id'"))).toBe(
      true,
    );
  });
});
