import { z } from 'zod';
import type {
  AlertResource,
  AlertSubscriptionResource,
  DealResource,
  InvestmentReviewCaseResource,
  LeadResource,
  WorkflowTaskResource,
} from '@eagleeye/shared';
import { API_ERROR_CODES } from '@eagleeye/shared';
import type { AuditRecord } from '../auth/audit.js';
import { ApiError, notFound } from '../errors.js';
import type { CoreDatabaseClient, TenantTransactionRunner } from './database.js';

const uuid = z.string().uuid();
const priority = z.enum(['low', 'medium', 'high', 'critical']);
const boundedText = (maximum: number) => z.string().trim().min(1).max(maximum);

export const workflowListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  status: z.string().trim().min(1).max(32).optional(),
});
export const workflowIdParamsSchema = z.object({ workflowId: uuid });
export const updateAlertSchema = z.object({
  status: z.enum(['read', 'dismissed']),
  expectedVersion: z.number().int().positive(),
});
export const upsertAlertSubscriptionSchema = z
  .object({
    channel: z.enum(['in_app', 'email', 'webhook']),
    destinationRef: z.string().trim().min(1).max(255).regex(/^\S+$/).nullable().optional(),
    minimumSeverity: z.enum(['medium', 'high', 'critical']).default('high'),
    enabled: z.boolean().default(true),
  })
  .refine(
    (input) => input.channel === 'in_app' || Boolean(input.destinationRef),
    'external channels require a destination reference',
  );
export const updateLeadSchema = z
  .object({
    status: z.enum(['new', 'qualified', 'under_review', 'dismissed']).optional(),
    priority: priority.nullable().optional(),
    assignedToUserId: uuid.nullable().optional(),
    dismissedReason: boundedText(1000).nullable().optional(),
    expectedVersion: z.number().int().positive(),
  })
  .refine(
    (input) =>
      input.status !== undefined ||
      input.priority !== undefined ||
      input.assignedToUserId !== undefined,
    'at least one lead change is required',
  )
  .refine(
    (input) => input.status !== 'dismissed' || Boolean(input.dismissedReason),
    'dismissed leads require a reason',
  );
export const createDealSchema = z.object({
  expectedLeadVersion: z.number().int().positive(),
  targetOfferPrice: z.number().nonnegative().nullable().optional(),
  ownerUserId: uuid.nullable().optional(),
});
export const transitionDealSchema = z.object({
  expectedVersion: z.number().int().positive(),
  stage: z.enum([
    'due_diligence',
    'offer_preparation',
    'offer_submitted',
    'under_contract',
    'closing',
    'acquired',
    'lost',
    'withdrawn',
  ]),
  reason: boundedText(1000).nullable().optional(),
});
export const createWorkflowTaskSchema = z
  .object({
    dealId: uuid.nullable().optional(),
    propertyId: uuid.nullable().optional(),
    assignedToUserId: uuid.nullable().optional(),
    taskType: boundedText(64).nullable().optional(),
    title: boundedText(200),
    description: boundedText(4000).nullable().optional(),
    priority: priority.nullable().optional(),
    dueAt: z.string().datetime().nullable().optional(),
  })
  .refine((input) => Boolean(input.dealId || input.propertyId), 'task parent is required');
export const updateWorkflowTaskSchema = z.object({
  status: z.enum(['open', 'in_progress', 'blocked', 'completed', 'cancelled']),
  assignedToUserId: uuid.nullable().optional(),
  priority: priority.nullable().optional(),
  dueAt: z.string().datetime().nullable().optional(),
  expectedVersion: z.number().int().positive(),
});
export const createReviewCaseSchema = z.object({
  propertyId: uuid,
  leadId: uuid.nullable().optional(),
  reviewType: z.enum(['investment_score', 'renovation', 'identity', 'risk', 'offer']),
  priority: priority.default('medium'),
  assignedToUserId: uuid.nullable().optional(),
  evidence: z.record(z.string(), z.unknown()).default({}),
  dueAt: z.string().datetime().nullable().optional(),
});
export const decideReviewCaseSchema = z.object({
  decision: z.enum(['approved', 'rejected', 'inspection_required']),
  notes: boundedText(4000),
  expectedVersion: z.number().int().positive(),
});

