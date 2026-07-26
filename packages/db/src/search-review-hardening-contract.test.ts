import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  resolve(process.cwd(), 'migrations/0051_search_review_hardening.up.sql'),
  'utf8',
);

describe('search review hardening contract', () => {
  it('enqueues physical deletes and excludes tenant-specific intelligence', () => {
    expect(sql).toContain('properties_search_projection_delete');
    expect(sql).toContain('WHEN (NEW.tenant_id IS NULL)');
    expect(sql).toContain('WHEN (OLD.tenant_id IS NULL)');
  });

  it('provides a bounded least-privilege full reindex operation', () => {
    expect(sql).toContain('batch_limit > 10000');
    expect(sql).toContain('FOR EACH ROW');
    expect(sql).toContain('CREATE ROLE eagleeye_search_operator');
    expect(sql).toContain('SET search_path = public, pg_temp');
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION enqueue_property_search_reindex');
  });
});
