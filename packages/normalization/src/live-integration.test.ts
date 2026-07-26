import crypto from 'node:crypto';
import pg, { type Client as PgClient, type Pool as PgPool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NormalizationRepository } from './repository.js';
import { NormalizationRunner } from './runner.js';
import { mapRawPropertyRecord } from './mapping.js';

const { Client, Pool } = pg;
const liveDatabaseUrl = process.env.DATABASE_URL;
const shouldRun = process.env.RUN_DB_INTEGRATION === '1' && Boolean(liveDatabaseUrl);
const describeLive = shouldRun ? describe : describe.skip;
const runtimeLogin = 'eagleeye_normalization_live';
const runtimePassword = 'eagleeye-normalization-live-password';
const dataSourceId = crypto.randomUUID();
const profileId = crypto.randomUUID();
const firstJobId = crypto.randomUUID();
const secondJobId = crypto.randomUUID();
const firstRawId = crypto.randomUUID();
const secondRawId = crypto.randomUUID();
const thirdJobId = crypto.randomUUID();
const thirdRawId = crypto.randomUUID();
const concurrentJobIds = [crypto.randomUUID(), crypto.randomUUID()];
const concurrentRawIds = [crypto.randomUUID(), crypto.randomUUID()];
const firstHash = crypto.createHash('sha256').update(firstRawId).digest('hex');
const secondHash = crypto.createHash('sha256').update(secondRawId).digest('hex');
const thirdHash = crypto.createHash('sha256').update(thirdRawId).digest('hex');
const apn = crypto.randomUUID().replaceAll('-', '').slice(0, 18).toUpperCase();
const defaultAddress = `${Number.parseInt(apn.slice(0, 6), 16)} Normalization Test Street`;
const observedAt = '2026-07-24T12:00:00.000Z';

let admin: PgClient | undefined;
let runtime: PgPool | undefined;

