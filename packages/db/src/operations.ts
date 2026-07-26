import type { DatabaseClient } from './migrations.js';

export interface SnapshotRefreshResult {
  refreshId: string;
  refreshedRowCount: number;
}

/** Refreshes the read model outside an explicit transaction, as PostgreSQL requires. */
export async function refreshCurrentPropertySnapshot(
  client: DatabaseClient,
): Promise<SnapshotRefreshResult> {
  const startedResult = (await client.query(
    `INSERT INTO property_snapshot_refreshes (refresh_started_at, refresh_mode, status)
     VALUES (now(), 'concurrent', 'started')
     RETURNING property_snapshot_refresh_id;`,
  )) as { rows?: Array<{ property_snapshot_refresh_id: string }> };
  const refreshId = startedResult.rows?.[0]?.property_snapshot_refresh_id;

  if (!refreshId) {
    throw new Error('Could not create property snapshot refresh record');
  }

  try {
    await client.query('REFRESH MATERIALIZED VIEW CONCURRENTLY current_property_snapshot;');
    const countResult = (await client.query(
      'SELECT count(*)::bigint AS row_count FROM current_property_snapshot;',
    )) as { rows?: Array<{ row_count: string | number }> };
    const refreshedRowCount = Number(countResult.rows?.[0]?.row_count ?? 0);

    await client.query(
      `UPDATE property_snapshot_refreshes
       SET refresh_completed_at = now(), status = 'succeeded', refreshed_row_count = $2
       WHERE property_snapshot_refresh_id = $1;`,
      [refreshId, refreshedRowCount],
    );
    return { refreshId, refreshedRowCount };
  } catch (error) {
    await client.query(
      `UPDATE property_snapshot_refreshes
       SET refresh_completed_at = now(), status = 'failed', error_detail = $2
       WHERE property_snapshot_refresh_id = $1;`,
      [refreshId, error instanceof Error ? error.message : 'Unknown snapshot refresh failure'],
    );
    throw error;
  }
}

export async function ensureRawSourceRecordPartitions(
  client: DatabaseClient,
  monthsAhead = 3,
): Promise<void> {
  if (!Number.isInteger(monthsAhead) || monthsAhead < 0 || monthsAhead > 24) {
    throw new Error('monthsAhead must be an integer between 0 and 24');
  }
  await client.query('SELECT ensure_raw_source_record_partitions($1);', [monthsAhead]);
}

export async function setCurrentTenant(client: DatabaseClient, tenantId: string): Promise<void> {
  await client.query("SELECT set_config('app.tenant_id', $1, true);", [tenantId]);
}
