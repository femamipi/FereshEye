import { describe, expect, it, vi } from 'vitest';
import type { CoreDatabaseClient, TenantTransactionRunner } from './database.js';
import { listingHistoryQuerySchema, PostgresListingService } from './listing-service.js';

describe('listing service', () => {
  it('bounds listing history requests', () => {
    expect(listingHistoryQuerySchema.parse({}).limit).toBe(100);
    expect(() => listingHistoryQuerySchema.parse({ limit: 300 })).toThrow();
  });

  it('loads listing, price, and status history without licensed private fields', async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const client = { query, release: vi.fn() } as unknown as CoreDatabaseClient;
    const transactions: TenantTransactionRunner = {
      read: vi.fn(async (_tenant, work) => work(client)),
      mutate: vi.fn(),
    };

    const history = await new PostgresListingService(transactions).history(
      'tenant-1',
      'property-1',
      100,
    );

    expect(history).toEqual({ listings: [], priceHistory: [], statusHistory: [] });
    expect(query).toHaveBeenCalledTimes(3);
    const sql = query.mock.calls.map((call) => call[0] as string).join('\n');
    expect(sql).toContain('FROM mls_listings');
    expect(sql).toContain('FROM mls_price_history');
    expect(sql).toContain('FROM listing_status_history');
    expect(sql).not.toContain('private_remarks');
    expect(sql).not.toContain('raw_listing_payload');
  });
});
