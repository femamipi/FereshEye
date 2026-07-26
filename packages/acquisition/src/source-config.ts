import { z } from 'zod';
import { assertJsonValue, type JsonValue } from './contracts.js';

const sensitiveConfigurationKeys = new Set([
  'apikey',
  'authorization',
  'credential',
  'password',
  'secret',
  'token',
]);

const sourceAcquisitionConfigSchema = z
  .object({
    dataSourceId: z.string().uuid(),
    connectorType: z.enum(['arcgis_feature_service', 'socrata', 'licensed_json']),
    baseUrl: z.string().url().max(2_048),
    configuration: z.record(z.unknown()),
    credentialSecretRef: z.string().trim().min(1).max(1_024).nullable(),
    approvalStatus: z.enum(['pending', 'approved', 'suspended', 'rejected']),
    approvedBy: z.string().trim().min(1).max(255).nullable(),
    approvedAt: z.string().datetime({ offset: true }).nullable(),
    enabled: z.boolean(),
    rateLimitPerMinute: z.number().int().min(1).max(6_000),
    requestTimeoutMs: z.number().int().min(100).max(120_000),
    maxResponseBytes: z.number().int().min(1_024).max(104_857_600),
    maxPagesPerRun: z.number().int().min(1).max(10_000),
    maxRecordsPerRun: z.number().int().min(1).max(1_000_000),
  })
  .superRefine((value, context) => {
    const baseUrl = new URL(value.baseUrl);
    if (baseUrl.protocol !== 'https:') {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['baseUrl'],
        message: 'Acquisition source URLs must use HTTPS',
      });
    }
    if (baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['baseUrl'],
        message: 'Acquisition source base URLs cannot contain credentials, query, or fragment',
      });
    }
    if (value.connectorType === 'arcgis_feature_service' && !baseUrl.pathname.endsWith('/')) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['baseUrl'],
        message: 'ArcGIS Feature Service base URLs must end with a slash',
      });
    }
    if (value.approvalStatus === 'approved' && (!value.approvedBy || !value.approvedAt)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['approvalStatus'],
        message: 'Approved sources require approver identity and timestamp',
      });
    }
    if (value.enabled && value.approvalStatus !== 'approved') {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['enabled'],
        message: 'Only approved sources can be enabled',
      });
    }
    if (value.connectorType === 'licensed_json' && !value.credentialSecretRef) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['credentialSecretRef'],
        message: 'Licensed connectors require a secret-manager reference',
      });
    }
  });

export type SourceAcquisitionConfig = Omit<
  z.infer<typeof sourceAcquisitionConfigSchema>,
  'configuration'
> & {
  configuration: Record<string, JsonValue>;
};

export function parseSourceAcquisitionConfig(input: unknown): SourceAcquisitionConfig {
  const parsed = sourceAcquisitionConfigSchema.parse(input);
  assertJsonValue(parsed.configuration, 'configuration');
  assertNoInlineSecrets(parsed.configuration);
  return parsed as SourceAcquisitionConfig;
}

function assertNoInlineSecrets(value: JsonValue, path = 'configuration'): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoInlineSecrets(item, `${path}[${index}]`));
    return;
  }
  if (value === null || typeof value !== 'object') {
    return;
  }

  for (const [key, item] of Object.entries(value)) {
    const normalized = key.replaceAll(/[^a-z]/gi, '').toLowerCase();
    if (sensitiveConfigurationKeys.has(normalized)) {
      throw new TypeError(`${path}.${key} must be stored in a secret manager`);
    }
    assertNoInlineSecrets(item, `${path}.${key}`);
  }
}
