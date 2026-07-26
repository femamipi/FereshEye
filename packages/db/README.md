# Database Package

This package owns PostgreSQL/PostGIS schema migrations, deterministic seed fixtures, and database-layer tests.

## Commands

```bash
npm run test --workspace @eagleeye/db
npm run build --workspace @eagleeye/db
DATABASE_URL=postgres://eagleeye:eagleeye@localhost:5432/eagleeye npm run migrate --workspace @eagleeye/db
DATABASE_URL=postgres://eagleeye:eagleeye@localhost:5432/eagleeye npm run seed --workspace @eagleeye/db
```

## Fixtures

Seed files live in `packages/db/seeds` and are intentionally small, deterministic, and non-production. They cover Louisiana and California reference data plus one relational acquisition fixture for local development and contract tests.

The seed runner records applied seed checksums in `seed_history`. If a seed file changes after being applied to a database, the runner fails with a checksum mismatch so fixture drift is explicit.

## Live Integration Test

The default test suite uses contract tests and does not require Docker. To validate against a real disposable PostGIS database, start the database services and opt in explicitly:

```bash
docker compose up -d postgres
RUN_DB_INTEGRATION=1 DATABASE_URL=postgres://eagleeye:eagleeye@localhost:5432/eagleeye npm run test:live --workspace @eagleeye/db
```

The live test applies all migrations and seed fixtures, then refreshes `current_property_snapshot`. Run it only against a disposable local or CI database.

## Operations and Security

The `0015_operational_security_hardening` migration populates `current_property_snapshot` on first deployment. Refresh it on a scheduler every five minutes (or after an ingestion/scoring batch):

```bash
DATABASE_URL=postgres://eagleeye:eagleeye@localhost:5432/eagleeye npm run snapshot:refresh --workspace @eagleeye/db
```

Ensure calendar partitions at least daily; the command creates monthly raw-record partitions through the requested horizon and safely drains matching records from the default partition while holding an ingestion lock:

```bash
DATABASE_URL=postgres://eagleeye:eagleeye@localhost:5432/eagleeye npm run partitions:ensure --workspace @eagleeye/db -- 6
```

Tenant-owned tables use PostgreSQL RLS. Application transactions must set `app.tenant_id` from authenticated server-side context before querying tenant-owned data. Use `setCurrentTenant` from this package after `BEGIN`; never accept a tenant identifier directly from an untrusted client. The `eagleeye_runtime` database role is non-login, non-superuser, and cannot bypass RLS; deployment automation must grant it to the application login. Migration and partition-maintenance commands must use a separate privileged role. Audit and data-access records are append-only.

External OIDC subjects map to active users through `auth_identities`. The
`resolve_user_authorization` function is the only pre-tenant lookup exposed to
`eagleeye_runtime`; it returns minimal user, tenant, and role context. Service accounts store only
32-byte credential hashes and resolve only while active, unexpired, and attached to an active
tenant. Protected API audit writes set transaction-local tenant context before inserting.

Migration `0021_audit_outcomes_actor_integrity` adds explicit `recorded`, `attempted`, `succeeded`,
and `failed` audit outcomes. Existing rows are classified as `recorded`. Composite foreign keys
ensure a user or service-account actor belongs to the same tenant as its audit row; the migration
stops with a clear preflight error if legacy cross-tenant rows exist.

Migration `0022_core_api_access_and_tenant_ownership` adds property archival, tenant ownership for
media/documents/risk assessments, command-specific RLS, and the minimum runtime grants needed by
the Core Backend API. Migration `0023_property_score_policy_hardening` makes global scores
read-only to tenant runtime sessions. Migration `0024_property_jurisdiction_integrity` binds every
property’s state code and county to its selected state through composite foreign keys.

Migration `0025_epic4_review_hardening` adds tenant/source entitlements, tenant stewardship for
API-created canonical properties, forced property write RLS, licensed media/document visibility,
coordinate-pair and coordinate-range constraints, parcel/county integrity, current-owner and
risk-factor indexes, and an active-only `current_property_snapshot`. Global snapshot scores and
risk assessments are intentionally limited to rows with `tenant_id IS NULL`; tenant-specific
intelligence is read from tenant-scoped APIs instead of the global snapshot.

The runtime role has column-level access to minimized owner, listing, distress, legal, image, and
document projections. Source-derived service queries must call `app_can_access_data_source` (or
apply its equivalent predicate) so public/commercial records remain shared while licensed records
require an active tenant entitlement. Migration `0026_epic4_review_grant_correction` grants the
single auction timestamp column required by the unified property-history projection.

