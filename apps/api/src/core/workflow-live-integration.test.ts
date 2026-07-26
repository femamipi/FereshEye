import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AuditRecord } from '../auth/audit.js';
import { PostgresCoreDatabase, PostgresTenantTransactionRunner } from './database.js';
import { PostgresWorkflowService } from './workflow-service.js';
import { PostgresReportService } from './report-service.js';

const { Pool } = pg;
const runLive = process.env.RUN_API_INTEGRATION === '1' && Boolean(process.env.DATABASE_URL);

describe.skipIf(!runLive)('investment workflow live integration', () => {
  const suffix = randomUUID().replaceAll('-', '');
  const login = `eagleeye_workflow_test_${suffix}`;
  const password = `workflow-${suffix}`;
  const admin = new Pool({ connectionString: process.env.DATABASE_URL });
  const restricted = new Pool({
    connectionString: `postgres://${login}:${password}@localhost:5432/eagleeye`,
    max: 2,
  });
  let tenantId: string;
  let otherTenantId: string;
  let userId: string;
  let propertyId: string;
  let leadId: string;

  beforeAll(async () => {
    await admin.query(
      `CREATE ROLE ${login}
       LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS
       PASSWORD '${password}';`,
    );
    await admin.query(`GRANT eagleeye_runtime TO ${login};`);
    tenantId = (
      await admin.query<{ tenant_id: string }>(
        `INSERT INTO tenants(tenant_name, account_status)
         VALUES ($1, 'active') RETURNING tenant_id;`,
        [`Workflow integration ${suffix}`],
      )
    ).rows[0]!.tenant_id;
    otherTenantId = (
      await admin.query<{ tenant_id: string }>(
        `INSERT INTO tenants(tenant_name, account_status)
         VALUES ($1, 'active') RETURNING tenant_id;`,
        [`Workflow other ${suffix}`],
      )
    ).rows[0]!.tenant_id;
    userId = (
      await admin.query<{ user_id: string }>(
        `INSERT INTO users(tenant_id, email, full_name, status)
         VALUES ($1, $2, 'Workflow Reviewer', 'active') RETURNING user_id;`,
        [tenantId, `workflow-${suffix}@example.test`],
      )
    ).rows[0]!.user_id;
    const jurisdiction = (
      await admin.query<{ state_id: string; county_id: string }>(
        `SELECT state.state_id, county.county_id
         FROM states state JOIN counties county ON county.state_id = state.state_id
         WHERE state.state_code = 'LA' LIMIT 1;`,
      )
    ).rows[0]!;
    propertyId = (
      await admin.query<{ property_id: string }>(
        `INSERT INTO properties(
           state_id, county_id, normalized_address, state_code, property_type
         ) VALUES ($1, $2, $3, 'LA', 'single_family') RETURNING property_id;`,
        [jurisdiction.state_id, jurisdiction.county_id, `Workflow ${suffix}, LA`],
      )
    ).rows[0]!.property_id;
    leadId = (
      await admin.query<{ lead_id: string }>(
        `INSERT INTO leads(
           tenant_id, property_id, lead_status, priority, current_score, confidence_score
         ) VALUES ($1, $2, 'new', 'high', 82, 0.8) RETURNING lead_id;`,
        [tenantId, propertyId],
      )
    ).rows[0]!.lead_id;
  });

  afterAll(async () => {
    await restricted.end();
    await admin.query("SET session_replication_role = 'replica';");
    try {
      if (tenantId) {
        await admin.query('DELETE FROM alert_delivery_outbox WHERE tenant_id = $1;', [tenantId]);
        await admin.query('DELETE FROM lead_events WHERE tenant_id = $1;', [tenantId]);
        await admin.query('DELETE FROM deal_stage_events WHERE tenant_id = $1;', [tenantId]);
        await admin.query('DELETE FROM workflow_task_events WHERE tenant_id = $1;', [tenantId]);
        await admin.query('DELETE FROM alert_subscriptions WHERE tenant_id = $1;', [tenantId]);
        await admin.query('DELETE FROM workflow_tasks WHERE tenant_id = $1;', [tenantId]);
        await admin.query('DELETE FROM investment_review_cases WHERE tenant_id = $1;', [tenantId]);
        await admin.query('DELETE FROM deals WHERE tenant_id = $1;', [tenantId]);
        await admin.query('DELETE FROM leads WHERE tenant_id = $1;', [tenantId]);
        await admin.query('DELETE FROM audit_logs WHERE tenant_id = $1;', [tenantId]);
        await admin.query('DELETE FROM users WHERE tenant_id = $1;', [tenantId]);
      }
      if (propertyId)
        await admin.query('DELETE FROM properties WHERE property_id = $1;', [propertyId]);
      if (tenantId) await admin.query('DELETE FROM tenants WHERE tenant_id = $1;', [tenantId]);
      if (otherTenantId)
        await admin.query('DELETE FROM tenants WHERE tenant_id = $1;', [otherTenantId]);
    } finally {
      await admin.query("SET session_replication_role = 'origin';");
      await admin.query(`REVOKE eagleeye_runtime FROM ${login};`);
      await admin.query(`DROP ROLE IF EXISTS ${login};`);
      await admin.end();
    }
  });

  it('runs optimistic lead, deal, task, and human-review workflows under forced RLS', async () => {
    const service = new PostgresWorkflowService(
      new PostgresTenantTransactionRunner(new PostgresCoreDatabase(restricted)),
    );
    const audit = (action: string, resourceType: string): AuditRecord => ({
      tenantId,
      userId,
      actorType: 'user',
      action,
      resourceType,
      requestId: `${action}-${suffix}`,
      complianceRelevant: false,
      outcome: 'succeeded',
    });

    const subscription = await service.upsertAlertSubscription(
      {
        channel: 'email',
        destinationRef: 'secret://workflow/investor-email',
        minimumSeverity: 'high',
        enabled: true,
      },
      userId,
      audit('alert_subscription.update', 'alert_subscription'),
    );
    expect(subscription).toMatchObject({ channel: 'email', minimumSeverity: 'high' });
    expect(await service.listAlertSubscriptions(tenantId, userId)).toHaveLength(1);

    expect(await service.listLeads(tenantId, 'new', 10)).toHaveLength(1);
    const qualified = await service.updateLead(
      leadId,
      { status: 'qualified', expectedVersion: 1 },
      userId,
      audit('lead.update', 'lead'),
    );
    expect(qualified).toMatchObject({ status: 'qualified', version: 2 });

    const deal = await service.createDeal(
      leadId,
      { expectedLeadVersion: 2, targetOfferPrice: 150_000 },
      userId,
      audit('deal.create', 'deal'),
    );
    expect(deal).toMatchObject({ stage: 'underwriting', version: 1 });
    const advanced = await service.transitionDeal(
      deal.dealId,
      { expectedVersion: 1, stage: 'due_diligence', reason: 'Approved for diligence' },
      userId,
      audit('deal.stage.update', 'deal'),
    );
    expect(advanced).toMatchObject({ stage: 'due_diligence', version: 2 });
    await expect(
      service.transitionDeal(
        deal.dealId,
        { expectedVersion: 2, stage: 'acquired', reason: 'Invalid jump' },
        userId,
        audit('deal.stage.update', 'deal'),
      ),
    ).rejects.toMatchObject({ statusCode: 409 });

    const task = await service.createTask(
      { dealId: deal.dealId, title: 'Order title report', priority: 'high' },
      userId,
      audit('workflow_task.create', 'workflow_task'),
    );
    const completed = await service.updateTask(
      task.taskId,
      { status: 'completed', expectedVersion: 1 },
      userId,
      audit('workflow_task.update', 'workflow_task'),
    );
    expect(completed).toMatchObject({ status: 'completed', version: 2 });

    const review = await service.createReview(
      {
        propertyId,
        leadId,
        reviewType: 'offer',
        priority: 'high',
        evidence: { recommendedOffer: 150_000 },
      },
      audit('investment_review.create', 'investment_review'),
    );
    const decided = await service.decideReview(
      review.reviewCaseId,
      { decision: 'approved', notes: 'Approved after title review', expectedVersion: 1 },
      userId,
      audit('investment_review.decide', 'investment_review'),
    );
    expect(decided).toMatchObject({ status: 'approved', decidedByUserId: userId, version: 2 });

    expect(await service.listDeals(otherTenantId, undefined, 10)).toEqual([]);
    expect(await service.listReviews(otherTenantId, undefined, 10)).toEqual([]);

    const reports = new PostgresReportService(
      new PostgresTenantTransactionRunner(new PostgresCoreDatabase(restricted)),
    );
    const summary = await reports.summary(tenantId);
    expect(summary).toMatchObject({
      leads: { total: 1, converted: 1 },
      deals: { total: 1, active: 1 },
      tasks: { open: 0 },
      reviews: { open: 0 },
    });
    expect((await reports.opportunities(tenantId, { limit: 10 })).items).toHaveLength(1);
    expect((await reports.deals(tenantId, { limit: 10 })).items).toHaveLength(1);
    expect((await reports.opportunities(otherTenantId, { limit: 10 })).items).toEqual([]);
  });
});
