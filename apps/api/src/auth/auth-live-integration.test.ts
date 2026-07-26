import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type JSONWebKeySet,
  type KeyLike,
} from 'jose';
import pg, { type Client as PgClient, type Pool as PgPool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { parseConfig } from '../config.js';
import { assertSafeRuntimeDatabaseRole } from './database-role.js';
import { OidcTokenVerifier } from './oidc.js';
import { createSecurityDependencies } from './runtime.js';
import { generateServiceCredential } from './service-account.js';

const { Client, Pool } = pg;
const liveDatabaseUrl = process.env.DATABASE_URL;
const shouldRunLiveDb = process.env.RUN_DB_INTEGRATION === '1' && Boolean(liveDatabaseUrl);
const describeLiveAuth = shouldRunLiveDb ? describe : describe.skip;
const issuer = 'https://identity.eagleeye.local/';
const audience = 'eagleeye-api';
const tenantId = '20000000-0000-4000-8000-000000000001';
const userId = '21000000-0000-4000-8000-000000000001';
const otherTenantId = '20000000-0000-4000-8000-000000000098';
const otherUserId = '21000000-0000-4000-8000-000000000098';
const runtimeLogin = 'eagleeye_api_live';
const runtimePassword = 'eagleeye-live-test-password';

let adminClient: PgClient | undefined;
let runtimePool: PgPool | undefined;
let privateKey: KeyLike;
let userToken = '';
let serviceCredential = '';
let serviceAccountId = '';
let userRequestId = '';
let serviceRequestId = '';

afterAll(async () => {
  await runtimePool?.end();
  if (adminClient) {
    await adminClient.query(`UPDATE users SET status = 'active' WHERE user_id = $1;`, [userId]);
    await adminClient.query(`UPDATE tenants SET account_status = 'active' WHERE tenant_id = $1;`, [
      tenantId,
    ]);
  }
  if (adminClient && serviceAccountId) {
    await adminClient.query(
      `UPDATE service_accounts
       SET status = 'revoked', updated_at = now()
       WHERE service_account_id = $1;`,
      [serviceAccountId],
    );
  }
  if (adminClient) {
    await adminClient.query(`DELETE FROM users WHERE user_id = $1;`, [otherUserId]);
    await adminClient.query(`DELETE FROM tenants WHERE tenant_id = $1;`, [otherTenantId]);
    await adminClient.query(`DROP ROLE IF EXISTS ${runtimeLogin};`);
  }
  await adminClient?.end();
});

describeLiveAuth('live authentication and audit integration', () => {
  beforeAll(async () => {
    adminClient = new Client({ connectionString: liveDatabaseUrl });
    await adminClient.connect();
    const schemaResult = await adminClient.query(
      `SELECT to_regclass('auth_identities') AS auth_identities,
              to_regclass('service_accounts') AS service_accounts;`,
    );
    if (!schemaResult.rows[0]?.auth_identities || !schemaResult.rows[0]?.service_accounts) {
      throw new Error('Run the database live suite before the API live authentication suite');
    }
    await expect(assertSafeRuntimeDatabaseRole(adminClient)).rejects.toThrow(
      'Unsafe database role',
    );
    await adminClient.query(`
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
      GRANT eagleeye_runtime TO ${runtimeLogin};
    `);
    await adminClient.query(
      `INSERT INTO tenants (tenant_id, tenant_name, account_status)
       VALUES ($1, 'Cross-tenant audit fixture', 'active')
       ON CONFLICT (tenant_id) DO UPDATE SET account_status = 'active';`,
      [otherTenantId],
    );
    await adminClient.query(
      `INSERT INTO users (user_id, tenant_id, email, full_name, status)
       VALUES ($1, $2, 'other-tenant-user@eagleeye.local', 'Other Tenant User', 'active')
       ON CONFLICT (user_id) DO UPDATE SET status = 'active';`,
      [otherUserId, otherTenantId],
    );

    const keyPair = await generateKeyPair('RS256');
    privateKey = keyPair.privateKey;
    const publicJwk = await exportJWK(keyPair.publicKey);
    const jwks: JSONWebKeySet = {
      keys: [{ ...publicJwk, kid: 'live-auth-key', alg: 'RS256' }],
    };
    const verifier = new OidcTokenVerifier(
      {
        issuer,
        audience,
        jwksUrl: new URL(`${issuer}.well-known/jwks.json`),
      },
      createLocalJWKSet(jwks),
    );

    userToken = await new SignJWT({})
      .setProtectedHeader({ alg: 'RS256', kid: 'live-auth-key' })
      .setSubject('demo-analyst')
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);

    serviceAccountId = crypto.randomUUID();
    userRequestId = `live-user-auth-${serviceAccountId}`;
    serviceRequestId = `live-service-auth-${serviceAccountId}`;
    const generated = generateServiceCredential(serviceAccountId);
    serviceCredential = generated.credential;
    await adminClient.query(
      `INSERT INTO service_accounts (
         service_account_id,
         tenant_id,
         account_name,
         credential_hash,
         permissions
       )
       VALUES ($1, $2, $3, $4, $5::jsonb);`,
      [
        serviceAccountId,
        tenantId,
        `live-integration-worker-${serviceAccountId}`,
        generated.credentialHash,
        JSON.stringify({ sources: ['manage'], properties: ['read'] }),
      ],
    );

    const runtimeDatabaseUrl = new URL(liveDatabaseUrl as string);
    runtimeDatabaseUrl.username = runtimeLogin;
    runtimeDatabaseUrl.password = runtimePassword;
    runtimePool = new Pool({
      connectionString: runtimeDatabaseUrl.toString(),
      max: 1,
      application_name: 'eagleeye-auth-live-test',
    });
    await expect(assertSafeRuntimeDatabaseRole(runtimePool)).resolves.toEqual({
      roleName: runtimeLogin,
    });

    const config = parseConfig({
      NODE_ENV: 'test',
      AUTH_ENABLED: 'true',
      AUTH_ISSUER_URL: issuer,
      AUTH_AUDIENCE: audience,
      AUTH_JWKS_URL: `${issuer}.well-known/jwks.json`,
      DATABASE_URL: liveDatabaseUrl,
    });
    const security = createSecurityDependencies(config, runtimePool, verifier);
    app = createApp({ security });
  });

  let app: ReturnType<typeof createApp>;

  it('resolves an OIDC user through the runtime role and persists its audit row', async () => {
    const response = await request(app)
      .get('/auth/me')
      .set('Authorization', `Bearer ${userToken}`)
      .set('x-request-id', userRequestId)
      .expect(200);

    expect(response.body).toMatchObject({
      actorType: 'user',
      tenantId,
      actorId: userId,
    });
    await vi.waitFor(async () => {
      const auditResult = await adminClient?.query(
        `SELECT actor_type, action, outcome
       FROM audit_logs
       WHERE request_id = $1
       ORDER BY created_at, audit_log_id;`,
        [userRequestId],
      );
      expect(auditResult?.rows).toEqual([
        { actor_type: 'user', action: 'auth.context.read', outcome: 'attempted' },
        { actor_type: 'user', action: 'auth.context.read', outcome: 'succeeded' },
      ]);
    });
  });

  it('resolves a service credential and links its audit row to the service actor', async () => {
    const response = await request(app)
      .get('/auth/me')
      .set('Authorization', `Bearer ${serviceCredential}`)
      .set('x-request-id', serviceRequestId)
      .expect(200);

    expect(response.body).toMatchObject({
      actorType: 'service_account',
      tenantId,
      actorId: serviceAccountId,
    });
    await vi.waitFor(async () => {
      const auditResult = await adminClient?.query(
        `SELECT actor_type, service_account_id, outcome
       FROM audit_logs
       WHERE request_id = $1
       ORDER BY created_at, audit_log_id;`,
        [serviceRequestId],
      );
      expect(auditResult?.rows).toEqual([
        {
          actor_type: 'service_account',
          service_account_id: serviceAccountId,
          outcome: 'attempted',
        },
        {
          actor_type: 'service_account',
          service_account_id: serviceAccountId,
          outcome: 'succeeded',
        },
      ]);
    });
  });

  it('rejects expired service credentials through the restricted login', async () => {
    await adminClient?.query(
      `UPDATE service_accounts SET expires_at = now() - interval '1 minute'
       WHERE service_account_id = $1;`,
      [serviceAccountId],
    );

    await request(app)
      .get('/auth/me')
      .set('Authorization', `Bearer ${serviceCredential}`)
      .expect(401);

    await adminClient?.query(
      `UPDATE service_accounts SET expires_at = NULL WHERE service_account_id = $1;`,
      [serviceAccountId],
    );
  });

  it('rejects suspended users and tenants immediately', async () => {
    await adminClient?.query(`UPDATE users SET status = 'suspended' WHERE user_id = $1;`, [userId]);
    await request(app).get('/auth/me').set('Authorization', `Bearer ${userToken}`).expect(401);
    await adminClient?.query(`UPDATE users SET status = 'active' WHERE user_id = $1;`, [userId]);

    await adminClient?.query(
      `UPDATE tenants SET account_status = 'suspended' WHERE tenant_id = $1;`,
      [tenantId],
    );
    await request(app).get('/auth/me').set('Authorization', `Bearer ${userToken}`).expect(401);
    await adminClient?.query(`UPDATE tenants SET account_status = 'active' WHERE tenant_id = $1;`, [
      tenantId,
    ]);
  });

  it('rejects an audit actor belonging to another tenant', async () => {
    const client = await runtimePool?.connect();
    if (!client) {
      throw new Error('Runtime database pool is unavailable');
    }
    try {
      await client.query('BEGIN;');
      await client.query(`SELECT set_config('app.tenant_id', $1, true);`, [tenantId]);
      await expect(
        client.query(
          `INSERT INTO audit_logs (
             tenant_id, user_id, actor_type, action, resource_type, outcome
           )
           VALUES ($1, $2, 'user', 'cross_tenant_attempt', 'audit_test', 'attempted');`,
          [tenantId, otherUserId],
        ),
      ).rejects.toThrow();
      await client.query('ROLLBACK;');
    } finally {
      client.release();
    }
  });

  it('rejects a revoked service credential through the runtime role', async () => {
    await adminClient?.query(
      `UPDATE service_accounts
       SET status = 'revoked', updated_at = now()
       WHERE service_account_id = $1;`,
      [serviceAccountId],
    );

    await request(app)
      .get('/auth/me')
      .set('Authorization', `Bearer ${serviceCredential}`)
      .set('x-request-id', `live-revoked-service-${serviceAccountId}`)
      .expect(401);
  });
});