interface ItemRow extends Record<string, unknown> {
  item: unknown;
}

const alertProjection = `jsonb_build_object(
  'alertId', item.alert_id, 'propertyId', item.property_id, 'leadId', item.lead_id,
  'status', item.status, 'severity', item.severity, 'score', item.score,
  'confidenceScore', item.confidence_score, 'title', item.title, 'reason', item.reason,
  'createdAt', item.created_at, 'version', item.version
)`;
const subscriptionProjection = `jsonb_build_object(
  'alertSubscriptionId', item.alert_subscription_id, 'channel', item.channel,
  'destinationRef', item.destination_ref, 'minimumSeverity', item.minimum_severity,
  'enabled', item.enabled, 'updatedAt', item.updated_at
)`;
const leadProjection = `jsonb_build_object(
  'leadId', item.lead_id, 'propertyId', item.property_id,
  'assignedToUserId', item.assigned_to_user_id, 'status', item.lead_status,
  'priority', item.priority, 'currentScore', item.current_score,
  'confidenceScore', item.confidence_score, 'sourceReason', item.source_reason,
  'discoveredAt', item.discovered_at, 'updatedAt', item.updated_at, 'version', item.version
)`;
const dealProjection = `jsonb_build_object(
  'dealId', item.deal_id, 'leadId', item.lead_id, 'propertyId', item.property_id,
  'stage', item.deal_stage, 'targetOfferPrice', item.target_offer_price,
  'approvedOfferPrice', item.approved_offer_price, 'submittedOfferPrice', item.submitted_offer_price,
  'acceptedPrice', item.accepted_price, 'acquisitionStatus', item.acquisition_status,
  'ownerUserId', item.owner_user_id, 'updatedAt', item.updated_at, 'version', item.version
)`;
const taskProjection = `jsonb_build_object(
  'taskId', item.task_id, 'dealId', item.deal_id, 'propertyId', item.property_id,
  'assignedToUserId', item.assigned_to_user_id, 'taskType', item.task_type,
  'title', item.title, 'description', item.description, 'status', item.status,
  'priority', item.priority, 'dueAt', item.due_at, 'completedAt', item.completed_at,
  'version', item.version
)`;
const reviewProjection = `jsonb_build_object(
  'reviewCaseId', item.investment_review_case_id, 'propertyId', item.property_id,
  'leadId', item.lead_id, 'reviewType', item.review_type, 'status', item.status,
  'priority', item.priority, 'assignedToUserId', item.assigned_to_user_id,
  'evidence', item.evidence, 'decisionNotes', item.decision_notes,
  'decidedByUserId', item.decided_by_user_id, 'decidedAt', item.decided_at,
  'dueAt', item.due_at, 'version', item.version
)`;

async function list<T>(
  transactions: TenantTransactionRunner,
  tenantId: string,
  table: string,
  projection: string,
  statusColumn: string,
  status: string | undefined,
  limit: number,
): Promise<T[]> {
  return transactions.read(tenantId, async (client) => {
    const result = await client.query<ItemRow>(
      `SELECT ${projection} AS item FROM ${table} item
       WHERE ($1::text IS NULL OR item.${statusColumn} = $1)
       ORDER BY item.updated_at DESC, item.${table === 'workflow_tasks' ? 'task_id' : table === 'investment_review_cases' ? 'investment_review_case_id' : table.slice(0, -1) + '_id'} DESC
       LIMIT $2;`,
      [status ?? null, limit],
    );
    return result.rows.map((row) => row.item as T);
  });
}

async function one<T>(
  client: CoreDatabaseClient,
  table: string,
  idColumn: string,
  id: string,
  projection: string,
): Promise<T> {
  const result = await client.query<ItemRow>(
    `SELECT ${projection} AS item FROM ${table} item WHERE item.${idColumn} = $1;`,
    [id],
  );
  if (!result.rows[0]) throw notFound();
  return result.rows[0].item as T;
}

