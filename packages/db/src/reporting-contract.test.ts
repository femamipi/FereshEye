import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const up = readFileSync(
  resolve(__dirname, '../migrations/0058_reporting_export_indexes.up.sql'),
  'utf8',
);
const down = readFileSync(
  resolve(__dirname, '../migrations/0058_reporting_export_indexes.down.sql'),
  'utf8',
);

describe('reporting export index migration', () => {
  it('supports tenant-scoped UUID keyset scans and reversible rollback', () => {
    expect(up).toContain('ON leads(tenant_id, lead_id)');
    expect(up).toContain('ON deals(tenant_id, deal_id)');
    expect(down).toContain('DROP INDEX IF EXISTS idx_leads_tenant_export_cursor');
    expect(down).toContain('DROP INDEX IF EXISTS idx_deals_tenant_export_cursor');
  });
});
