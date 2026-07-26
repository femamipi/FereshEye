import type { Server } from 'node:http';
import pg from 'pg';
import { createApp } from './app.js';
import { assertSafeRuntimeDatabaseRole } from './auth/database-role.js';
import { createSecurityDependencies } from './auth/runtime.js';
import { config } from './config.js';
import { createCoreApiDependencies } from './core/runtime.js';
import { createSearchRuntime } from './core/search-runtime.js';
import { logger } from './logger.js';
import { startTracing } from './tracing.js';

const { Pool } = pg;
const tracing = startTracing();
const databasePool = config.AUTH_ENABLED
  ? new Pool({
      connectionString: config.DATABASE_URL,
      max: config.DATABASE_POOL_MAX,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 10_000,
      application_name: 'eagleeye-api',
    })
  : undefined;
let server: Server | undefined;
const searchRuntime = createSearchRuntime(config);

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  logger.info({ signal }, 'Shutting down API service');
  if (!server) {
    await databasePool?.end();
    await searchRuntime?.close();
    await tracing.shutdown();
    return;
  }

  server.close(async () => {
    await databasePool?.end();
    await searchRuntime?.close();
    await tracing.shutdown();
  });
}

async function start(): Promise<void> {
  if (databasePool) {
    const role = await assertSafeRuntimeDatabaseRole(databasePool);
    logger.info({ databaseRole: role.roleName }, 'Verified restricted database role');
  }
  await searchRuntime?.initialize();

  const app = createApp({
    security: databasePool ? createSecurityDependencies(config, databasePool) : undefined,
    coreApi: databasePool
      ? createCoreApiDependencies(databasePool, searchRuntime?.service)
      : undefined,
    trustProxyHops: config.TRUST_PROXY_HOPS,
    metricsBearerToken: config.METRICS_BEARER_TOKEN,
    rateLimitPerMinute: config.API_RATE_LIMIT_PER_MINUTE,
    readinessCheck: async () => {
      if (!databasePool) return { database: true };
      try {
        await databasePool.query('SELECT 1');
        return { database: true };
      } catch {
        return { database: false };
      }
    },
  });
  server = app.listen(config.API_PORT, () => {
    logger.info({ port: config.API_PORT }, 'API service listening');
  });
}

process.on('SIGTERM', (signal) => {
  void shutdown(signal);
});

process.on('SIGINT', (signal) => {
  void shutdown(signal);
});

void start().catch(async (error: unknown) => {
  logger.fatal({ err: error }, 'API startup failed');
  await databasePool?.end();
  await searchRuntime?.close();
  await tracing.shutdown();
  process.exitCode = 1;
});
