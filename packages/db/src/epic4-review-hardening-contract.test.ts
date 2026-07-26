import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  resolve(__dirname, '../migrations/0025_epic4_review_hardening.up.sql'),
  'utf8',
);

describe('Epic 4 review hardening contract', () => {
  it('isolates stewarded property writes and licensed source reads', () => {
    expect(sql).toContain('steward_tenant_id uuid REFERENCES tenants');
    expect(sql).toContain('CREATE POLICY properties_update');
    expect(sql).toContain('app_can_access_data_source');
    expect(sql).toContain('tenant_data_source_entitlements');
    expect(sql).toContain('REVOKE SELECT ON TABLE');
  });

  it('keeps archived and tenant model outputs out of the global snapshot', () => {
    expect(sql).toContain("WHERE p.record_status = 'active'");
    expect(sql).toContain('ps.tenant_id IS NULL');
    expect(sql).toContain('ra.tenant_id IS NULL');
  });

  it('adds the production indexes and spatial integrity constraints', () => {
    expect(sql).toContain('idx_properties_current_owner');
    expect(sql).toContain('idx_risk_factors_assessment_date');
    expect(sql).toContain('chk_properties_coordinate_pair');
    expect(sql).toContain('fk_properties_parcel_county');
  });
});
