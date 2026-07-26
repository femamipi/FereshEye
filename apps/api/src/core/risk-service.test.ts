import { describe, expect, it, vi } from 'vitest';
import type { AuditRecord } from '../auth/audit.js';
import type { CoreDatabaseClient, TenantTransactionRunner } from './database.js';
import {
  createRiskAssessmentSchema,
  PostgresRiskService,
  riskListQuerySchema,
} from './risk-service.js';

const audit: AuditRecord = {
  tenantId: 'tenant-1',
  serviceAccountId: 'service-1',
  actorType: 'service_account',
  action: 'risk.create',
  resourceType: 'risk_assessment',
  outcome: 'succeeded',
};

describe('risk service', () => {
  it('validates score bounds and list limits', () => {
    expect(() => createRiskAssessmentSchema.parse({ overallRiskScore: 101 })).toThrow();
    expect(riskListQuerySchema.parse({}).limit).toBe(25);
  });

  it('creates an append-only tenant assessment and returns factors', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [{ risk_assessment_id: 'risk-1' }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ item: { riskAssessmentId: 'risk-1', factors: [] } }],
        rowCount: 1,
      });
    const client = { query, release: vi.fn() } as unknown as CoreDatabaseClient;
    const transactions: TenantTransactionRunner = {
      read: vi.fn(),
      mutate: vi.fn(async (_audit, work) => work(client)),
    };

    const result = await new PostgresRiskService(transactions).create(
      'property-1',
      { overallRiskScore: 42 },
      audit,
    );

    expect(result).toMatchObject({ riskAssessmentId: 'risk-1', factors: [] });
    expect(query.mock.calls[0]?.[1]).toEqual(
      expect.arrayContaining(['tenant-1', 'property-1', 42]),
    );
    expect(query.mock.calls[1]?.[0]).toContain('FROM risk_factors AS factor');
  });
});