export interface WorkflowService {
  listAlertSubscriptions(tenantId: string, userId: string): Promise<AlertSubscriptionResource[]>;
  upsertAlertSubscription(
    input: z.infer<typeof upsertAlertSubscriptionSchema>,
    userId: string,
    audit: AuditRecord,
  ): Promise<AlertSubscriptionResource>;
  listAlerts(tenantId: string, status: string | undefined, limit: number): Promise<AlertResource[]>;
  updateAlert(
    id: string,
    input: z.infer<typeof updateAlertSchema>,
    audit: AuditRecord,
  ): Promise<AlertResource>;
  listLeads(tenantId: string, status: string | undefined, limit: number): Promise<LeadResource[]>;
  updateLead(
    id: string,
    input: z.infer<typeof updateLeadSchema>,
    actorUserId: string,
    audit: AuditRecord,
  ): Promise<LeadResource>;
  createDeal(
    leadId: string,
    input: z.infer<typeof createDealSchema>,
    actorUserId: string,
    audit: AuditRecord,
  ): Promise<DealResource>;
  listDeals(tenantId: string, status: string | undefined, limit: number): Promise<DealResource[]>;
  transitionDeal(
    id: string,
    input: z.infer<typeof transitionDealSchema>,
    actorUserId: string,
    audit: AuditRecord,
  ): Promise<DealResource>;
  listTasks(
    tenantId: string,
    status: string | undefined,
    limit: number,
  ): Promise<WorkflowTaskResource[]>;
  createTask(
    input: z.infer<typeof createWorkflowTaskSchema>,
    actorUserId: string,
    audit: AuditRecord,
  ): Promise<WorkflowTaskResource>;
  updateTask(
    id: string,
    input: z.infer<typeof updateWorkflowTaskSchema>,
    actorUserId: string,
    audit: AuditRecord,
  ): Promise<WorkflowTaskResource>;
  listReviews(
    tenantId: string,
    status: string | undefined,
    limit: number,
  ): Promise<InvestmentReviewCaseResource[]>;
  createReview(
    input: z.infer<typeof createReviewCaseSchema>,
    audit: AuditRecord,
  ): Promise<InvestmentReviewCaseResource>;
  decideReview(
    id: string,
    input: z.infer<typeof decideReviewCaseSchema>,
    actorUserId: string,
    audit: AuditRecord,
  ): Promise<InvestmentReviewCaseResource>;
}

export class PostgresWorkflowService implements WorkflowService {
  public constructor(private readonly transactions: TenantTransactionRunner) {}

  public listAlerts(tenantId: string, status: string | undefined, limit: number) {
    return list<AlertResource>(
      this.transactions,
      tenantId,
      'alerts',
      alertProjection,
      'status',
      status,
      limit,
    );
  }

  public listAlertSubscriptions(tenantId: string, userId: string) {
    return this.transactions.read(tenantId, async (client) => {
      const result = await client.query<ItemRow>(
        `SELECT ${subscriptionProjection} AS item
         FROM alert_subscriptions item
         WHERE item.user_id = $1
         ORDER BY item.channel;`,
        [userId],
      );
      return result.rows.map((row) => row.item as AlertSubscriptionResource);
    });
  }

  public upsertAlertSubscription(
    input: z.infer<typeof upsertAlertSubscriptionSchema>,
    userId: string,
    audit: AuditRecord,
  ) {
    return this.transactions.mutate(
      audit,
      async (client) => {
        const result = await client.query<{ alert_subscription_id: string }>(
          `INSERT INTO alert_subscriptions(
             tenant_id, user_id, channel, destination_ref, minimum_severity, enabled
           ) VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (tenant_id, user_id, channel) DO UPDATE SET
             destination_ref = EXCLUDED.destination_ref,
             minimum_severity = EXCLUDED.minimum_severity,
             enabled = EXCLUDED.enabled,
             updated_at = clock_timestamp()
           RETURNING alert_subscription_id;`,
          [
            audit.tenantId,
            userId,
            input.channel,
            input.destinationRef ?? null,
            input.minimumSeverity,
            input.enabled,
          ],
        );
        return one<AlertSubscriptionResource>(
          client,
          'alert_subscriptions',
          'alert_subscription_id',
          result.rows[0]!.alert_subscription_id,
          subscriptionProjection,
        );
      },
      (item) => item.alertSubscriptionId,
    );
  }

