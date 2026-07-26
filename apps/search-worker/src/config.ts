import { hostname } from 'node:os';
import { z } from 'zod';

const configSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DATABASE_URL: z.string().url(),
    OPENSEARCH_URL: z.string().url(),
    OPENSEARCH_AWS_REGION: z
      .string()
      .regex(/^[a-z]{2}-[a-z]+-\d$/)
      .optional(),
    REDIS_URL: z.string().url(),
    SEARCH_WORKER_ID: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .default(() => `${hostname()}:${process.pid}`),
    SEARCH_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(250),
    SEARCH_LEASE_SECONDS: z.coerce.number().int().min(10).max(3600).default(120),
    SEARCH_POLL_INTERVAL_MS: z.coerce.number().int().min(100).max(60_000).default(1000),
    SEARCH_HEALTH_PORT: z.coerce.number().int().min(1).max(65_535).default(8082),
  })
  .superRefine((value, context) => {
    const database = new URL(value.DATABASE_URL);
    if (!['postgres:', 'postgresql:'].includes(database.protocol)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DATABASE_URL'],
        message: 'DATABASE_URL must use PostgreSQL',
      });
    }
    const search = new URL(value.OPENSEARCH_URL);
    if (!['http:', 'https:'].includes(search.protocol)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['OPENSEARCH_URL'],
        message: 'OPENSEARCH_URL must use HTTP or HTTPS',
      });
    }
    const redis = new URL(value.REDIS_URL);
    if (!['redis:', 'rediss:'].includes(redis.protocol)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['REDIS_URL'],
        message: 'REDIS_URL must use Redis',
      });
    }
    if (value.NODE_ENV === 'production') {
      if (!database.searchParams.get('sslmode')?.match(/^(require|verify-ca|verify-full)$/)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DATABASE_URL'],
          message: 'DATABASE_URL must require TLS in production',
        });
      }
      if (search.protocol !== 'https:') {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['OPENSEARCH_URL'],
          message: 'OPENSEARCH_URL must use HTTPS in production',
        });
      }
      if (!value.OPENSEARCH_AWS_REGION) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['OPENSEARCH_AWS_REGION'],
          message: 'OPENSEARCH_AWS_REGION is required in production',
        });
      }
      if (redis.protocol !== 'rediss:') {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['REDIS_URL'],
          message: 'REDIS_URL must use TLS in production',
        });
      }
    }
  });

export type SearchWorkerConfig = z.infer<typeof configSchema>;

export function parseSearchWorkerConfig(environment: NodeJS.ProcessEnv): SearchWorkerConfig {
  return configSchema.parse(environment);
}