describeLive('live normalization and entity resolution', () => {
  beforeAll(async () => {
    admin = new Client({ connectionString: liveDatabaseUrl });
    await admin.connect();
    const schema = await admin.query(
      `SELECT to_regclass('normalization_profiles') AS profiles,
              to_regclass('canonical_property_source_links') AS links;`,
    );
    if (!schema.rows[0]?.profiles || !schema.rows[0]?.links) {
      throw new Error('Apply all migrations before the normalization live suite');
    }
    await admin.query(
      `INSERT INTO data_sources (
         data_source_id, source_name, source_type, access_method, license_type,
         redistribution_allowed, commercial_use_allowed, status
       )
       VALUES ($1, 'Synthetic Normalization Live Source', 'tax_assessor', 'file',
               'public_record_review_required', false, true, 'active');`,
      [dataSourceId],
    );
    await admin.query(
      `INSERT INTO normalization_profiles (
         normalization_profile_id, data_source_id, record_type, profile_version,
         field_mappings, status
       )
       VALUES ($2, $1, 'assessor.parcel', 1, '{}'::jsonb, 'active');`,
      [dataSourceId, profileId],
    );
    await insertRaw(admin, firstJobId, firstRawId, firstHash);
    await admin.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${runtimeLogin}') THEN
          CREATE ROLE ${runtimeLogin} LOGIN INHERIT
            NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS
            PASSWORD '${runtimePassword}';
        END IF;
      END;
      $$;
      ALTER ROLE ${runtimeLogin} WITH LOGIN INHERIT
        NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS
        PASSWORD '${runtimePassword}';
      GRANT eagleeye_ingestion TO ${runtimeLogin};
    `);
    const runtimeUrl = new URL(liveDatabaseUrl as string);
    runtimeUrl.username = runtimeLogin;
    runtimeUrl.password = runtimePassword;
    runtime = new Pool({
      connectionString: runtimeUrl.toString(),
      max: 2,
      application_name: 'eagleeye-normalization-live-test',
    });
  });

  afterAll(async () => {
    await runtime?.end();
    if (admin) {
      const properties = await admin.query<{ property_id: string }>(
        `SELECT DISTINCT property_id
         FROM canonical_property_source_links
         WHERE data_source_id = $1 AND property_id IS NOT NULL;`,
        [dataSourceId],
      );
      await admin.query(
        `DELETE FROM entity_resolution_reviews
         WHERE canonical_property_source_link_id IN (
           SELECT canonical_property_source_link_id
           FROM canonical_property_source_links WHERE data_source_id = $1
         );`,
        [dataSourceId],
      );
      for (const table of [
        'canonical_field_observations',
        'property_physical_history',
        'ownership_history',
        'canonical_property_source_links',
        'normalization_runs',
      ]) {
        await admin.query(`DELETE FROM ${table} WHERE data_source_id = $1;`, [dataSourceId]);
      }
      for (const row of properties.rows) {
        await admin.query(
          `UPDATE properties
           SET current_owner_id = NULL, canonical_address_id = NULL
           WHERE property_id = $1
             AND NOT EXISTS (
               SELECT 1 FROM canonical_property_source_links
               WHERE canonical_property_source_links.property_id = $1
             );`,
          [row.property_id],
        );
        await admin.query(
          `DELETE FROM property_addresses
           WHERE property_id = $1
             AND NOT EXISTS (
               SELECT 1 FROM canonical_property_source_links
               WHERE canonical_property_source_links.property_id = $1
             );`,
          [row.property_id],
        );
        await admin.query(
          `DELETE FROM properties
           WHERE property_id = $1
             AND NOT EXISTS (
               SELECT 1 FROM canonical_property_source_links
               WHERE canonical_property_source_links.property_id = $1
             );`,
          [row.property_id],
        );
      }
      for (const table of [
        'canonical_owner_source_links',
        'raw_source_records',
        'ingestion_jobs',
        'normalization_profiles',
      ]) {
        await admin.query(`DELETE FROM ${table} WHERE data_source_id = $1;`, [dataSourceId]);
      }
      await admin.query(
        `UPDATE owners SET mailing_address_id = NULL
         WHERE normalized_name LIKE 'NORMALIZATION LIVE%';`,
      );
      await admin.query(
        `DELETE FROM owner_addresses
         WHERE owner_id IN (
           SELECT owner_id FROM owners WHERE normalized_name LIKE 'NORMALIZATION LIVE%'
         );`,
      );
      await admin.query(
        `DELETE FROM owners owner
         WHERE NOT EXISTS (
           SELECT 1 FROM properties property WHERE property.current_owner_id = owner.owner_id
         )
         AND NOT EXISTS (
           SELECT 1 FROM ownership_history history
           WHERE history.previous_owner_id = owner.owner_id
              OR history.new_owner_id = owner.owner_id
         )
         AND owner.normalized_name LIKE 'NORMALIZATION LIVE%';`,
      );
      await admin.query(`DELETE FROM parcels WHERE data_source_id = $1;`, [dataSourceId]);
      await admin.query(`DELETE FROM data_sources WHERE data_source_id = $1;`, [dataSourceId]);
      await admin.query(`DROP ROLE IF EXISTS ${runtimeLogin};`);
      await admin.end();
    }
  });

  it('creates canonical data, lineage, and an idempotent source link', async () => {
    if (!runtime || !admin) throw new Error('Live normalization test was not initialized');
    const runner = new NormalizationRunner(
      new NormalizationRepository(runtime),
      'normalization-live-1',
      100,
      60,
    );
    const result = await runner.run({ ingestionJobId: firstJobId, dataSourceId });
    const diagnostic = await admin.query(
      `SELECT error_detail->>'type' AS error_type
       FROM raw_source_records WHERE raw_record_id = $1 AND ingested_at = $2;`,
      [firstRawId, observedAt],
    );
    expect({ ...result, errorType: diagnostic.rows[0]?.error_type ?? null }).toMatchObject({
      status: 'succeeded',
      recordsCreated: 1,
      recordsFailed: 0,
      errorType: null,
    });
    await expect(runner.run({ ingestionJobId: firstJobId, dataSourceId })).resolves.toMatchObject({
      status: 'already_succeeded',
    });

    const state = await admin.query(
      `SELECT
         (SELECT count(*)::int FROM canonical_property_source_links
          WHERE data_source_id = $1) AS links,
         (SELECT count(*)::int FROM canonical_field_observations
          WHERE data_source_id = $1) AS observations,
         (SELECT count(*)::int FROM canonical_owner_source_links
          WHERE data_source_id = $1) AS owners,
         (SELECT processing_status FROM raw_source_records
          WHERE raw_record_id = $2 AND ingested_at = $3) AS processing_status;`,
      [dataSourceId, firstRawId, observedAt],
    );
    expect(state.rows[0]).toEqual({
      links: 1,
      observations: 4,
      owners: 1,
      processing_status: 'processed',
    });
    await expect(
      runtime.query(
        `INSERT INTO properties (
           state_id, county_id, normalized_address, state_code, property_type
         )
         SELECT state_id, county_id, 'FORBIDDEN', 'LA', 'other'
         FROM counties LIMIT 1;`,
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(`SELECT count(*) FROM canonical_property_source_links;`),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(`SELECT count(*) FROM entity_resolution_reviews;`),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('matches a second observation by county-scoped parcel without creating a duplicate', async () => {
    if (!runtime || !admin) throw new Error('Live normalization test was not initialized');
    await insertRaw(admin, secondJobId, secondRawId, secondHash);
    const runner = new NormalizationRunner(
      new NormalizationRepository(runtime),
      'normalization-live-2',
      100,
      60,
    );
    await expect(runner.run({ ingestionJobId: secondJobId, dataSourceId })).resolves.toMatchObject({
      status: 'succeeded',
      recordsMatched: 1,
      recordsCreated: 0,
    });
    const state = await admin.query(
      `SELECT count(DISTINCT property_id)::int AS property_count,
              count(*)::int AS link_count,
              max(match_method) FILTER (WHERE source_record_hash = $2) AS second_method
       FROM canonical_property_source_links
       WHERE data_source_id = $1;`,
      [dataSourceId, secondHash],
    );
    expect(state.rows[0]).toEqual({
      property_count: 1,
      link_count: 2,
      second_method: 'parcel_exact',
    });
  });

  it('updates canonical owner and physical state while preserving history', async () => {
    if (!runtime || !admin) throw new Error('Live normalization test was not initialized');
    await insertRaw(admin, thirdJobId, thirdRawId, thirdHash, {
      ownerName: 'Normalization Live Buyer Trust',
      buildingSqft: 2100,
      observedAt: '2026-07-25T12:00:00.000Z',
    });
    const runner = new NormalizationRunner(
      new NormalizationRepository(runtime),
      'normalization-live-history',
      100,
      60,
    );
    await expect(runner.run({ ingestionJobId: thirdJobId, dataSourceId })).resolves.toMatchObject({
      status: 'succeeded',
      recordsMatched: 1,
    });

    const state = await admin.query(
      `SELECT property.building_sqft,
              owner.normalized_name,
              (SELECT count(*)::int FROM ownership_history history
               WHERE history.property_id = property.property_id) AS owner_history,
              (SELECT count(*)::int FROM property_physical_history physical
               WHERE physical.property_id = property.property_id) AS physical_history
       FROM properties property
       JOIN owners owner ON owner.owner_id = property.current_owner_id
       JOIN parcels parcel ON parcel.parcel_id = property.parcel_id
       WHERE parcel.apn = $1;`,
      [apn],
    );
    expect(state.rows[0]).toMatchObject({
      building_sqft: 2100,
      normalized_name: 'NORMALIZATION LIVE BUYER TRUST',
      owner_history: 2,
      physical_history: 3,
    });
  });

  it('serializes concurrent new decisions into one canonical property', async () => {
    if (!runtime || !admin) throw new Error('Live normalization test was not initialized');
    const concurrentApn = crypto.randomUUID().replaceAll('-', '').slice(0, 18).toUpperCase();
    const concurrentAddress = `${Number.parseInt(
      concurrentApn.slice(0, 6),
      16,
    )} Concurrent Normalization Road`;
    await Promise.all(
      concurrentJobIds.map((jobId, index) =>
        insertRaw(
          admin as PgClient,
          jobId,
          concurrentRawIds[index] as string,
          crypto
            .createHash('sha256')
            .update(concurrentRawIds[index] as string)
            .digest('hex'),
          {
            apn: concurrentApn,
            address: concurrentAddress,
          },
        ),
      ),
    );
    const runners = ['concurrent-1', 'concurrent-2'].map(
      (workerId) =>
        new NormalizationRunner(new NormalizationRepository(runtime as PgPool), workerId, 100, 60),
    );
    const results = await Promise.all(
      runners.map((runner, index) =>
        runner.run({ ingestionJobId: concurrentJobIds[index] as string, dataSourceId }),
      ),
    );
    expect(
      results.map((result) => result.recordsCreated).reduce((sum, value) => sum + value, 0),
    ).toBe(1);
    const state = await admin.query(
      `SELECT count(DISTINCT property.property_id)::int AS properties,
              count(link.canonical_property_source_link_id)::int AS links
       FROM properties property
       JOIN parcels parcel ON parcel.parcel_id = property.parcel_id
       JOIN canonical_property_source_links link ON link.property_id = property.property_id
       WHERE parcel.apn = $1;`,
      [concurrentApn],
    );
    expect(state.rows[0]).toEqual({ properties: 1, links: 2 });
  });

  it('rejects caller-forged source lineage', async () => {
    if (!runtime) throw new Error('Live normalization test was not initialized');
    const repository = new NormalizationRepository(runtime);
    const records = await repository.listRawRecords(thirdJobId, null, 10);
    const profile = await repository.getProfile(dataSourceId, 'assessor.parcel');
    if (!profile || !records[0]) throw new Error('Live lineage fixture is absent');
    const normalized = mapRawPropertyRecord(records[0], profile);

    await expect(
      runtime.query(`SELECT * FROM persist_normalized_property_record($1::jsonb, $2::jsonb);`, [
        JSON.stringify({ ...normalized, dataSourceId: crypto.randomUUID() }),
        JSON.stringify({
          decision: 'new',
          propertyId: null,
          method: 'none',
          score: 0,
          reasons: ['forged_test'],
        }),
      ]),
    ).rejects.toThrow(/lineage does not match/);
  });
});

async function insertRaw(
  client: PgClient,
  ingestionJobId: string,
  rawRecordId: string,
  sourceHash: string,
  options: {
    apn?: string;
    address?: string;
    ownerName?: string;
    buildingSqft?: number;
    observedAt?: string;
  } = {},
): Promise<void> {
  const recordApn = options.apn ?? apn;
  const recordObservedAt = options.observedAt ?? observedAt;
  await client.query(
    `INSERT INTO ingestion_jobs (
       ingestion_job_id, data_source_id, job_type, status, completed_at,
       records_read, records_inserted
     )
     VALUES ($1, $2, 'normalization_live', 'succeeded', clock_timestamp(), 1, 1);`,
    [ingestionJobId, dataSourceId],
  );
  await client.query(
    `INSERT INTO raw_source_records (
       raw_record_id, data_source_id, ingestion_job_id, source_record_key,
       source_record_hash, record_type, raw_payload, ingested_at, processing_status,
       source_observed_at, source_metadata, license_snapshot
     )
     VALUES (
       $3, $2, $1, $4::text, $5::text, 'assessor.parcel',
       jsonb_build_object(
         'address', $7::text,
         'city', 'New Orleans',
         'state', 'LA',
         'zip', '70112',
         'county_fips', '22071',
         'apn', $4::text,
         'owner_name', $8::text,
         'property_type', 'single_family',
         'year_built', 1999,
         'living_area', $9::integer
       ),
       $6, 'pending', $6, '{"synthetic":true}'::jsonb,
       '{"type":"public_record_review_required","redistributionAllowed":false,"commercialUseAllowed":true}'::jsonb
     );`,
    [
      ingestionJobId,
      dataSourceId,
      rawRecordId,
      recordApn,
      sourceHash,
      recordObservedAt,
      options.address ?? defaultAddress,
      options.ownerName ?? 'Normalization Live Owner LLC',
      options.buildingSqft ?? 1800,
    ],
  );
}
