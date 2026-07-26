import { z } from 'zod';
import type {
  AcquisitionSummaryResource,
  DealExportResource,
  ExportPage,
  OpportunityExportResource,
} from '@eagleeye/shared';
import type { TenantTransactionRunner } from './database.js';

export const exportQuerySchema = z.object({
  stateCode: z.enum(['LA', 'CA']).optional(),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(250),
});

export const opportunityExportQuerySchema = exportQuerySchema.extend({
  minScore: z.coerce.number().min(0).max(100).optional(),
});

interface SummaryRow {
  generated_at: Date | string;
  alert_total: string | number;
  alert_unread: string | number;
  alert_critical: string | number;
  lead_total: string | number;
  lead_new: string | number;
  lead_qualified: string | number;
  lead_converted: string | number;
  lead_dismissed: string | number;
  deal_total: string | number;
  deal_active: string | number;
  deal_acquired: string | number;
  deal_lost: string | number;
  deal_withdrawn: string | number;
  active_target_offer_total: string | number;
  acquired_price_total: string | number;
  task_open: string | number;
  task_blocked: string | number;
  task_overdue: string | number;
  review_open: string | number;
  review_critical: string | number;
}

interface OpportunityRow {
  lead_id: string;
  property_id: string;
  normalized_address: string;
  city: string | null;
  state_code: 'LA' | 'CA';
  postal_code: string | null;
  property_type: OpportunityExportResource['propertyType'];
  lead_status: OpportunityExportResource['leadStatus'];
  priority: OpportunityExportResource['priority'];
  current_score: string | number | null;
  confidence_score: string | number | null;
  discovered_at: Date | string;
  deal_stage: OpportunityExportResource['dealStage'];
  target_offer_price: string | number | null;
}

interface DealRow {
  deal_id: string;
  lead_id: string;
  property_id: string;
  normalized_address: string;
  city: string | null;
  state_code: 'LA' | 'CA';
  deal_stage: DealExportResource['dealStage'];
  target_offer_price: string | number | null;
  approved_offer_price: string | number | null;
  submitted_offer_price: string | number | null;
  accepted_price: string | number | null;
  acquisition_status: string | null;
  owner_user_id: string | null;
  updated_at: Date | string;
}

export interface ReportService {
  summary(tenantId: string): Promise<AcquisitionSummaryResource>;
  opportunities(
    tenantId: string,
    input: z.infer<typeof opportunityExportQuerySchema>,
  ): Promise<ExportPage<OpportunityExportResource>>;
  deals(
    tenantId: string,
    input: z.infer<typeof exportQuerySchema>,
  ): Promise<ExportPage<DealExportResource>>;
}

export class PostgresReportService implements ReportService {
  public constructor(private readonly transactions: TenantTransactionRunner) {}

  public summary(tenantId: string): Promise<AcquisitionSummaryResource> {
    return this.transactions.read(tenantId, async (client) => {
      const result = await client.query<SummaryRow>(
        `SELECT clock_timestamp() AS generated_at,
           (SELECT count(*) FROM alerts) AS alert_total,
           (SELECT count(*) FROM alerts WHERE status = 'unread') AS alert_unread,
           (SELECT count(*) FROM alerts WHERE severity = 'critical') AS alert_critical,
           (SELECT count(*) FROM leads) AS lead_total,
           (SELECT count(*) FROM leads WHERE lead_status = 'new') AS lead_new,
           (SELECT count(*) FROM leads WHERE lead_status = 'qualified') AS lead_qualified,
           (SELECT count(*) FROM leads WHERE lead_status = 'converted') AS lead_converted,
           (SELECT count(*) FROM leads WHERE lead_status = 'dismissed') AS lead_dismissed,
           (SELECT count(*) FROM deals) AS deal_total,
           (SELECT count(*) FROM deals
              WHERE deal_stage NOT IN ('acquired', 'lost', 'withdrawn')) AS deal_active,
           (SELECT count(*) FROM deals WHERE deal_stage = 'acquired') AS deal_acquired,
           (SELECT count(*) FROM deals WHERE deal_stage = 'lost') AS deal_lost,
           (SELECT count(*) FROM deals WHERE deal_stage = 'withdrawn') AS deal_withdrawn,
           (SELECT coalesce(sum(target_offer_price), 0) FROM deals
              WHERE deal_stage NOT IN ('acquired', 'lost', 'withdrawn'))
             AS active_target_offer_total,
           (SELECT coalesce(sum(accepted_price), 0) FROM deals WHERE deal_stage = 'acquired')
             AS acquired_price_total,
           (SELECT count(*) FROM workflow_tasks
              WHERE status IN ('open', 'in_progress', 'blocked')) AS task_open,
           (SELECT count(*) FROM workflow_tasks WHERE status = 'blocked') AS task_blocked,
           (SELECT count(*) FROM workflow_tasks
              WHERE status IN ('open', 'in_progress', 'blocked')
                AND due_at < clock_timestamp()) AS task_overdue,
           (SELECT count(*) FROM investment_review_cases
              WHERE status IN ('open', 'in_review')) AS review_open,
           (SELECT count(*) FROM investment_review_cases
              WHERE status IN ('open', 'in_review') AND priority = 'critical') AS review_critical;`,
      );
      return summaryResource(result.rows[0]!);
    });
  }

