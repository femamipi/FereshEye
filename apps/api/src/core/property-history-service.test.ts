import { describe, expect, it, vi } from 'vitest';
import type { CoreDatabaseClient, TenantTransactionRunner } from './database.js';
import { PostgresPropertyHistoryService, timelineQuerySchema } from './property-history-service.js';

describe('property history service', () => {
  it('bounds timeline requests', () => {
    expect(timelineQuerySchema.parse({}).limit).toBe(100);
    expect(() => timelineQuerySchema.parse({ limit: 251 })).toThrow();
  });

  it('aggregates safe history projections in deterministic order', async () => {
    const query = vi.fn(async () => ({
      rows: [
        {
          event_id: 'event-1',
          event_type: 'foreclosure',
          occurred_at: '2026-07-24T12:00:00.000Z',
          summary: 'Foreclosure event',
          details: { status: 'active' },
        },
      ],
      rowCount: 1,
    }));
    const client = { query, release: vi.fn() } as unknown as CoreDatabaseClient;
    const transactions: TenantTransactionRunner = {
      read: vi.fn(async (_tenant, work) => work(client)),
      mutate: vi.fn(),
    };
    const service = new PostgresPropertyHistoryService(transactions);

    const events = await service.getTimeline('tenant-1', 'property-1', 50);

    expect(events[0]).toMatchObject({
      eventType: 'foreclosure',
      occurredAt: '2026-07-24T12:00:00.000Z',
    });
    const sql = query.mock.calls[0]?.[0] as string;
    expect(sql).toContain('UNION ALL');
    expect(sql).toContain('ORDER BY occurred_at DESC, event_id DESC');
    expect(sql).not.toContain('raw_payload');
    expect(query.mock.calls[0]?.[1]).toEqual(['property-1', 50]);
  });
});
