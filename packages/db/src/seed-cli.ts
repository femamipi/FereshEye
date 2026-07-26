import { createPgClient } from './migrations.js';
import { applySeeds } from './seeds.js';

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('DATABASE_URL is required to seed the database');
}

const client = await createPgClient(databaseUrl);

try {
  const applied = await applySeeds(client);
  console.log(`Applied ${applied.length} seed file(s).`);
} finally {
  await client.end();
}
