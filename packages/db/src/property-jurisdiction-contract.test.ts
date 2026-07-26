import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const migrationsDir = resolve(__dirname, '../migrations');
const upSql = readFileSync(
  resolve(migrationsDir, '0024_property_jurisdiction_integrity.up.sql'),
  'utf8',
);
const downSql = readFileSync(
  resolve(migrationsDir, '0024_property_jurisdiction_integrity.down.sql'),
  'utf8',
);

describe('property jurisdiction integrity', () => {
  it('binds property state code and county to the selected state', () => {
    expect(upSql).toContain('FOREIGN KEY (state_id, state_code)');
    expect(upSql).toContain('REFERENCES states(state_id, state_code)');
    expect(upSql).toContain('FOREIGN KEY (county_id, state_id)');
    expect(upSql).toContain('REFERENCES counties(county_id, state_id)');
    expect(upSql).toContain('inconsistent state/county records exist');
  });

  it('removes only the added integrity constraints on rollback', () => {
    expect(downSql).toContain('DROP CONSTRAINT fk_properties_county_state');
    expect(downSql).toContain('DROP CONSTRAINT uq_states_id_code');
  });
});
