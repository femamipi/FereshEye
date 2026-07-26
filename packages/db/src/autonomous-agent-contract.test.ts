import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  resolve(process.cwd(), 'migrations/0056_autonomous_acquisition_agent.up.sql'),
  'utf8',
);

describe('autonomous acquisition agent database contract', () => {
  it('discovers only canonical properties affected by a completed ingestion lifecycle', () => {
    expect(migration).toContain('agent prerequisites are incomplete');
    expect(migration).toContain('canonical_property_source_links');
    expect(migration).toContain("link.match_decision IN ('matched', 'new')");
    expect(migration).toContain('CROSS JOIN score_profile_versions version');
    expect(migration).toContain('version.retired_at IS NULL');
    expect(migration).toContain('profile.is_default');
    expect(migration).toContain('ingestion_job_id uuid NOT NULL UNIQUE');
  });

  it('provides fenced, bounded, resumable property and stage work', () => {
    expect(migration).toContain('lease_generation');
    expect(migration).toContain('FOR UPDATE OF work SKIP LOCKED');
    expect(migration).toContain('requested_limit BETWEEN 1 AND 1000');
    expect(migration).toContain('agent stages must be recorded in order');
    expect(migration).toContain('renew_agent_property_work');
    expect(migration).toContain('attempt_budget_exhausted');
    expect(migration).toContain('last_failed_stage');
    expect(migration).toContain('resolve_agent_intelligence_stage');
    expect(migration).toContain('work.lease_generation = requested_work_generation');
    expect(migration).toContain(
      'score.score_profile_version_id = selected_work.score_profile_version_id',
    );
    expect(migration).toContain('agent stage idempotency collision');
    expect(migration).toContain('agent cycle still has unfinished work');
  });

  it('emits durable alert candidates and applies least privilege', () => {
    expect(migration).toContain('CREATE TABLE acquisition_agent_alert_outbox');
    expect(migration).toContain('row_number() OVER');
    expect(migration).toContain('eagleeye_agent');
    expect(migration).toContain('SECURITY DEFINER');
    expect(migration).toContain('SET search_path = public, pg_temp');
    expect(migration).toContain('REVOKE ALL ON FUNCTION');
  });
});