  public updateAlert(id: string, input: z.infer<typeof updateAlertSchema>, audit: AuditRecord) {
    return this.transactions.mutate(
      audit,
      async (client) => {
        const result = await client.query(
          `UPDATE alerts SET status = $2,
             read_at = CASE WHEN $2 = 'read' THEN clock_timestamp() ELSE NULL END,
             dismissed_at = CASE WHEN $2 = 'dismissed' THEN clock_timestamp() ELSE NULL END,
             updated_at = clock_timestamp(), version = version + 1
           WHERE alert_id = $1 AND version = $3 RETURNING alert_id;`,
          [id, input.status, input.expectedVersion],
        );
        if (result.rowCount === 0) throw conflict('Alert version conflict');
        return one<AlertResource>(client, 'alerts', 'alert_id', id, alertProjection);
      },
      (item) => item.alertId,
    );
  }

  public listLeads(tenantId: string, status: string | undefined, limit: number) {
    return list<LeadResource>(
      this.transactions,
      tenantId,
      'leads',
      leadProjection,
      'lead_status',
      status,
      limit,
    );
  }

  public updateLead(
    id: string,
    input: z.infer<typeof updateLeadSchema>,
    actorUserId: string,
    audit: AuditRecord,
  ) {
    return this.transactions.mutate(
      audit,
      async (client) => {
        const before = await one<LeadResource>(client, 'leads', 'lead_id', id, leadProjection);
        const result = await client.query(
          `UPDATE leads SET
             lead_status = CASE WHEN $2 THEN $3 ELSE lead_status END,
             priority = CASE WHEN $4 THEN $5 ELSE priority END,
             assigned_to_user_id = CASE WHEN $6 THEN $7 ELSE assigned_to_user_id END,
             dismissed_reason = CASE WHEN $3 = 'dismissed' THEN $8 ELSE dismissed_reason END,
             last_reviewed_at = clock_timestamp(), updated_at = clock_timestamp(),
             version = version + 1
           WHERE lead_id = $1 AND version = $9 RETURNING lead_id;`,
          [
            id,
            input.status !== undefined,
            input.status ?? null,
            input.priority !== undefined,
            input.priority ?? null,
            input.assignedToUserId !== undefined,
            input.assignedToUserId ?? null,
            input.dismissedReason ?? null,
            input.expectedVersion,
          ],
        );
        if (result.rowCount === 0) throw conflict('Lead version conflict');
        const item = await one<LeadResource>(client, 'leads', 'lead_id', id, leadProjection);
        await client.query(
          `INSERT INTO lead_events(
             tenant_id, lead_id, event_type, previous_value, new_value, actor_user_id
           ) VALUES ($1, $2, 'status_changed', $3, $4, $5);`,
          [audit.tenantId, id, before, item, actorUserId],
        );
        return item;
      },
      (item) => item.leadId,
    );
  }

