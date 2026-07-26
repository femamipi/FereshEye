import { createPgClient, type DatabaseClient } from './migrations.js';
import { ensureRawSourceRecordPartitions, refreshCurrentPropertySnapshot } from './operations.js';

const databaseUrl = process.env.DATABASE_URL;
const [command, argument] = process.argv.slice(2);

if (!databaseUrl) {
  throw new Error('DATABASE_URL is required');
}

const client: DatabaseClient = await createPgClient(databaseUrl);
try {
  if (command === 'snapshot:refresh') {
    const result = await refreshCurrentPropertySnapshot(client);
    console.log(
      `Property snapshot refreshed (${result.refreshedRowCount} rows; ${result.refreshId}).`,
    );
  } else if (command === 'partitions:ensure') {
    const monthsAhead = argument === undefined ? 3 : Number(argument);
    await ensureRawSourceRecordPartitions(client, monthsAhead);
    console.log(`Raw-record partitions ensured through ${monthsAhead} month(s) ahead.`);
  } else {
    throw new Error('Usage: operations-cli <snapshot:refresh|partitions:ensure> [months-ahead]');
  }
} finally {
  await client.end?.();
}
