import { applyMigrations, createPgClient, rollbackLastMigration } from './migrations.js';
import { provisionRuntimePrincipals } from './runtime-principals.js';

const direction = process.argv[2] ?? 'up';
const databaseUrl = process.env.DATABASE_URL;

if (direction === 'principals') {
  const apiDatabaseUrl = process.env.API_DATABASE_URL;
  const workerDatabaseUrl = process.env.WORKER_DATABASE_URL;
  const searchDatabaseUrl = process.env.SEARCH_DATABASE_URL;
  if (!databaseUrl || !apiDatabaseUrl || !workerDatabaseUrl || !searchDatabaseUrl) {
    throw new Error('all database URL secret references are required to provision principals');
  }
  await provisionRuntimePrincipals({
    migrationDatabaseUrl: databaseUrl,
    apiDatabaseUrl,
    workerDatabaseUrl,
    searchDatabaseUrl,
    requireTls: process.env.NODE_ENV === 'production',
  });
  console.log('Provisioned and verified 3 restricted database principals.');
  process.exit(0);
}

if (!databaseUrl) {
  throw new Error('DATABASE_URL is required to run migrations');
}

const client = await createPgClient(databaseUrl);

try {
  if (direction === 'up') {
    const applied = await applyMigrations(client);
    console.log(`Applied ${applied.length} migration(s).`);
  } else if (direction === 'down') {
    const rolledBack = await rollbackLastMigration(client);
    console.log(
      rolledBack
        ? `Rolled back ${rolledBack.id}_${rolledBack.name}.`
        : 'No migration to roll back.',
    );
  } else {
    throw new Error(`Unknown migration direction: ${direction}`);
  }
} finally {
  await client.end();
}