  public opportunities(
    tenantId: string,
    input: z.infer<typeof opportunityExportQuerySchema>,
  ): Promise<ExportPage<OpportunityExportResource>> {
    return this.transactions.read(tenantId, async (client) => {
      const result = await client.query<OpportunityRow>(
        `SELECT l.lead_id, l.property_id, p.normalized_address, p.city, p.state_code,
                p.postal_code, p.property_type, l.lead_status, l.priority, l.current_score,
                l.confidence_score, l.discovered_at, latest_deal.deal_stage,
                latest_deal.target_offer_price
         FROM leads l
         JOIN properties p ON p.property_id = l.property_id
         LEFT JOIN LATERAL (
           SELECT d.deal_stage, d.target_offer_price
           FROM deals d
           WHERE d.lead_id = l.lead_id
           ORDER BY d.updated_at DESC, d.deal_id DESC
           LIMIT 1
         ) latest_deal ON true
         WHERE ($1::text IS NULL OR p.state_code = $1)
           AND ($2::numeric IS NULL OR l.current_score >= $2)
           AND ($3::uuid IS NULL OR l.lead_id > $3)
         ORDER BY l.lead_id
         LIMIT $4;`,
        [input.stateCode ?? null, input.minScore ?? null, input.cursor ?? null, input.limit + 1],
      );
      return page(result.rows, input.limit, (row) => row.lead_id, opportunityResource);
    });
  }

  public deals(
    tenantId: string,
    input: z.infer<typeof exportQuerySchema>,
  ): Promise<ExportPage<DealExportResource>> {
    return this.transactions.read(tenantId, async (client) => {
      const result = await client.query<DealRow>(
        `SELECT d.deal_id, d.lead_id, d.property_id, p.normalized_address, p.city,
                p.state_code, d.deal_stage, d.target_offer_price, d.approved_offer_price,
                d.submitted_offer_price, d.accepted_price, d.acquisition_status,
                d.owner_user_id, d.updated_at
         FROM deals d
         JOIN properties p ON p.property_id = d.property_id
         WHERE ($1::text IS NULL OR p.state_code = $1)
           AND ($2::uuid IS NULL OR d.deal_id > $2)
         ORDER BY d.deal_id
         LIMIT $3;`,
        [input.stateCode ?? null, input.cursor ?? null, input.limit + 1],
      );
      return page(result.rows, input.limit, (row) => row.deal_id, dealResource);
    });
  }
}

function summaryResource(row: SummaryRow): AcquisitionSummaryResource {
  const leads = number(row.lead_total);
  const converted = number(row.lead_converted);
  const acquired = number(row.deal_acquired);
  const lost = number(row.deal_lost);
  return {
    generatedAt: iso(row.generated_at),
    alerts: {
      total: number(row.alert_total),
      unread: number(row.alert_unread),
      critical: number(row.alert_critical),
    },
    leads: {
      total: leads,
      new: number(row.lead_new),
      qualified: number(row.lead_qualified),
      converted,
      dismissed: number(row.lead_dismissed),
    },
    deals: {
      total: number(row.deal_total),
      active: number(row.deal_active),
      acquired,
      lost,
      withdrawn: number(row.deal_withdrawn),
      activeTargetOfferTotal: number(row.active_target_offer_total),
      acquiredPriceTotal: number(row.acquired_price_total),
    },
    tasks: {
      open: number(row.task_open),
      blocked: number(row.task_blocked),
      overdue: number(row.task_overdue),
    },
    reviews: {
      open: number(row.review_open),
      critical: number(row.review_critical),
    },
    conversionRate: leads === 0 ? null : converted / leads,
    winRate: acquired + lost === 0 ? null : acquired / (acquired + lost),
  };
}

function opportunityResource(row: OpportunityRow): OpportunityExportResource {
  return {
    leadId: row.lead_id,
    propertyId: row.property_id,
    normalizedAddress: row.normalized_address,
    city: row.city,
    stateCode: row.state_code,
    postalCode: row.postal_code,
    propertyType: row.property_type,
    leadStatus: row.lead_status,
    priority: row.priority,
    score: nullableNumber(row.current_score),
    confidenceScore: nullableNumber(row.confidence_score),
    discoveredAt: iso(row.discovered_at),
    dealStage: row.deal_stage,
    targetOfferPrice: nullableNumber(row.target_offer_price),
  };
}

function dealResource(row: DealRow): DealExportResource {
  return {
    dealId: row.deal_id,
    leadId: row.lead_id,
    propertyId: row.property_id,
    normalizedAddress: row.normalized_address,
    city: row.city,
    stateCode: row.state_code,
    dealStage: row.deal_stage,
    targetOfferPrice: nullableNumber(row.target_offer_price),
    approvedOfferPrice: nullableNumber(row.approved_offer_price),
    submittedOfferPrice: nullableNumber(row.submitted_offer_price),
    acceptedPrice: nullableNumber(row.accepted_price),
    acquisitionStatus: row.acquisition_status,
    ownerUserId: row.owner_user_id,
    updatedAt: iso(row.updated_at),
  };
}

function page<Row, Resource>(
  rows: Row[],
  limit: number,
  id: (row: Row) => string,
  map: (row: Row) => Resource,
): ExportPage<Resource> {
  const hasMore = rows.length > limit;
  const selected = hasMore ? rows.slice(0, limit) : rows;
  return {
    items: selected.map(map),
    nextCursor: hasMore && selected.length > 0 ? id(selected[selected.length - 1]!) : null,
  };
}

function number(value: string | number): number {
  return Number(value);
}

function nullableNumber(value: string | number | null): number | null {
  return value === null ? null : Number(value);
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