  public createDeal(
    leadId: string,
    input: z.infer<typeof createDealSchema>,
    actorUserId: string,
    audit: AuditRecord,
  ) {
    return this.transactions.mutate(
      audit,
      async (client) => {
        const lead = await client.query<{
          property_id: string;
          lead_status: string;
          version: string | number;
        }>('SELECT property_id, lead_status, version FROM leads WHERE lead_id = $1 FOR UPDATE;', [
          leadId,
        ]);
        const row = lead.rows[0];
        if (!row) throw notFound('Lead not found');
        if (Number(row.version) !== input.expectedLeadVersion)
          throw conflict('Lead version conflict');
        if (row.lead_status === 'converted' || row.lead_status === 'dismissed') {
          throw conflict('Lead cannot be converted');
        }
        const inserted = await client.query<{ deal_id: string }>(
          `INSERT INTO deals(
             tenant_id, lead_id, property_id, deal_stage, target_offer_price,
             acquisition_status, owner_user_id
           ) VALUES ($1, $2, $3, 'underwriting', $4, 'active', $5)
           RETURNING deal_id;`,
          [
            audit.tenantId,
            leadId,
            row.property_id,
            input.targetOfferPrice ?? null,
            input.ownerUserId ?? actorUserId,
          ],
        );
        const dealId = inserted.rows[0]!.deal_id;
        await client.query(
          `UPDATE leads SET lead_status = 'converted', version = version + 1,
             updated_at = clock_timestamp() WHERE lead_id = $1;`,
          [leadId],
        );
        await client.query(
          `INSERT INTO lead_events(
             tenant_id, lead_id, event_type, previous_value, new_value, actor_user_id
           ) VALUES ($1, $2, 'status_changed', $3, $4, $5);`,
          [
            audit.tenantId,
            leadId,
            { status: row.lead_status },
            { status: 'converted', dealId },
            actorUserId,
          ],
        );
        await client.query(
          `INSERT INTO deal_stage_events(tenant_id, deal_id, new_stage, actor_user_id)
           VALUES ($1, $2, 'underwriting', $3);`,
          [audit.tenantId, dealId, actorUserId],
        );
        return one<DealResource>(client, 'deals', 'deal_id', dealId, dealProjection);
      },
      (item) => item.dealId,
    );
  }

  public listDeals(tenantId: string, status: string | undefined, limit: number) {
    return list<DealResource>(
      this.transactions,
      tenantId,
      'deals',
      dealProjection,
      'deal_stage',
      status,
      limit,
    );
  }

  public transitionDeal(
    id: string,
    input: z.infer<typeof transitionDealSchema>,
    actorUserId: string,
    audit: AuditRecord,
  ) {
    return this.transactions.mutate(
      audit,
      async (client) => {
        try {
          await client.query('SELECT transition_deal_stage($1, $2, $3, $4, $5);', [
            id,
            input.expectedVersion,
            input.stage,
            input.reason ?? null,
            actorUserId,
          ]);
        } catch (error) {
          if (error instanceof Error && /transition|version conflict/.test(error.message)) {
            throw conflict('Invalid or conflicting deal transition');
          }
          throw error;
        }
        return one<DealResource>(client, 'deals', 'deal_id', id, dealProjection);
      },
      (item) => item.dealId,
    );
  }

  public listTasks(tenantId: string, status: string | undefined, limit: number) {
    return list<WorkflowTaskResource>(
      this.transactions,
      tenantId,
      'workflow_tasks',
      taskProjection,
      'status',
      status,
      limit,
    );
  }

  public createTask(
    input: z.infer<typeof createWorkflowTaskSchema>,
    actorUserId: string,
    audit: AuditRecord,
  ) {
    return this.transactions.mutate(
      audit,
      async (client) => {
        const inserted = await client.query<{ task_id: string }>(
          `INSERT INTO workflow_tasks(
             tenant_id, deal_id, property_id, assigned_to_user_id, task_type, title,
             description, status, priority, due_at, created_by_user_id
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'open', $8, $9, $10)
           RETURNING task_id;`,
          [
            audit.tenantId,
            input.dealId ?? null,
            input.propertyId ?? null,
            input.assignedToUserId ?? null,
            input.taskType ?? null,
            input.title,
            input.description ?? null,
            input.priority ?? null,
            input.dueAt ?? null,
            actorUserId,
          ],
        );
        const id = inserted.rows[0]!.task_id;
        await client.query(
          `INSERT INTO workflow_task_events(tenant_id, task_id, event_type, changes, actor_user_id)
           VALUES ($1, $2, 'created', $3, $4);`,
          [audit.tenantId, id, input, actorUserId],
        );
        return one<WorkflowTaskResource>(client, 'workflow_tasks', 'task_id', id, taskProjection);
      },
      (item) => item.taskId,
    );
  }

