import { describe, expect, it } from 'vitest';
import { parseSourceAcquisitionConfig } from './source-config.js';

const config = {
  dataSourceId: '13000000-0000-4000-8000-000000000001',
  connectorType: 'arcgis_feature_service',
  baseUrl: 'https://example.gov/arcgis/rest/services/Parcels/FeatureServer/0/',
  configuration: { pageSize: 1000, outFields: ['*'] },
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
} as const;

describe('source acquisition configuration', () => {
  it('accepts an approved HTTPS source without inline credentials', () => {
    expect(parseSourceAcquisitionConfig(config)).toMatchObject(config);
  });

  it('rejects unapproved enabled sources and insecure transport', () => {
    expect(() => parseSourceAcquisitionConfig({ ...config, approvalStatus: 'pending' })).toThrow(
      'Only approved sources',
    );
    expect(() =>
      parseSourceAcquisitionConfig({ ...config, baseUrl: 'http://example.gov/data' }),
    ).toThrow('HTTPS');
    expect(() =>
      parseSourceAcquisitionConfig({
        ...config,
        baseUrl: 'https://example.gov/arcgis/rest/services/Parcels/FeatureServer/0',
      }),
    ).toThrow('must end with a slash');
    expect(() =>
      parseSourceAcquisitionConfig({
        ...config,
        baseUrl: 'https://example.gov/layer/?api_key=plaintext',
      }),
    ).toThrow('query');
  });

  it('rejects nested secrets and licensed feeds without a secret reference', () => {
    expect(() =>
      parseSourceAcquisitionConfig({
        ...config,
        configuration: { headers: { api_key: 'plaintext' } },
      }),
    ).toThrow('secret manager');
    expect(() =>
      parseSourceAcquisitionConfig({
        ...config,
        connectorType: 'licensed_json',
        credentialSecretRef: null,
      }),
    ).toThrow('secret-manager reference');
  });
});
