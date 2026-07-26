import { describe, expect, it } from 'vitest';
import {
  applyMigrations,
  loadMigrations,
  rollbackLastMigration,
  type DatabaseClient,
} from './migrations.js';

class FakeClient implements DatabaseClient {
  public readonly queries: Array<{ sql: string; params?: readonly unknown[] }> = [];
  public rows: Array<{ id: string; name: string; checksum: string; applied_at: Date }> = [];

  public async query(sql: string, params?: readonly unknown[]): Promise<unknown> {
    this.queries.push({ sql, params });

    if (sql.includes('SELECT id, name, checksum, applied_at FROM schema_migrations')) {
      return { rows: this.rows };
    }

    if (sql.includes('SELECT id FROM schema_migrations')) {
      return { rows: this.rows.length ? [{ id: this.rows[this.rows.length - 1]!.id }] : [] };
    }

    if (sql.startsWith('INSERT INTO schema_migrations')) {
      this.rows.push({
        id: String(params?.[0]),
        name: String(params?.[1]),
        checksum: String(params?.[2]),
        applied_at: new Date('2026-07-24T00:00:00.000Z'),
      });
    }

    if (sql.startsWith('DELETE FROM schema_migrations')) {
      this.rows = this.rows.filter((row) => row.id !== params?.[0]);
    }

    return { rows: [] };
  }
}

describe('migration framework', () => {
  it('loads ordered up/down migration pairs with checksums', () => {
    const migrations = loadMigrations();

    expect(migrations.length).toBeGreaterThanOrEqual(1);
    expect(migrations[0]!.id).toBe('0001');
    expect(migrations[0]!.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(migrations[0]!.downSql).toContain('not dropped');
  });

  it('applies pending migrations transactionally and records checksums', async () => {
    const client = new FakeClient();
    const migrations = loadMigrations().slice(0, 1);

    const applied = await applyMigrations(client, migrations);

    expect(applied).toHaveLength(1);
    expect(client.rows).toHaveLength(1);
    expect(client.queries.some((query) => query.sql === 'BEGIN;')).toBe(true);
    expect(client.queries.some((query) => query.sql === 'COMMIT;')).toBe(true);
    expect(client.queries.some((query) => query.sql.includes('pg_advisory_lock'))).toBe(true);
  });

  it('rolls back the latest migration', async () => {
    const client = new FakeClient();
    const migrations = loadMigrations().slice(0, 1);
    await applyMigrations(client, migrations);

    const rolledBack = await rollbackLastMigration(client, migrations);

    expect(rolledBack?.id).toBe('0001');
    expect(client.rows).toHaveLength(0);
    expect(
      client.queries.some((query) => query.sql.startsWith('DELETE FROM schema_migrations')),
    ).toBe(true);
  });
});