  public updateTask(
    id: string,
    input: z.infer<typeof updateWorkflowTaskSchema>,
    actorUserId: string,
    audit: AuditRecord,
  ) {
    return this.transactions.mutate(
      audit,
      async (client) => {
        const result = await client.query(
          `UPDATE workflow_tasks SET status = $2,
             assigned_to_user_id = CASE WHEN $3 THEN $4 ELSE assigned_to_user_id END,
             priority = CASE WHEN $5 THEN $6 ELSE priority END,
             due_at = CASE WHEN $7 THEN $8 ELSE due_at END,
             completed_at = CASE WHEN $2 = 'completed' THEN clock_timestamp() ELSE NULL END,
             updated_at = clock_timestamp(), version = version + 1
           WHERE task_id = $1 AND version = $9 RETURNING task_id;`,
          [
            id,
            input.status,
            input.assignedToUserId !== undefined,
            input.assignedToUserId ?? null,
            input.priority !== undefined,
            input.priority ?? null,
            input.dueAt !== undefined,
            input.dueAt ?? null,
            input.expectedVersion,
          ],
        );
        if (result.rowCount === 0) throw conflict('Task version conflict');
        await client.query(
          `INSERT INTO workflow_task_events(tenant_id, task_id, event_type, changes, actor_user_id)
           VALUES ($1, $2, $3, $4, $5);`,
          [
            audit.tenantId,
            id,
            input.status === 'completed'
              ? 'completed'
              : input.status === 'cancelled'
                ? 'cancelled'
                : 'updated',
            input,
            actorUserId,
          ],
        );
        return one<WorkflowTaskResource>(client, 'workflow_tasks', 'task_id', id, taskProjection);
      },
      (item) => item.taskId,
    );
  }

  public listReviews(tenantId: string, status: string | undefined, limit: number) {
    return list<InvestmentReviewCaseResource>(
      this.transactions,
      tenantId,
      'investment_review_cases',
      reviewProjection,
      'status',
      status,
      limit,
    );
  }

  public createReview(input: z.infer<typeof createReviewCaseSchema>, audit: AuditRecord) {
    return this.transactions.mutate(
      audit,
      async (client) => {
        const inserted = await client.query<{ investment_review_case_id: string }>(
          `INSERT INTO investment_review_cases(
             tenant_id, property_id, lead_id, review_type, priority,
             assigned_to_user_id, evidence, due_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING investment_review_case_id;`,
          [
            audit.tenantId,
            input.propertyId,
            input.leadId ?? null,
            input.reviewType,
            input.priority,
            input.assignedToUserId ?? null,
            input.evidence,
            input.dueAt ?? null,
          ],
        );
        const id = inserted.rows[0]!.investment_review_case_id;
        return one<InvestmentReviewCaseResource>(
          client,
          'investment_review_cases',
          'investment_review_case_id',
          id,
          reviewProjection,
        );
      },
      (item) => item.reviewCaseId,
    );
  }

  public decideReview(
    id: string,
    input: z.infer<typeof decideReviewCaseSchema>,
    actorUserId: string,
    audit: AuditRecord,
  ) {
    return this.transactions.mutate(
      audit,
      async (client) => {
        const result = await client.query(
          `UPDATE investment_review_cases SET status = $2, decision_notes = $3,
             decided_by_user_id = $4, decided_at = clock_timestamp(),
             updated_at = clock_timestamp(), version = version + 1
           WHERE investment_review_case_id = $1
             AND status IN ('open', 'in_review') AND version = $5
           RETURNING investment_review_case_id;`,
          [id, input.decision, input.notes, actorUserId, input.expectedVersion],
        );
        if (result.rowCount === 0) throw conflict('Review version conflict');
        return one<InvestmentReviewCaseResource>(
          client,
          'investment_review_cases',
          'investment_review_case_id',
          id,
          reviewProjection,
        );
      },
      (item) => item.reviewCaseId,
    );
  }
}

function conflict(message: string): ApiError {
  return new ApiError(409, API_ERROR_CODES.CONFLICT, message);
}
