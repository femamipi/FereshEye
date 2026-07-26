import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(root, path), 'utf8');

describe('operations contract', () => {
  it('keeps monitoring labels bounded and alert rules tied to service objectives', () => {
    const metrics = read('apps/api/src/observability.ts');
    const alerts = read('ops/monitoring/alert-rules.yml');

    expect(metrics).toContain('const route = request.route?.path');
    expect(metrics).toContain("'unmatched'");
    expect(metrics).not.toContain('request.originalUrl');
    expect(alerts).toContain('EagleEyeApiHighErrorRate');
    expect(alerts).toContain('EagleEyeApiHighLatency');
    expect(alerts).toContain('EagleEyeBackupStale');
  });

  it('requires checksum verification and an explicit restore guard', () => {
    const backup = read('ops/backup/backup-postgres.sh');
    const restore = read('ops/backup/restore-postgres.sh');
    const verify = read('ops/backup/verify-restore.sh');

    expect(backup).toContain('pg_restore --list');
    expect(backup).toContain('sha256');
    expect(restore).toContain('ALLOW_DATABASE_RESTORE');
    expect(restore).toContain('actual_checksum');
    expect(restore).toContain('--exit-on-error');
    expect(restore).toContain('Restore target must be an empty isolated database');
    expect(restore).not.toContain('--clean');
    expect(verify).toContain("extname = 'postgis'");
    expect(verify).toContain("to_regclass('public.audit_logs')");
  });
});
