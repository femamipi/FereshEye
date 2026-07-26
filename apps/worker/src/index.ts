import {
  AcquisitionRepository,
  AcquisitionRunner,
  assertSafeIngestionDatabaseRole,
  createConnectorFactory,
  PostgresSourceRateLimitCoordinator,
} from '@eagleeye/acquisition';
import { NormalizationRepository, NormalizationRunner } from '@eagleeye/normalization';
import { SpatialRepository, SpatialRunner } from '@eagleeye/gis';
import {
  assertAgentDatabaseRole,
  AutonomousAcquisitionAgent,
  createPostgresIntelligenceStages,
  PostgresAgentRepository,
} from '@eagleeye/agent';
import {
  AcquisitionJobWorker,
  AcquisitionScheduler,
  DurableFailurePolicy,
  OrchestrationOutboxRelay,
  OrchestrationRecovery,
  OrchestrationRepository,
  RabbitMqTransport,
} from '@eagleeye/orchestration';
import pg from 'pg';
import { parseWorkerConfig } from './config.js';
import { EnvironmentCredentialResolver } from './credentials.js';
import { WorkerDependencySupervisor } from './dependency-supervisor.js';
import { WorkerHealthServer } from './health.js';
import { createWorkerLogger } from './logger.js';
import { runPeriodic } from './periodic.js';
import { createAutonomousAcquisitionPipeline } from './acquisition-pipeline.js';

const { Pool } = pg;
const config = parseWorkerConfig(process.env);
const logger = createWorkerLogger(config);
const database = new Pool({
  connectionString: config.DATABASE_URL,
  max: config.WORKER_DATABASE_POOL_MAX,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  statement_timeout: 120_000,
  application_name: 'eagleeye-worker',
});
const health = new WorkerHealthServer();
const loopAbort = new AbortController();
let transport: RabbitMqTransport | undefined;
let loops: Promise<void>[] = [];
let shutdownPromise: Promise<void> | undefined;
const dependencySupervisor = new WorkerDependencySupervisor(health, ({ dependency, error }) => {
  logger.fatal(
    { dependency, errorType: error instanceof Error ? error.name : 'UnknownError' },
    'Worker dependency became unavailable; process restart required',
  );
  void shutdown(`dependency:${dependency}`, 1);
});

database.on('error', (error) => {
  dependencySupervisor.fail('database_pool', error);
});

