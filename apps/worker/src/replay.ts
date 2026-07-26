import {
  assertSafeOrchestrationOperatorDatabaseRole,
  OrchestrationRepository,
} from '@eagleeye/orchestration';
import pg from 'pg';
import { z } from 'zod';
import { parseReplayConfig } from './config.js';
import { createWorkerLogger } from './logger.js';

const { Pool } = pg;
const inputSchema = z.object({
  jobId: z.string().uuid(),
  additionalAttempts: z.coerce.number().int().min(1).max(20),
  reason: z.string().trim().min(10).max(500),
});

async function main(): Promise<void> {
  const config = parseReplayConfig(process.env);
  const logger = createWorkerLogger(config);
  const [jobId, additionalAttempts, ...reasonParts] = process.argv.slice(2);
  const input = inputSchema.parse({
    jobId,
    additionalAttempts,
    reason: reasonParts.join(' '),
  });
  const database = new Pool({
    connectionString: config.REPLAY_DATABASE_URL,
    max: 2,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 10_000,
    application_name: 'eagleeye-worker-replay',
  });
  try {
    await assertSafeOrchestrationOperatorDatabaseRole(database);
    const replay = await new OrchestrationRepository(database).replayDeadLetter(input);
    logger.info(
      {
        jobId: input.jobId,
        requestedBy: replay.requestedBy,
        additionalAttempts: input.additionalAttempts,
      },
      'Dead-lettered acquisition job replayed',
    );
  } finally {
    await database.end();
  }
}

void main().catch((error: unknown) => {
  process.stderr.write(`Replay failed: ${error instanceof Error ? error.name : 'UnknownError'}\n`);
  process.exitCode = 1;
});
