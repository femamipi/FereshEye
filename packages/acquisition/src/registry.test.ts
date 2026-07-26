import { describe, expect, it, vi } from 'vitest';
import type { ApprovedSource } from './repository.js';
import { createConnectorFactory } from './registry.js';

const baseSource: ApprovedSource = {
  dataSourceId: '13000000-0000-4000-8000-000000000001',
  sourceName: 'Approved source',
  sourceType: 'assessor',
  license: {
    type: 'public_record_review_required',
    redistributionAllowed: false,
    commercialUseAllowed: true,
  },
  config: {
    dataSourceId: '13000000-0000-4000-8000-000000000001',
    connectorType: 'arcgis_feature_service',
    baseUrl: 'https://example.gov/layer/',
    configuration: {
      recordType: 'assessor.parcel',
      sourceKeyField: 'PARCEL_ID',
      orderByFields: ['PARCEL_ID ASC'],
    },
    credentialSecretRef: null,
    approvalStatus: 'approved',
    approvedBy: 'compliance@example.com',
    approvedAt: '2026-07-24T18:00:00.000Z',
    enabled: true,
    rateLimitPerMinute: 60,
    requestTimeoutMs: 30_000,
    maxResponseBytes: 10_485_760,
    maxPagesPerRun: 100,
    maxRecordsPerRun: 100_000,
  },
};

describe('connector registry', () => {
  const rateLimitCoordinator = {
    forSource: vi.fn().mockReturnValue({ wait: vi.fn().mockResolvedValue(undefined) }),
  };

  it('creates the approved public connector type', () => {
    const connector = createConnectorFactory({
      fetchImplementation: vi.fn(),
      rateLimitCoordinator,
    })(baseSource);
    expect(connector.connectorType).toBe('arcgis_feature_service');
    expect(rateLimitCoordinator.forSource).toHaveBeenCalledWith(baseSource.dataSourceId, 60);
  });

  it('fails closed when a licensed source has no credential resolver', () => {
    expect(() =>
      createConnectorFactory({ rateLimitCoordinator })({
        ...baseSource,
        license: {
          type: 'licensed_internal_use_only',
          redistributionAllowed: false,
          commercialUseAllowed: true,
        },
        config: {
          ...baseSource.config,
          connectorType: 'licensed_json',
          credentialSecretRef: 'secrets/mls',
          configuration: {
            recordType: 'mls.listing',
            sourceKeyField: 'id',
          },
        },
      }),
    ).toThrow('credential resolver');
  });
});
