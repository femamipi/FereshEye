import { describe, expect, it, vi } from 'vitest';
import type { CoreDatabaseClient, TenantTransactionRunner } from './database.js';
import {
  ownerPortfolioQuerySchema,
  ownerSearchQuerySchema,
  PostgresOwnerService,
} from './owner-service.js';

describe('owner service', () => {
  it('requires a meaningful bounded search query', () => {
    expect(() => ownerSearchQuerySchema.parse({ query: 'A' })).toThrow();
    expect(() => ownerSearchQuerySchema.parse({ query: 'Smith', limit: 101 })).toThrow();
    expect(ownerPortfolioQuerySchema.parse({}).limit).toBe(25);
    expect(() => ownerPortfolioQuerySchema.parse({ limit: 101 })).toThrow();
  });

  it('uses trigram search and returns a privacy-minimized owner projection', async () => {
    const query = vi.fn(async () => ({
      rows: [
        {
          owner_id: 'owner-1',
          normalized_name: 'SMITH JOHN',
          display_name: 'John Smith',
          owner_type: 'individual',
          state_of_residence: 'LA',
          is_absentee_owner: true,
          is_corporate_owner: false,
          is_trust: false,
          is_estate: false,
          portfolio_property_count: 2,
          confidence_score: '0.95',
        },
      ],
      rowCount: 1,
    }));
    const client = { query, release: vi.fn() } as unknown as CoreDatabaseClient;
    const transactions: TenantTransactionRunner = {
      read: vi.fn(async (_tenant, work) => work(client)),
      mutate: vi.fn(),
    };

    const owners = await new PostgresOwnerService(transactions).search('tenant-1', 'Smith', 25);

    expect(owners[0]).toMatchObject({
      ownerId: 'owner-1',
      displayName: 'John Smith',
      confidenceScore: 0.95,
    });
    const sql = query.mock.calls[0]?.[0] as string;
    expect(sql).toContain('normalized_name % $1');
    expect(sql).not.toContain('mailing_address');
  });

  it('returns a bounded cursor page for an owner portfolio', async () => {
    const query = vi.fn(async () => ({
      rows: [
        {
          property_id: '30000000-0000-4000-8000-000000000001',
          normalized_address: '1 Main St',
          city: 'Baton Rouge',
          state_code: 'LA',
          postal_code: '70801',
          property_type: 'single_family',
          record_status: 'active',
        },
        {
          property_id: '30000000-0000-4000-8000-000000000002',
          normalized_address: '2 Main St',
          city: 'Baton Rouge',
          state_code: 'LA',
          postal_code: '70801',
          property_type: 'single_family',
          record_status: 'active',
        },
      ],
      rowCount: 2,
    }));
    const client = { query, release: vi.fn() } as unknown as CoreDatabaseClient;
    const transactions: TenantTransactionRunner = {
      read: vi.fn(async (_tenant, work) => work(client)),
      mutate: vi.fn(),
    };

    const portfolio = await new PostgresOwnerService(transactions).portfolio(
      'tenant-1',
      'owner-1',
      1,
    );

    expect(query.mock.calls[0]?.[0]).toContain('current_owner_id = $1');
    expect(query.mock.calls[0]?.[0]).toContain('LIMIT $3');
    expect(query.mock.calls[0]?.[1]).toEqual(['owner-1', null, 2]);
    expect(portfolio.items).toHaveLength(1);
    expect(portfolio.nextCursor).toBe('30000000-0000-4000-8000-000000000001');
  });
});
