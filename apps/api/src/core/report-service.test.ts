import { describe, expect, it, vi } from 'vitest';
import type { CoreDatabaseClient, TenantTransactionRunner } from './database.js';
import { PostgresReportService, opportunityExportQuerySchema } from './report-service.js';

function runner(rows: unknown[]): {
  transactions: TenantTransactionRunner;
  query: ReturnType<typeof vi.fn>;
} {
  const query = vi.fn(async () => ({ rows, rowCount: rows.length }));
  const client = { query, release: vi.fn() } as unknown as CoreDatabaseClient;
  return {
    query,
    transactions: {
      read: vi.fn(async (_tenantId, work) => work(client)),
      mutate: vi.fn(),
    },
  };
}

describe('report service', () => {
  it('maps acquisition summary counts and derived rates', async () => {
    const { transactions } = runner([
      {
        generated_at: '2026-07-25T12:00:00.000Z',
        alert_total: '4',
        alert_unread: '2',
        alert_critical: '1',
        lead_total: '5',
        lead_new: '1',
        lead_qualified: '2',
        lead_converted: '2',
        lead_dismissed: '0',
        deal_total: '3',
        deal_active: '1',
        deal_acquired: '1',
        deal_lost: '1',
        deal_withdrawn: '0',
        active_target_offer_total: '150000.00',
        acquired_price_total: '142000.00',
        task_open: '3',
        task_blocked: '1',
        task_overdue: '1',
        review_open: '2',
        review_critical: '1',
      },
    ]);
    const summary = await new PostgresReportService(transactions).summary('tenant');

    expect(summary).toMatchObject({
      leads: { total: 5, converted: 2 },
      deals: { active: 1, acquiredPriceTotal: 142000 },
      conversionRate: 0.4,
      winRate: 0.5,
    });
  });

  it('uses one extra keyset row to produce a stable next cursor', async () => {
    const rows = [1, 2, 3].map((index) => ({
      lead_id: `a1000000-0000-4000-8000-00000000000${index}`,
      property_id: `51000000-0000-4000-8000-00000000000${index}`,
      normalized_address: `${index} Main St`,
      city: 'Baton Rouge',
      state_code: 'LA',
      postal_code: '70801',
      property_type: 'single_family',
      lead_status: 'new',
      priority: 'high',
      current_score: '80',
      confidence_score: '0.8',
      discovered_at: '2026-07-25T12:00:00.000Z',
      deal_stage: null,
      target_offer_price: null,
    }));
    const { transactions, query } = runner(rows);
    const result = await new PostgresReportService(transactions).opportunities('tenant', {
      stateCode: 'LA',
      minScore: 70,
      limit: 2,
    });

    expect(result.items).toHaveLength(2);
    expect(result.nextCursor).toBe(rows[1]!.lead_id);
    expect(query.mock.calls[0]![1]).toEqual(['LA', 70, null, 3]);
  });

  it('bounds export pages to one thousand rows', () => {
    expect(opportunityExportQuerySchema.safeParse({ limit: 1001 }).success).toBe(false);
    expect(opportunityExportQuerySchema.parse({ limit: 1000 }).limit).toBe(1000);
  });
});