Migration `0027_acquisition_pipeline_control_plane` adds approved connector configuration,
versioned source checkpoints, a cross-partition deduplication registry, constrained ingestion
statuses, raw-record immutability, and the least-privilege `eagleeye_ingestion` role. Acquisition
logins must inherit that role; they may insert raw records but cannot update or delete them.

Migration `0028_epic5_review_hardening` adds immutable per-record provenance, explicit duplicate
job counters, recursive inline-secret rejection, selective raw-evidence immutability, a
database-coordinated rate table, and column-level ingestion grants. Migration
`0029_acquisition_rate_limit_function` removes direct worker access to that table and exposes only
an approved-source security-definer reservation function, ensuring all worker instances share the
database-configured provider rate.

Migrations `0030_queue_worker_scheduler_recovery` through
`0034_epic6_orchestration_review_hardening` add durable schedules, jobs, attempts, transactional
outbox events, exact ingestion-attempt linkage, lease recovery, and attributed dead-letter replay.
The worker login inherits `eagleeye_ingestion`; it receives only the table and column operations
required by those workflows. Migration `0034` adds database-clock/set-based recovery, bounded
delivery recovery, published-outbox retention, delete-restricted replay audit history, and a
separate replay operator role.

The API validates its effective database role at startup. Live authentication tests create a real
non-superuser login that inherits `eagleeye_runtime`; using `SET ROLE` from a superuser is not an
acceptable production substitute.

After migrations create the non-login application roles, deployment runs the idempotent principal
control command before service activation:

```bash
NODE_ENV=production \
DATABASE_URL="$MIGRATION_DATABASE_URL" \
API_DATABASE_URL="$API_DATABASE_URL" \
WORKER_DATABASE_URL="$WORKER_DATABASE_URL" \
SEARCH_DATABASE_URL="$SEARCH_DATABASE_URL" \
node packages/db/dist/cli.js principals
```

The command derives login names and passwords from the four protected URLs without printing them.
All URLs must target the same database; runtime logins must be distinct from the migration owner
and application group roles. The transaction enforces `LOGIN INHERIT NOSUPERUSER NOCREATEDB
NOCREATEROLE NOREPLICATION NOBYPASSRLS`, removes cross-service application memberships, and
grants exactly:

- API: `eagleeye_runtime`
- worker: `eagleeye_ingestion`, `eagleeye_agent`
- search worker: `eagleeye_search_indexer`

It fails on database ownership, privileged inherited roles, missing application roles, wrong
memberships, wrong database targets, or failed restricted credential authentication. Rerunning it
with the same secret URLs is safe. Existing logins must authenticate before their attributes or
memberships are updated, and their passwords are not rewritten in place. Rotate credentials with
a new login name, activate the new task definitions, verify health, and retire the old login only
after the rollback window. This preserves the prior tasks' credentials if migration, principal
verification, or service apply fails. The migration owner and runtime credentials remain separate.

Migration `0057_alerts_leads_deals_workflow` adds tenant alert materialization, per-user alert
subscriptions, durable external-delivery work, lead/deal/task event history, controlled deal-stage
transitions, and human investment-review cases. Workflow tables use forced RLS and optimistic
versions. History rows are append-only, cross-tenant references are rejected by database triggers,
and the autonomous agent can call only the bounded materialization function. The API runtime may
execute the stage-transition function but cannot directly update deals or delete workflow records.

Migrations `0035` through `0040` add normalization profiles and runs, canonical property/owner
source links, field-level observations, entity-resolution reviews, bounded raw-record and candidate
functions, safe failure marking, deterministic PL/pgSQL name resolution, and an index supporting
job-scoped keyset paging across partitioned raw evidence, and final read-privilege hardening. The
ingestion role executes these functions but receives neither broad raw/canonical reads nor direct
canonical-property writes.

Provision replay operators separately. Do not grant the ingestion role to this login:

```sql
CREATE ROLE eagleeye_replay_operator LOGIN INHERIT
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS
  PASSWORD '<secret-manager-generated-password>';
GRANT eagleeye_orchestration_operator TO eagleeye_replay_operator;
```

The replay function derives `requested_by` from the authenticated database session. Use individual
or short-lived identity-mapped operator logins in production so audit attribution cannot be
supplied by command-line input.

CI runs the live PostGIS integration suite against a disposable `postgis/postgis:16-3.4` service. Local live verification remains opt-in because it is destructive to the selected database.
