import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const migrationsDir = resolve(__dirname, '../migrations');
const upSql = readFileSync(
  resolve(migrationsDir, '0022_core_api_access_and_tenant_ownership.up.sql'),
  'utf8',
);
const downSql = readFileSync(
  resolve(migrationsDir, '0022_core_api_access_and_tenant_ownership.down.sql'),
  'utf8',
);

describe('core API database contract', () => {
  it('adds reversible property archival and tenant ownership', () => {
    expect(upSql).toContain("record_status IN ('active', 'archived')");
    expect(upSql).toContain('ALTER TABLE property_images');
    expect(upSql).toContain('ALTER TABLE property_documents');
    expect(upSql).toContain('ALTER TABLE risk_assessments');
    expect(downSql).toContain('DROP COLUMN record_status');
    expect(downSql).toContain('ALTER TABLE property_images DROP COLUMN tenant_id');
  });

  it('makes global media read-only and tenant media mutable through RLS', () => {
    expect(upSql).toContain('CREATE POLICY property_images_select');
    expect(upSql).toContain('tenant_id IS NULL OR tenant_id = app_current_tenant_id()');
    expect(upSql).toContain('CREATE POLICY property_images_update');
    expect(upSql).toContain('USING (tenant_id = app_current_tenant_id())');
    expect(upSql).toContain('CREATE POLICY property_documents_delete');
  });

  it('grants the restricted runtime role only the access required by Epic 4', () => {
    expect(upSql).toContain('GRANT SELECT ON TABLE');
    expect(upSql).toContain('GRANT INSERT, UPDATE ON TABLE properties TO eagleeye_runtime');
    expect(upSql).toContain(
      'GRANT INSERT, UPDATE, DELETE ON TABLE property_images, property_documents, risk_assessments, risk_factors',
    );
    expect(upSql).not.toContain('GRANT DELETE ON TABLE properties');
  });
});
