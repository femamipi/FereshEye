import pg from 'pg';
import pino from 'pino';
import {
  FetchOpenSearchTransport,
  OpenSearchPropertyGateway,
  PostgresSearchProjectionRepository,
  RedisSearchCacheEpoch,
  RedisSearchCacheStore,
  SearchIndexerRunner,
} from '@eagleeye/search';
import { parseSearchWorkerConfig } from './config.js';
import { assertSafeSearchDatabaseRole } from './database-role.js';
import { SearchWorkerHealthServer } from './health.js';

const { Pool } = pg;
const config = parseSearchWorkerConfig(process.env);
const logger = pino({
  level: config.LOG_LEVEL,
  base: {
    service: 'eagleeye-search-worker',
    environment: config.NODE_ENV,
    workerId: config.SEARCH_WORKER_ID,
  },
  redact: {
    paths: ['DATABASE_URL', 'REDIS_URL', '*.password', '*.token'],
    censor: '[REDACTED]',
  },
});
const pool = new Pool({
  connectionString: config.DATABASE_URL,
  max: 4,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  statement_timeout: 10_000,
  application_name: 'eagleeye-search-worker',
});
const cache = new RedisSearchCacheStore(config.REDIS_URL, config.NODE_ENV === 'production');
const gateway = new OpenSearchPropertyGateway(
  new FetchOpenSearchTransport(
    config.OPENSEARCH_URL,
    5_000,
    5_000_000,
    config.OPENSEARCH_AWS_REGION,
  ),
);
const runner = new SearchIndexerRunner(
  new PostgresSearchProjectionRepository(pool),
  gateway,
  new RedisSearchCacheEpoch(cache),
  config.SEARCH_WORKER_ID,
  config.SEARCH_BATCH_SIZE,
  config.SEARCH_LEASE_SECONDS,
);
const health = new SearchWorkerHealthServer();
let stopping = false;
let timer: NodeJS.Timeout | undefined;

async function close(): Promise<void> {
  if (stopping) return;
  stopping = true;
  health.setReady(false);
  if (timer) clearTimeout(timer);
  await Promise.allSettled([cache.close(), pool.end(), health.close()]);
}

async function cycle(): Promise<void> {
  if (stopping) return;
  try {
    const result = await runner.runOnce();
    if (result.dependencyFailure) {
      throw new Error('OpenSearch projection dependency failed');
    }
    if (result.claimed > 0) logger.info(result, 'Search projection batch completed');
    timer = setTimeout(() => void cycle(), config.SEARCH_POLL_INTERVAL_MS);
  } catch (error) {
    health.setReady(false);
    logger.fatal({ err: error }, 'Search indexer dependency failed');
    await close();
    process.exitCode = 1;
  }
}

async function start(): Promise<void> {
  await health.listen(config.SEARCH_HEALTH_PORT);
  const databaseRole = await assertSafeSearchDatabaseRole(pool);
  await gateway.ensureIndex();
  health.setReady(true);
  logger.info({ databaseRole, healthPort: config.SEARCH_HEALTH_PORT }, 'Search indexer ready');
  await cycle();
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void close();
  });
}

void start().catch(async (error: unknown) => {
  logger.fatal({ err: error }, 'Search indexer startup failed');
  await close();
  process.exitCode = 1;
});
