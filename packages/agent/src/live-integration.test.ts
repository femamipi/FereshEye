import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AutonomousAcquisitionAgent } from './agent.js';
import { intelligenceStages, type IntelligenceStage } from './contracts.js';
import { PostgresAgentRepository } from './repository.js';

const { Pool } = pg;
const runLive = process.env.RUN_AGENT_INTEGRATION === '1' && Boolean(process.env.DATABASE_URL);

describe.skipIf(!runLive)('autonomous acquisition agent live integration', () => {
  const suffix = randomUUID().replaceAll('-', '');
  const login = `eagleeye_agent_test_${suffix}`;
  const password = `agent-${suffix}`;
  const admin = new Pool({ connectionString: process.env.DATABASE_URL });
  const restricted = new Pool({
    connectionString: `postgres://${login}:${password}@localhost:5432/eagleeye`,
    max: 2,
  });
  let tenantId: string;
  let userId: string;
  let sourceId: string;
  let ingestionJobId: string;
  let rawRecordId: string;
  let rawIngestedAt: string;
  let normalizationProfileId: string;
  let profileId: string;
  let profileVersionId: string;
  let propertyId: string;
  let propertyScoreId: string;

  beforeAll(async () => {
    await admin.query(
      `CREATE ROLE ${login}
       LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS
       PASSWORD '${password}';`,
    );
    await admin.query(`GRANT eagleeye_agent TO ${login};`);
    tenantId = (
      await admin.query<{ tenant_id: string }>(
        `INSERT INTO tenants (tenant_name, account_status)
         VALUES ($1, 'active') RETURNING tenant_id;`,
        [`Agent integration ${suffix}`],
      )
    ).rows[0]!.tenant_id;
    userId = (
      await admin.query<{ user_id: string }>(
        `INSERT INTO users (tenant_id, email, full_name, status)
         VALUES ($1, $2, 'Agent Operator', 'active') RETURNING user_id;`,
        [tenantId, `agent-${suffix}@example.test`],
      )
    ).rows[0]!.user_id;
    sourceId = (
      await admin.query<{ data_source_id: string }>(
        `INSERT INTO data_sources (
           source_name, source_type, license_type, status,
           redistribution_allowed, commercial_use_allowed
         )
         VALUES ($1, 'public_records', 'public_domain', 'active', true, true)
         RETURNING data_source_id;`,
        [`Agent source ${suffix}`],
      )
    ).rows[0]!.data_source_id;
    ingestionJobId = (
      await admin.query<{ ingestion_job_id: string }>(
        `INSERT INTO ingestion_jobs (data_source_id, job_type, status, completed_at)
         VALUES ($1, 'incremental', 'succeeded', clock_timestamp())
         RETURNING ingestion_job_id;`,
        [sourceId],
      )
    ).rows[0]!.ingestion_job_id;
    const raw = await admin.query<{ raw_record_id: string; ingested_at: string }>(
      `INSERT INTO raw_source_records (
         data_source_id, ingestion_job_id, source_record_key, source_record_hash,
         record_type, raw_payload, processing_status, source_observed_at,
         source_metadata, license_snapshot, ingested_at
       )
       VALUES (
         $1, $2, $3, $4, 'property', '{}'::jsonb, 'processed',
         clock_timestamp(), '{}'::jsonb,
         '{"type":"public_domain","redistributionAllowed":true,
           "commercialUseAllowed":true}'::jsonb,
         date_trunc('milliseconds', clock_timestamp())
       )
       RETURNING raw_record_id, ingested_at;`,
      [sourceId, ingestionJobId, `agent-${suffix}`, 'a'.repeat(64)],
    );
    rawRecordId = raw.rows[0]!.raw_record_id;
    rawIngestedAt = new Date(raw.rows[0]!.ingested_at).toISOString();
    normalizationProfileId = (
      await admin.query<{ normalization_profile_id: string }>(
        `INSERT INTO normalization_profiles (
           data_source_id, record_type, profile_version, field_mappings, status
         )
         VALUES ($1, 'property', 1, '{}'::jsonb, 'active')
         RETURNING normalization_profile_id;`,
        [sourceId],
      )
    ).rows[0]!.normalization_profile_id;
    propertyId = (
      await admin.query<{ property_id: string }>(
        `SELECT property_id FROM properties WHERE record_status = 'active' LIMIT 1;`,
      )
    ).rows[0]!.property_id;
    await admin.query(
      `INSERT INTO canonical_property_source_links (
         property_id, data_source_id, source_record_hash, source_record_key,
         raw_record_id, raw_record_ingested_at, normalization_profile_id,
         match_decision, match_method, match_score, match_reasons,
         first_observed_at, last_observed_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'matched', 'address_exact', 1, '[]'::jsonb,
         clock_timestamp(), clock_timestamp());`,
      [
        propertyId,
        sourceId,
        'a'.repeat(64),
        `agent-${suffix}`,
        rawRecordId,
        rawIngestedAt,
        normalizationProfileId,
      ],
    );
    await admin.query(
      `INSERT INTO normalization_runs (
         ingestion_job_id, data_source_id, status, records_read, records_matched,
         worker_id, lease_expires_at, completed_at
       )
       VALUES ($1, $2, 'succeeded', 1, 1, 'fixture',
         clock_timestamp(), clock_timestamp());`,
      [ingestionJobId, sourceId],
    );
    await admin.query(
      `INSERT INTO spatial_enrichment_runs (
         ingestion_job_id, data_source_id, status, worker_id, lease_expires_at,
         properties_read, completed_at
       )
       VALUES ($1, $2, 'succeeded', 'fixture', clock_timestamp(), 1, clock_timestamp());`,
      [ingestionJobId, sourceId],
    );
    profileId = (
      await admin.query<{ score_profile_id: string }>(
        `INSERT INTO score_profiles (
           tenant_id, profile_name, investment_strategy, weights, created_by_user_id
         )
         VALUES ($1, $2, 'balanced', '{}'::jsonb, $3)
         RETURNING score_profile_id;`,
        [tenantId, `Agent profile ${suffix}`, userId],
      )
    ).rows[0]!.score_profile_id;
    await admin.query('UPDATE score_profiles SET is_default = true WHERE score_profile_id = $1;', [
      profileId,
    ]);
    const factors = Array.from({ length: 100 }, (_, index) => ({
      id: `factor_${index}`,
      weight: 1,
      missingValue: 0.3,
      lowerBound: 0,
      upperBound: 1,
      normalization: 'min_max',
    }));
    profileVersionId = (
      await admin.query<{ score_profile_version_id: string }>(
        `INSERT INTO score_profile_versions (
         score_profile_id, tenant_id, version, factor_catalog, review_threshold,
         decline_threshold, minimum_confidence, definition_sha256,
         activated_at, created_by_user_id
       )
       VALUES ($1, $2, 1, $3, 70, 45, 0.55, $4, clock_timestamp(), $5)
       RETURNING score_profile_version_id;`,
        [profileId, tenantId, JSON.stringify(factors), 'b'.repeat(64), userId],
      )
    ).rows[0]!.score_profile_version_id;
    propertyScoreId = (
      await admin.query<{ property_score_id: string }>(
        `INSERT INTO property_scores(
         property_id, tenant_id, score_profile_id, score_profile_version_id,
         unified_score, confidence_score, decision, category_scores, explanation, scored_at
       ) VALUES ($1, $2, $3, $4, 86, 0.82, 'pursue', '{}'::jsonb,
         '{"source":"agent-integration"}'::jsonb, clock_timestamp())
       RETURNING property_score_id;`,
        [propertyId, tenantId, profileId, profileVersionId],
      )
    ).rows[0]!.property_score_id;
  });

  afterAll(async () => {
    await restricted.end();
    await admin.query("SET session_replication_role = 'replica';");
    try {
      if (tenantId) {
        await admin.query('DELETE FROM alerts WHERE tenant_id = $1;', [tenantId]);
        await admin.query('DELETE FROM lead_events WHERE tenant_id = $1;', [tenantId]);
        await admin.query('DELETE FROM leads WHERE tenant_id = $1;', [tenantId]);
        await admin.query('DELETE FROM property_scores WHERE tenant_id = $1;', [tenantId]);
        await admin.query(
          `DELETE FROM acquisition_agent_stage_runs stage
           USING acquisition_agent_property_work work
           WHERE stage.agent_property_work_id = work.agent_property_work_id
             AND work.tenant_id = $1;`,
          [tenantId],
        );
        await admin.query('DELETE FROM acquisition_agent_alert_outbox WHERE tenant_id = $1;', [
          tenantId,
        ]);
        await admin.query('DELETE FROM acquisition_agent_property_work WHERE tenant_id = $1;', [
          tenantId,
        ]);
      }
      if (ingestionJobId) {
        await admin.query('DELETE FROM acquisition_agent_cycles WHERE ingestion_job_id = $1;', [
          ingestionJobId,
        ]);
        await admin.query('DELETE FROM spatial_enrichment_runs WHERE ingestion_job_id = $1;', [
          ingestionJobId,
        ]);
        await admin.query('DELETE FROM normalization_runs WHERE ingestion_job_id = $1;', [
          ingestionJobId,
        ]);
        await admin.query('DELETE FROM canonical_property_source_links WHERE raw_record_id = $1;', [
          rawRecordId,
        ]);
        await admin.query('DELETE FROM raw_source_records WHERE raw_record_id = $1;', [
          rawRecordId,
        ]);
        await admin.query('DELETE FROM ingestion_jobs WHERE ingestion_job_id = $1;', [
          ingestionJobId,
        ]);
      }
      if (profileId)
        await admin.query('DELETE FROM score_profile_versions WHERE score_profile_id = $1;', [
          profileId,
        ]);
      if (profileId)
        await admin.query('DELETE FROM score_profiles WHERE score_profile_id = $1;', [profileId]);
      if (userId) await admin.query('DELETE FROM users WHERE user_id = $1;', [userId]);
      if (tenantId) await admin.query('DELETE FROM tenants WHERE tenant_id = $1;', [tenantId]);
      if (sourceId)
        await admin.query(
          'DELETE FROM normalization_profiles WHERE normalization_profile_id = $1;',
          [normalizationProfileId],
        );
      if (sourceId)
        await admin.query('DELETE FROM data_sources WHERE data_source_id = $1;', [sourceId]);
    } finally {
      await admin.query("SET session_replication_role = 'origin';");
      await admin.query(`REVOKE eagleeye_agent FROM ${login};`);
      await admin.query(`DROP ROLE IF EXISTS ${login};`);
      await admin.end();
    }
  });

  it('discovers tenant property work, records ordered stages, and emits one alert candidate', async () => {
    const repository = new PostgresAgentRepository(restricted);
    const stages: IntelligenceStage[] = intelligenceStages.map((name) => ({
      name,
      run: vi.fn().mockResolvedValue({
        status: 'succeeded',
        output:
          name === 'rank' ? { alertCandidate: true, rank: 1, propertyScoreId } : { evidence: name },
      }),
    }));
    const agent = new AutonomousAcquisitionAgent(repository, stages, `agent:${suffix}`, 10, 2, 60);
    const first = await agent.run({ ingestionJobId, dataSourceId: sourceId });
    expect(first).toMatchObject({
      status: 'succeeded',
      propertiesRead: 1,
      propertiesSucceeded: 1,
      alertCandidates: 1,
      alertsCreated: 1,
      leadsCreated: 1,
    });
    await expect(agent.run({ ingestionJobId, dataSourceId: sourceId })).resolves.toEqual(first);
    const evidence = await admin.query<{
      stages: string;
      outbox: string;
      alerts: string;
      leads: string;
    }>(
      `SELECT
         (SELECT count(*)::text
          FROM acquisition_agent_stage_runs stage
          JOIN acquisition_agent_property_work work
            ON work.agent_property_work_id = stage.agent_property_work_id
          WHERE work.tenant_id = $1) AS stages,
         (SELECT count(*)::text FROM acquisition_agent_alert_outbox
          WHERE tenant_id = $1) AS outbox,
         (SELECT count(*)::text FROM alerts WHERE tenant_id = $1) AS alerts,
         (SELECT count(*)::text FROM leads
          WHERE tenant_id = $1 AND property_id = $2) AS leads;`,
      [tenantId, propertyId],
    );
    expect(evidence.rows[0]).toEqual({
      stages: '9',
      outbox: '1',
      alerts: '1',
      leads: '1',
    });
  });
});