async function start(): Promise<void> {
  await health.listen(config.WORKER_HEALTH_PORT);
  const role = await assertSafeIngestionDatabaseRole(database);
  await assertAgentDatabaseRole(database);
  logger.info({ databaseRole: role.roleName }, 'Verified restricted worker database role');

  const acquisitionRepository = new AcquisitionRepository(database);
  const orchestrationRepository = new OrchestrationRepository(database);
  const connectorFactory = createConnectorFactory({
    rateLimitCoordinator: new PostgresSourceRateLimitCoordinator(database),
    credentialResolver: new EnvironmentCredentialResolver(process.env),
  });
  const acquisition = new AcquisitionRunner(acquisitionRepository, connectorFactory, {
    pagePersisted: (event) => logger.debug(event, 'Acquisition page persisted'),
    runCompleted: (event) => logger.info(event, 'Acquisition run completed'),
    runFailed: (event) => logger.warn(event, 'Acquisition run failed'),
  });
  const normalization = new NormalizationRunner(
    new NormalizationRepository(database),
    config.WORKER_ID,
    config.NORMALIZATION_BATCH_SIZE,
    config.NORMALIZATION_LEASE_SECONDS,
  );
  const spatial = new SpatialRunner(
    new SpatialRepository(database),
    config.WORKER_ID,
    config.GIS_BATCH_SIZE,
    config.GIS_LEASE_SECONDS,
  );
  const agent = new AutonomousAcquisitionAgent(
    new PostgresAgentRepository(database),
    createPostgresIntelligenceStages(database, config.WORKER_ID),
    config.WORKER_ID,
    config.AGENT_BATCH_SIZE,
    config.AGENT_CONCURRENCY,
    config.AGENT_LEASE_SECONDS,
  );
  const acquisitionPipeline = createAutonomousAcquisitionPipeline(
    acquisition,
    normalization,
    spatial,
    agent,
    (normalized) => {
      logger.info(
        {
          normalizationRunId: normalized.normalizationRunId,
          normalizationStatus: normalized.status,
          recordsNormalized: normalized.recordsMatched + normalized.recordsCreated,
          recordsReview: normalized.recordsReview,
          recordsFailed: normalized.recordsFailed,
        },
        'Normalization run completed',
      );
    },
    (enriched) => {
      logger.info(
        {
          spatialEnrichmentRunId: enriched.spatialEnrichmentRunId,
          spatialEnrichmentStatus: enriched.status,
          propertiesRead: enriched.propertiesRead,
          coordinatesUpdated: enriched.coordinatesUpdated,
          neighborhoodsAssigned: enriched.neighborhoodsAssigned,
          schoolsAssigned: enriched.schoolsAssigned,
          crimeStatisticsUpdated: enriched.crimeStatisticsUpdated,
          floodRisksUpdated: enriched.floodRisksUpdated,
          hazardExposuresUpdated: enriched.hazardExposuresUpdated,
          environmentalRisksUpdated: enriched.environmentalRisksUpdated,
        },
        'Spatial enrichment run completed',
      );
    },
    (result) => {
      logger.info({ agentResult: result }, 'Autonomous intelligence cycle completed');
    },
  );
  const failurePolicy = new DurableFailurePolicy(orchestrationRepository, config.WORKER_ID);
  const worker = new AcquisitionJobWorker(
    orchestrationRepository,
    acquisitionPipeline,
    config.WORKER_ID,
    config.WORKER_LEASE_SECONDS,
    (job, error) => {
      logger.warn(
        {
          jobId: job.jobId,
          attemptId: job.attemptId,
          errorType: error instanceof Error ? error.name : 'UnknownError',
        },
        'Acquisition attempt requires durable failure handling',
      );
      return failurePolicy.handle(job, error);
    },
  );
  const scheduler = new AcquisitionScheduler(orchestrationRepository, config.SCHEDULER_BATCH_SIZE, {
    cycleCompleted: (event) => logger.debug(event, 'Scheduler cycle completed'),
  });
  const recovery = new OrchestrationRecovery(
    orchestrationRepository,
    config.RECOVERY_BATCH_SIZE,
    config.DISPATCH_VISIBILITY_TIMEOUT_SECONDS,
    config.OUTBOX_RETENTION_DAYS,
  );

  transport = await RabbitMqTransport.connect(config.QUEUE_URL, {
    prefetch: config.WORKER_PREFETCH,
    publishTimeoutMs: config.QUEUE_PUBLISH_TIMEOUT_MS,
  });
  transport.onUnavailable((error) => dependencySupervisor.fail('rabbitmq', error));
  const relay = new OrchestrationOutboxRelay(
    orchestrationRepository,
    transport,
    config.WORKER_ID,
    config.OUTBOX_BATCH_SIZE,
    config.OUTBOX_LEASE_SECONDS,
    undefined,
    config.OUTBOX_PUBLISH_CONCURRENCY,
  );
  await transport.consumeRun(async (message) => {
    try {
      logger.info({ jobId: message.jobId }, 'Acquisition delivery received');
      const disposition = await worker.process(message.jobId);
      logger.info({ jobId: message.jobId, disposition }, 'Acquisition delivery handled');
      return disposition;
    } catch (error) {
      dependencySupervisor.fail('delivery', error);
      throw error;
    }
  });

  loops = [
    runPeriodic(
      config.SCHEDULER_INTERVAL_MS,
      loopAbort.signal,
      async () => {
        const jobs = await scheduler.runCycle();
        if (jobs.length > 0) {
          logger.info({ scheduledJobs: jobs.length }, 'Scheduled acquisition jobs');
        }
      },
      (error) => logLoopError('scheduler', error),
    ),
    runPeriodic(
      config.OUTBOX_INTERVAL_MS,
      loopAbort.signal,
      async () => {
        const result = await relay.runCycle();
        if (result.claimed > 0) {
          const level = result.failed > 0 ? 'warn' : 'debug';
          logger[level](result, 'Processed orchestration outbox');
        }
      },
      (error) => logLoopError('outbox', error),
    ),
    runPeriodic(
      config.RECOVERY_INTERVAL_MS,
      loopAbort.signal,
      async () => {
        const result = await recovery.runCycle();
        if (
          result.recoveredJobs > 0 ||
          result.recoveredOutboxMessages > 0 ||
          result.recoveredUndispatchedJobs > 0 ||
          result.purgedOutboxMessages > 0
        ) {
          logger.warn(result, 'Recovered expired orchestration work');
        }
      },
      (error) => logLoopError('recovery', error),
    ),
  ];
  health.setReady(true);
  logger.info(
    { healthPort: config.WORKER_HEALTH_PORT, prefetch: config.WORKER_PREFETCH },
    'Acquisition worker ready',
  );
}

function logLoopError(loop: string, error: unknown): void {
  logger.error(
    { loop, errorType: error instanceof Error ? error.name : 'UnknownError' },
    'Worker control loop failed',
  );
  dependencySupervisor.fail(loop, error);
}

function shutdown(reason: string, exitCode = 0): Promise<void> {
  shutdownPromise ??= (async () => {
    health.setReady(false);
    if (exitCode !== 0) {
      process.exitCode = exitCode;
    }
    logger.info({ reason, exitCode }, 'Shutting down acquisition worker');
    loopAbort.abort();
    await Promise.allSettled(loops);
    await transport?.close();
    await database.end();
    await health.close();
    logger.info('Acquisition worker stopped');
  })();
  return shutdownPromise;
}

process.on('SIGTERM', (signal) => {
  void shutdown(signal, 0);
});
process.on('SIGINT', (signal) => {
  void shutdown(signal, 0);
});

void start().catch(async (error: unknown) => {
  health.setReady(false);
  logger.fatal(
    { errorType: error instanceof Error ? error.name : 'UnknownError' },
    'Acquisition worker startup failed',
  );
  loopAbort.abort();
  await transport?.close().catch(() => undefined);
  await database.end().catch(() => undefined);
  await health.close().catch(() => undefined);
  process.exitCode = 1;
});
