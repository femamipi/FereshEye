import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  resolve(import.meta.dirname, '../migrations/0057_alerts_leads_deals_workflow.up.sql'),
  'utf8',
);

describe('investment workflow contract', () => {
  it('materializes agent candidates into idempotent tenant alerts and leads', () => {
    expect(migration).toContain('CREATE TABLE alerts');
    expect(migration).toContain('CREATE OR REPLACE FUNCTION materialize_agent_alerts');
    expect(migration).toContain('FOR UPDATE SKIP LOCKED');
    expect(migration).toContain('source_agent_work_id');
    expect(migration).toContain("stage.output ->> 'propertyScoreId'");
  });

  it('stores delivery, workflow, review, and immutable transition history', () => {
    for (const table of [
      'alert_subscriptions',
      'alert_delivery_outbox',
      'lead_events',
      'deal_stage_events',
      'workflow_task_events',
      'investment_review_cases',
    ]) {
      expect(migration).toContain(`CREATE TABLE ${table}`);
    }
    expect(migration).toContain('workflow history is immutable');
    expect(migration).toContain('invalid deal stage transition');
  });

  it('enforces tenant references, RLS, bounded claims, and least privilege', () => {
    expect(migration).toContain('validate_workflow_tenant_links');
    expect(migration).toContain('FORCE ROW LEVEL SECURITY');
    expect(migration).toContain('requested_limit NOT BETWEEN 1 AND 1000');
    expect(migration).toContain(
      'GRANT EXECUTE ON FUNCTION materialize_agent_alerts(uuid, integer)',
    );
    expect(migration).not.toContain('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE alerts');
    expect(migration).toContain(
      'REVOKE DELETE ON TABLE alerts, leads, deals, workflow_tasks, investment_review_cases',
    );
  });
});
