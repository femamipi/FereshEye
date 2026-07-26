import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const sql = readFileSync(
  resolve(__dirname, '../migrations/0027_acquisition_pipeline_control_plane.up.sql'),
  'utf8',
);

describe('acquisition control-plane migration', () => {
  it('creates approved source configuration, checkpoints, and cross-run deduplication', () => {
    expect(sql).toContain('CREATE TABLE source_acquisition_configs');
    expect(sql).toContain('CREATE TABLE source_acquisition_checkpoints');
    expect(sql).toContain('CREATE TABLE source_record_deduplication');
    expect(sql).toContain('PRIMARY KEY (data_source_id, source_record_hash)');
  });

  it('prohibits inline credentials and unapproved enabled sources', () => {
    expect(sql).toContain("'password', 'secret', 'token'");
    expect(sql).toContain("approval_status = 'approved'");
    expect(sql).toContain("base_url ~ '^https://'");
  });

  it('makes raw records immutable to a dedicated least-privilege ingestion role', () => {
    expect(sql).toContain('CREATE TRIGGER raw_source_records_immutable');
    expect(sql).toContain('CREATE ROLE eagleeye_ingestion');
    expect(sql).toContain('GRANT INSERT ON TABLE raw_source_records TO eagleeye_ingestion');
    expect(sql).not.toContain(
      'GRANT SELECT, INSERT, UPDATE ON TABLE raw_source_records TO eagleeye_ingestion',
    );
  });
});
