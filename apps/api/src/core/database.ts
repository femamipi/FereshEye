import type { Pool, PoolClient, QueryResultRow } from 'pg';
import { insertAuditRecord, type AuditRecord } from '../auth/audit.js';

export interface CoreQueryResult<Row extends QueryResultRow = QueryResultRow> {
  rows: Row[];
  rowCount: number | null;
}

export interface CoreDatabaseClient {
  query<Row extends QueryResultRow = QueryResultRow>(
    sql: string,
    parameters?: readonly unknown[],
  ): Promise<CoreQueryResult<Row>>;
  release(): void;
}

export interface CoreDatabase {
  connect(): Promise<CoreDatabaseClient>;
}

export interface TenantTransactionRunner {
  read<T>(tenantId: string, work: (client: CoreDatabaseClient) => Promise<T>): Promise<T>;
  mutate<T>(
    audit: AuditRecord,
    work: (client: CoreDatabaseClient) => Promise<T>,
    resourceId?: (result: T) => string,
  ): Promise<T>;
}

export class PostgresCoreDatabase implements CoreDatabase {
  public constructor(private readonly pool: Pool) {}

  public async connect(): Promise<CoreDatabaseClient> {
    const client: PoolClient = await this.pool.connect();
    return {
      query: async <Row extends QueryResultRow = QueryResultRow>(
        sql: string,
        parameters?: readonly unknown[],
      ) => {
        const result = await client.query<Row>(sql, parameters as unknown[]);
        return { rows: result.rows, rowCount: result.rowCount };
      },
      release: () => client.release(),
    };
  }
}

export class PostgresTenantTransactionRunner implements TenantTransactionRunner {
  public constructor(private readonly database: CoreDatabase) {}

  public async read<T>(
    tenantId: string,
    work: (client: CoreDatabaseClient) => Promise<T>,
  ): Promise<T> {
    return this.transaction(tenantId, work);
  }

  public async mutate<T>(
    audit: AuditRecord,
    work: (client: CoreDatabaseClient) => Promise<T>,
    resourceId?: (result: T) => string,
  ): Promise<T> {
    return this.transaction(audit.tenantId, async (client) => {
      const result = await work(client);
      await insertAuditRecord(client, {
        ...audit,
        resourceId: resourceId?.(result) ?? audit.resourceId,
        outcome: 'succeeded',
      });
      return result;
    });
  }

  private async transaction<T>(
    tenantId: string,
    work: (client: CoreDatabaseClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.database.connect();
    try {
      await client.query('BEGIN;');
      await client.query("SELECT set_config('app.tenant_id', $1, true);", [tenantId]);
      const result = await work(client);
      await client.query('COMMIT;');
      return result;
    } catch (error) {
      await client.query('ROLLBACK;');
      throw error;
    } finally {
      client.release();
    }
  }
}
