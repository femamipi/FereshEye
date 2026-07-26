import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const sql = readFileSync(
  resolve(__dirname, '../migrations/0014_indexes_partitions_snapshots.up.sql'),
  'utf8',
);

describe('index and partition contract', () => {
  it('creates a default partition for raw source records', () => {
    expect(sql).toContain(
      'CREATE TABLE raw_source_records_default PARTITION OF raw_source_records DEFAULT',
    );
  });

  it('creates current property snapshot materialized view for dashboard/search reads', () => {
    expect(sql).toContain('CREATE MATERIALIZED VIEW current_property_snapshot');
    expect(sql).toContain('WITH NO DATA');
    expect(sql).toContain('CREATE UNIQUE INDEX idx_current_property_snapshot_property');
  });

  it('adds partial and jsonb indexes for active pipeline and explainability queries', () => {
    expect(sql).toContain('WHERE current_lifecycle_stage IN');
    expect(sql).toContain("WHERE lead_status IN ('new','qualified','under_review')");
    expect(sql).toContain('USING gin(explanation jsonb_path_ops)');
  });
});
