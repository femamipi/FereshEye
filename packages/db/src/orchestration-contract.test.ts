import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = [
  '0030_queue_worker_scheduler_recovery.up.sql',
  '0031_orchestration_attempt_ingestion_link.up.sql',
  '0032_orchestration_dead_letter_replay.up.sql',
  '0033_orchestration_outbox_recovery_index.up.sql',
  '0034_epic6_orchestration_review_hardening.up.sql',
]
  .map((file) => readFileSync(resolve(__dirname, '../migrations', file), 'utf8'))
  .join('\n');

describe('Epic 6 orchestration database contract', () => {
  it('defines schedules, durable jobs, attempts, outbox, and ingestion linkage', () => {
    for (const fragment of [
      'CREATE TABLE source_acquisition_schedules',
      'CREATE TABLE orchestration_jobs',
      'CREATE TABLE orchestration_job_attempts',
      'CREATE TABLE orchestration_outbox',
      'CREATE TABLE orchestration_job_replays',
      'ADD COLUMN orchestration_job_id',
      'ADD COLUMN orchestration_job_attempt_id',
      'uq_orchestration_jobs_schedule_occurrence',
    ]) {
      expect(sql).toContain(fragment);
    }
  });

  it('enforces bounded attempts, leases, terminal completion, and polling windows', () => {
    for (const fragment of [
      'attempt_count <= max_attempts',
      "status = 'running' AND lease_owner IS NOT NULL",
      "status IN ('succeeded', 'dead_lettered', 'cancelled')",
      'window_start < window_end',
      'maximum_retry_delay_ms >= base_retry_delay_ms',
    ]) {
      expect(sql).toContain(fragment);
    }
  });

  it('uses selective service/operator grants, bounded recovery, and retention indexes', () => {
    expect(sql).toContain('GRANT UPDATE (next_run_at, last_window_end, updated_at)');
    expect(sql).toContain('GRANT UPDATE (\n  status,\n  available_at,\n  attempt_count');
    expect(sql).toContain('idx_orchestration_jobs_expired_lease');
    expect(sql).toContain('idx_orchestration_outbox_stale');
    expect(sql).toContain('idx_orchestration_outbox_job_active');
    expect(sql).toContain('REVOKE UPDATE (max_attempts)');
    expect(sql).toContain('CREATE ROLE eagleeye_orchestration_operator');
    expect(sql).toContain('replay_orchestration_dead_letter');
    expect(sql).toContain('purge_published_orchestration_outbox');
    expect(sql).toContain('dispatch_recovery_count BETWEEN 0 AND 3');
    expect(sql).toContain('ON DELETE RESTRICT');
  });
});
