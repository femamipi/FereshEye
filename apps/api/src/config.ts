import { z } from 'zod';

const booleanEnvironment = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

const configSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: z.coerce.number().int().positive().default(4000),
    API_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(60).max(10_000).default(600),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    OTEL_SERVICE_NAME: z.string().default('eagleeye-api'),
    OTEL_ENABLED: booleanEnvironment,
    OTEL_EXPORTER_OTLP_ENDPOINT: z.string().url().optional(),
    METRICS_BEARER_TOKEN: z.string().min(32).optional(),
    CORS_ORIGINS: z.string().default('http://localhost:5173'),
    AUTH_ENABLED: booleanEnvironment,
    AUTH_ISSUER_URL: z.string().url().optional(),
    AUTH_AUDIENCE: z.string().min(1).optional(),
    AUTH_JWKS_URL: z.string().url().optional(),
    DATABASE_URL: z.string().min(1).optional(),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
    SEARCH_ENABLED: booleanEnvironment,
    OPENSEARCH_URL: z.string().url().optional(),
    OPENSEARCH_AWS_REGION: z
      .string()
      .regex(/^[a-z]{2}-[a-z]+-\d$/)
      .optional(),
    REDIS_URL: z.string().url().optional(),
    SEARCH_CURSOR_SECRET: z.string().min(32).optional(),
    SEARCH_CACHE_TTL_SECONDS: z.coerce.number().int().min(1).max(300).default(30),
    CLUSTER_CACHE_TTL_SECONDS: z.coerce.number().int().min(1).max(300).default(15),
  })
  .superRefine((value, context) => {
    if (value.NODE_ENV === 'production' && !value.AUTH_ENABLED) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['AUTH_ENABLED'],
        message: 'AUTH_ENABLED must be true in production',
      });
    }
    if (value.NODE_ENV === 'production') {
      const databaseUrl = value.DATABASE_URL ? new URL(value.DATABASE_URL) : undefined;
      if (
        databaseUrl &&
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
      const corsOrigins = value.CORS_ORIGINS.split(',').map((origin) => origin.trim());
      if (
        corsOrigins.some(
          (origin) =>
            !origin.startsWith('https://') ||
            origin.includes('*') ||
            origin.includes('localhost') ||
            origin.includes('127.0.0.1'),
        )
      ) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CORS_ORIGINS'],
          message: 'CORS_ORIGINS must contain only explicit HTTPS production origins',
        });
      }
      if (
        value.METRICS_BEARER_TOKEN &&
        /replace|example|change|password|secret/i.test(value.METRICS_BEARER_TOKEN)
      ) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['METRICS_BEARER_TOKEN'],
          message: 'METRICS_BEARER_TOKEN must not contain placeholder material',
        });
      }
      if (
        value.SEARCH_CURSOR_SECRET &&
        /replace|example|change|password|secret/i.test(value.SEARCH_CURSOR_SECRET)
      ) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SEARCH_CURSOR_SECRET'],
          message: 'SEARCH_CURSOR_SECRET must not contain placeholder material',
        });
      }
    }
    if (value.NODE_ENV === 'production' && !value.METRICS_BEARER_TOKEN) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['METRICS_BEARER_TOKEN'],
        message: 'METRICS_BEARER_TOKEN is required in production',
      });
    }
    if (value.NODE_ENV === 'production' && value.OTEL_ENABLED) {
      if (!value.OTEL_EXPORTER_OTLP_ENDPOINT) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['OTEL_EXPORTER_OTLP_ENDPOINT'],
          message: 'OTEL_EXPORTER_OTLP_ENDPOINT is required when tracing is enabled in production',
        });
      } else if (new URL(value.OTEL_EXPORTER_OTLP_ENDPOINT).protocol !== 'https:') {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['OTEL_EXPORTER_OTLP_ENDPOINT'],
          message: 'OTEL_EXPORTER_OTLP_ENDPOINT must use HTTPS in production',
        });
      }
    }

    if (value.AUTH_ENABLED) {
      for (const field of [
        'AUTH_ISSUER_URL',
        'AUTH_AUDIENCE',
        'AUTH_JWKS_URL',
        'DATABASE_URL',
      ] as const) {
        if (!value[field]) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: [field],
            message: `${field} is required when authentication is enabled`,
          });
        }
      }

      if (value.NODE_ENV === 'production') {
        for (const field of ['AUTH_ISSUER_URL', 'AUTH_JWKS_URL'] as const) {
          if (value[field] && new URL(value[field]).protocol !== 'https:') {
            context.addIssue({
              code: z.ZodIssueCode.custom,
              path: [field],
              message: `${field} must use HTTPS in production`,
            });
          }
        }
      }
    }

    if (value.SEARCH_ENABLED) {
      if (!value.AUTH_ENABLED) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SEARCH_ENABLED'],
          message: 'SEARCH_ENABLED requires authentication',
        });
      }
      for (const field of ['OPENSEARCH_URL', 'REDIS_URL', 'SEARCH_CURSOR_SECRET'] as const) {
        if (!value[field]) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: [field],
            message: `${field} is required when search is enabled`,
          });
        }
      }
      if (value.NODE_ENV === 'production') {
        if (value.OPENSEARCH_URL && new URL(value.OPENSEARCH_URL).protocol !== 'https:') {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['OPENSEARCH_URL'],
            message: 'OPENSEARCH_URL must use HTTPS in production',
          });
        }
        if (value.REDIS_URL && new URL(value.REDIS_URL).protocol !== 'rediss:') {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['REDIS_URL'],
            message: 'REDIS_URL must use TLS in production',
          });
        }
        if (!value.OPENSEARCH_AWS_REGION) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['OPENSEARCH_AWS_REGION'],
            message: 'OPENSEARCH_AWS_REGION is required for production managed search',
          });
        }
      }
    }
  });

export type ApiConfig = z.infer<typeof configSchema>;

export function parseConfig(environment: NodeJS.ProcessEnv): ApiConfig {
  return configSchema.parse(environment);
}

export const config = parseConfig(process.env);

export function getAllowedCorsOrigins(): string[] {
  return config.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}
