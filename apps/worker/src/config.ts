import { hostname } from 'node:os';
import { z } from 'zod';

const configSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DATABASE_URL: z.string().url(),
    QUEUE_URL: z.string().url(),
    WORKER_ID: z
      .string()
      .regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/)
      .default(() => `${hostname()}:${process.pid}`),
    WORKER_DATABASE_POOL_MAX: z.coerce.number().int().min(2).max(50).default(10),
    WORKER_PREFETCH: z.coerce.number().int().min(1).max(100).default(8),
    QUEUE_PUBLISH_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(120_000).default(30_000),
    WORKER_LEASE_SECONDS: z.coerce.number().int().min(30).max(3_600).default(300),
    SCHEDULER_INTERVAL_MS: z.coerce.number().int().min(1_000).max(300_000).default(10_000),
    SCHEDULER_BATCH_SIZE: z.coerce.number().int().min(1).max(1_000).default(100),
    OUTBOX_INTERVAL_MS: z.coerce.number().int().min(100).max(60_000).default(500),
    OUTBOX_BATCH_SIZE: z.coerce.number().int().min(1).max(1_000).default(100),
    OUTBOX_LEASE_SECONDS: z.coerce.number().int().min(10).max(300).default(30),
    OUTBOX_PUBLISH_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(16),
    RECOVERY_INTERVAL_MS: z.coerce.number().int().min(1_000).max(300_000).default(30_000),
    RECOVERY_BATCH_SIZE: z.coerce.number().int().min(1).max(1_000).default(100),
    DISPATCH_VISIBILITY_TIMEOUT_SECONDS: z.coerce.number().int().min(30).max(3_600).default(300),
    OUTBOX_RETENTION_DAYS: z.coerce.number().int().min(1).max(3_650).default(30),
    NORMALIZATION_BATCH_SIZE: z.coerce.number().int().min(1).max(1_000).default(250),
    NORMALIZATION_LEASE_SECONDS: z.coerce.number().int().min(30).max(3_600).default(300),
    GIS_BATCH_SIZE: z.coerce.number().int().min(1).max(1_000).default(250),
    GIS_LEASE_SECONDS: z.coerce.number().int().min(30).max(3_600).default(300),
    AGENT_BATCH_SIZE: z.coerce.number().int().min(1).max(1_000).default(100),
    AGENT_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(8),
    AGENT_LEASE_SECONDS: z.coerce.number().int().min(30).max(3_600).default(300),
    WORKER_HEALTH_PORT: z.coerce.number().int().min(1_024).max(65_535).default(8081),
  })
  .superRefine((value, context) => {
    const databaseUrl = new URL(value.DATABASE_URL);
    if (!['postgres:', 'postgresql:'].includes(databaseUrl.protocol)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DATABASE_URL'],
        message: 'DATABASE_URL must use PostgreSQL',
      });
    }
    const queueUrl = new URL(value.QUEUE_URL);
    if (!['amqp:', 'amqps:'].includes(queueUrl.protocol) || queueUrl.search || queueUrl.hash) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['QUEUE_URL'],
        message: 'QUEUE_URL must be an AMQP URL without query parameters or fragments',
      });
    }
    if (value.NODE_ENV === 'production') {
      if (queueUrl.protocol !== 'amqps:') {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['QUEUE_URL'],
          message: 'QUEUE_URL must use AMQPS in production',
        });
      }
      if (
        !['require', 'verify-ca', 'verify-full'].includes(
          databaseUrl.searchParams.get('sslmode') ?? '',
        )
      ) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DATABASE_URL'],
          message: 'DATABASE_URL must require TLS in production',
        });
      }
    }
  });

export type WorkerConfig = z.infer<typeof configSchema>;

export function parseWorkerConfig(environment: NodeJS.ProcessEnv): WorkerConfig {
  return configSchema.parse(environment);
}

const replayConfigSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    REPLAY_DATABASE_URL: z.string().url(),
    WORKER_ID: z.string().default(() => `replay:${process.pid}`),
  })
  .superRefine((value, context) => {
    const databaseUrl = new URL(value.REPLAY_DATABASE_URL);
    if (!['postgres:', 'postgresql:'].includes(databaseUrl.protocol)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['REPLAY_DATABASE_URL'],
        message: 'REPLAY_DATABASE_URL must use PostgreSQL',
      });
    }
    if (
      value.NODE_ENV === 'production' &&
      !['require', 'verify-ca', 'verify-full'].includes(
        databaseUrl.searchParams.get('sslmode') ?? '',
      )
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['REPLAY_DATABASE_URL'],
        message: 'REPLAY_DATABASE_URL must require TLS in production',
      });
    }
  });

export type ReplayConfig = z.infer<typeof replayConfigSchema>;

export function parseReplayConfig(environment: NodeJS.ProcessEnv): ReplayConfig {
  return replayConfigSchema.parse(environment);
}
