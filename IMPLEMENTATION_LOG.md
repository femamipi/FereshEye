# Implementation Log

This log records completed implementation tasks. Each entry includes date, task number, description, files changed, tests added, tests passed, and design decisions.

## Entries

### 2026-07-25 - Tasks 191-192 Release Blocker Corrections (Tasks Remain Blocked)

- Description: Corrected bootstrap SNS/AWS Backup authorization and added an idempotent,
  fail-closed PostgreSQL runtime-principal gate between migrations and ECS service activation.
- Files Changed: Bootstrap and application Terraform, deployment workflow, database control CLI
  and tests, database/search/infrastructure/staging/rollback documentation, and project controls.
- Tests Added: Exact IAM-action/resource contracts, deployment-order and secret-log contracts,
  principal state unit tests, and a disposable PostGIS test that provisions and verifies all three
  runtime logins twice.
- Tests Passed: 518 project-wide standard tests; 320 Docker-backed live tests; focused
  principal/IAM/workflow contracts; formatting of all changed files; project-wide lint and type
  checking; every workspace build; both Terraform 1.9.8 format/init/validate gates; Actionlint
  1.7.7; Ruby YAML parsing; offline high-severity audit with zero vulnerabilities; static
  secret-log scans; and a rebuilt non-root migration image. No AWS deployment or resource creation
  was performed.
- Design Decisions: Runtime login names/passwords come from protected database URLs and are never
  logged. A short-lived migration control task resets unsafe attributes, removes cross-service
  memberships, grants exact capabilities, rejects ownership/privileged inheritance, and proves
  restricted authentication before Terraform may update services.

### 2026-07-25 - Tasks 180-190 - Epic 20 Cloud Deployment Implementation

- Description: Added protected AWS bootstrap, complete multi-AZ Terraform infrastructure,
  managed data services, IAM-signed OpenSearch, hardened ECS services and migrations, CloudFront/
  S3 web delivery, regional and global WAF, DNS/TLS, autoscaling, alarms, cross-region locked
  backups, and an approval-gated immutable deployment workflow.
- Files Changed: API/search-worker production configuration; OpenSearch SigV4 client and
  dependencies; API, migration, and web Dockerfiles; Nginx configuration; bootstrap and production
  Terraform modules/locks/examples; deployment workflow; cloud contracts; infrastructure,
  architecture, operations, environment, changelog, debt, and project-control documentation.
- Tests Added: SigV4 request signing, production region configuration, cloud architecture
  contracts, immutable/non-root image contracts, protected state/IAM/scan gates, and two-pass
  migration activation checks.
- Tests Passed: 500 project-wide standard tests. Formatting, all lint/type/build gates, Compose
  validation, bootstrap and production Terraform initialization/validation, actionlint, three
  ARM64 image builds, non-root/dependency inspection, hardened read-only web smoke tests, and the
  high-severity dependency audit with zero findings passed.
- Design Decisions: AWS is the approved production baseline. Infrastructure creation and service
  activation are separate approved runs. Release images are digest-pinned and blocked by ECR high/
  critical findings. OpenSearch uses SigV4 task credentials. Runtime data services are private and
  encrypted; RDS and backups use customer-managed keys. Production launch remains external.

### Epic 20 Independent Review Result

- Code Review: Corrected Docker-context bloat, warning-prone web arguments, first-run migration
  sequencing, and explicit production secret/region validation.
- Architecture Review: Added two-pass initialization, worker/search autoscaling, replica alarms,
  global web WAF, explicit ECS readiness checks for both background services, bounded replica
  inputs, and AWS-managed web/log/topic encryption where customer-key service policies would
  otherwise make first apply fail.
- Security Review: Protected state resources from destruction, narrowed IAM role-management
  actions, separated search-capable and restricted task roles, required successful CI and
  high/critical image scans, and retained non-root read-only runtime controls.
- Performance Review: Reduced Docker context from roughly 1.3 GB to 2.53 MB or less, confirmed
  multi-AZ scale paths, and recorded the existing cacheable MapLibre chunk for later optimization.
- Review Result: Tasks 180-190 have no significant implementation issue. Tasks 191-192 are
  genuinely blocked until approved AWS staging and production resources, evidence, and human
  launch approvals exist.

### Epic 20 Task 191 Progress Checkpoint

- Status: In progress. The executable validation capability is complete; required staging,
  recovery, penetration, acceptance, and approval evidence is not available.
- Description: Added exact-release deployment evidence, a protected staging workflow, a dedicated
  read-only AWS validation role, managed-service posture verification, authenticated k6
  availability/latency gates, passive ZAP scanning, and 90-day evidence retention.
- Files Changed: Deployment and staging workflows; bootstrap IAM and Terraform outputs; k6 and
  cloud-posture validators; staging runbook and launch checklist; database contract/execution
  tests; architecture, infrastructure, changelog, and project controls.
- Tests Added: Exact-SHA/evidence/tool-pin workflow contracts; complete compliant cloud-posture
  execution; fail-closed public-RDS behavior; and digest-pinned local k6 smoke execution.
- Tests Passed: 505 project-wide standard tests. The local k6 smoke passed 9/9 checks with zero
  failed requests. Formatting, linting, type checking, all builds, Compose, actionlint, both
  Terraform modules, shell syntax, and the high-severity dependency audit passed.
- Design Decisions: Validation endpoints derive from immutable deployment evidence. Posture
  checks use a staging-only read role. Load identity is a dedicated expiring service credential.
  Automated passive scanning does not replace penetration, recovery, accessibility, or investor
  acceptance evidence.

### 2026-07-25 - Tasks 172-179 - Epic 19 Security, Compliance, and Production Hardening

- Description: Added fail-closed production transport/origin/secret validation, bounded API abuse
  controls, hardened diagnostics, non-root read-only workers, least-privilege CI and SBOM
  generation, plus threat, compliance, security-reporting, and incident-response procedures.
- Files Changed: API limiter, application, configuration, metrics and tests; shared error contract;
  worker Dockerfiles; Compose, CI, environment and ignore files; production security contracts;
  security/operations documentation; architecture, README, changelog, and project controls.
- Tests Added: Fixed-window quota/reset behavior, hardened production config acceptance, TLS/CORS/
  placeholder rejection, constant-time diagnostics coverage, container/CI/SBOM contracts, and
  required threat/compliance/incident documentation.
- Tests Passed: 495 project-wide standard tests. Formatting, all lint/type/build gates, Compose
  validation, CycloneDX generation, offline high-severity audit, hardened worker image builds,
  non-root inspection, and runtime dependency-scope checks passed.
- Design Decisions: Per-process limiting is bounded defense in depth; gateway quotas are
  authoritative. Production startup rejects unsafe transport/origins/secrets. Worker runtime
  installs are workspace-scoped, filesystems are read-only, and generated sensitive artifacts are
  excluded from source and image contexts.

### Epic 19 Independent Review Result

- Code Review: Confirmed bounded limiter memory, standardized 429 behavior, fixed metric
  histograms, constant-time token checks, no-cache probes, and fail-closed configuration.
- Architecture Review: Preserved OIDC/RBAC/RLS/audit boundaries and left distributed ingress and
  immutable cloud artifact rollout to Epic 20.
- Security Review: Added threat/data/incident controls, TLS/origin/secret invariants,
  least-privilege containers and CI, SBOM evidence, and private diagnostics requirements.
- Performance Review: Confirmed limiter/metrics memory bounds and removed all unrelated frontend
  dependencies from both worker runtime images.
- Review Result: No significant issues remain. Epic 19 is production-ready and ready to merge.

### 2026-07-25 - Tasks 163-171 - Epic 18 Observability, Backup, and Disaster Recovery

- Description: Added separate service liveness/readiness, bounded Prometheus RED metrics,
  trace-correlated JSON logs, Prometheus alerts, Grafana provisioning, checksum-verified logical
  backups, guarded isolated restores, service objectives, and a regional disaster-recovery runbook.
- Files Changed: API application/config/logging/observability modules and tests; worker and search
  worker health modules/tests; monitoring and Grafana assets; backup/restore scripts; Compose and
  environment configuration; operations contract tests; agent/workflow live fixture cleanup;
  architecture, README, changelog, and project controls.
- Tests Added: API metrics cardinality, readiness, and authorization behavior; production
  monitoring configuration; worker readiness gauges; monitoring/backup static safety contracts;
  Prometheus rule validation; container readiness; logical backup checksum and empty-target
  restore with PostGIS/migration/schema checks.
- Tests Passed: 491 project-wide standard tests, corrected agent and workflow restricted-role live
  tests, and a post-test logical backup/restore drill. Formatting, all lint/type/build gates,
  shell syntax, Compose, Prometheus rules, Prometheus/Grafana startup, and the offline
  high-severity audit with zero vulnerabilities passed.
- Design Decisions: Metric labels exclude tenant/property/request/raw URL values and histograms
  use fixed counters. Production diagnostics require network isolation and credentials. Restore
  never cleans a populated target. Backup absence alerts. RPO is 15 minutes and RTO is 60 minutes.

### Epic 18 Independent Review Result

- Code Review: Replaced unbounded latency observation retention with fixed histogram counters and
  corrected migration metadata verification.
- Architecture Review: Kept telemetry cross-cutting and operational without changing service
  ownership; retained PostgreSQL as recovery source of truth and OpenSearch/Redis as rebuildable.
- Security Review: Protected production metrics, required TLS OTLP export, used restrictive backup
  permissions/checksums, and changed restore from destructive cleanup to empty-target refusal.
- Performance Review: Confirmed bounded metric memory/cardinality and fixed scrape/retention
  intervals. Restore exercises complete constraint reconstruction rather than only file creation.
- Review Result: Recovery drilling found and repaired orphan-producing live fixture cleanup for
  agent/workflow child records. A backup taken after the corrected tests restored cleanly. No
  significant issues remain; Epic 18 is production-ready and ready to merge.

### 2026-07-25 - Tasks 157-162 - Epic 17 Reporting and Exports

- Description: Added tenant acquisition summaries, bounded opportunity and deal CSV exports,
  authenticated reporting routes, and a permission-aware investor reporting workspace.
- Files Changed: Shared Core API contracts; migration `0058`; report query, CSV, routing, runtime,
  integration, and live-test modules; web API, report view, shell, styles, and tests; architecture,
  root and web READMEs; changelog and project controls.
- Tests Added: RFC 4180 encoding and formula-injection defense; summary mapping and ratio behavior;
  keyset cursor and page bounds; route RBAC, export response, and compliance audit behavior;
  restricted-role tenant isolation; report rendering and permission-aware downloads; migration
  contract and rollback/reapply coverage.
- Tests Passed: 485 project-wide standard tests. Formatting, all workspace lint and type gates,
  all production builds, the modified restricted-role live API workflow, migration `0058`
  rollback/reapply, and the offline high-severity dependency audit with zero vulnerabilities also
  passed.
- Design Decisions: Reporting remains a Core API capability. Summary reads are single-statement
  tenant queries; exports have explicit non-sensitive projections, UUID keyset pagination, and a
  1,000-row ceiling. CSV is fully quoted and formula-safe. Export permission and compliance audit
  controls are separate from ordinary report reads.

### Epic 17 Independent Review Result

- Code Review: Confirmed deterministic CSV output, bounded cursor handling, stable report
  calculations, permission-aware UI controls, and accessible progress semantics.
- Architecture Review: Confirmed reuse of established Core API, transaction, RLS, shared-contract,
  and frontend resource patterns without introducing a premature service boundary.
- Security Review: Confirmed forced tenant isolation, explicit safe projections, distinct export
  authority, compliance audits, no-store responses, and spreadsheet formula-injection defense.
- Performance Review: Confirmed a single summary query, index-supported keyset exports, hard page
  bounds, and an initial application bundle of 62.25 KiB gzip; MapLibre remains lazy-loaded.
- Review Result: No significant issues remain. Epic 17 is production-ready and ready to merge.

### 2026-07-25 - Tasks 144-156 - Epic 16 Investor Frontend Dashboard and Workflow UI

- Description: Replaced the frontend shell with an authenticated professional acquisition
  workspace covering portfolio metrics, bounded property discovery, list/map/split views,
  property intelligence detail, alert subscriptions and inbox actions, lead triage, deals,
  workflow tasks, and human investment reviews.
- Files Changed: Web API/auth/resource layers, application shell, dashboard, discovery, MapLibre
  map, workflow views, responsive styles, tests and fixtures; shared package lock; environment,
  CI, architecture, root and web READMEs, changelog, and project controls.
- Tests Added: API error sanitization; PKCE callback, state, and expiry behavior; authenticated
  navigation and permission guards; bounded discovery; alert subscription preservation; lead,
  deal, task, and review optimistic mutations; terminal/read-only workflow states; and deterministic
  test cleanup.
- Tests Passed: 475 project-wide standard tests and 293 opt-in Docker-backed tests. Formatting,
  all workspace lint and type gates, all production builds, frontend Vite bundle, Compose
  validation, four dependency health checks, and the offline high-severity dependency audit with
  zero vulnerabilities also passed.
- Design Decisions: The API remains the authorization boundary while navigation and mutation
  controls reflect effective permissions. Browser authentication uses authorization code with
  PKCE and no client secret. Access tokens are session-scoped. MapLibre is dynamically imported,
  collection requests stay bounded, and all workflow mutations preserve optimistic versions.

### Epic 16 Independent Review Result

- Code Review: Corrected duplicated test registration, terminal deal visibility and transitions,
  incomplete task states, missing subscription controls, terminal review actions, cross-test DOM
  contamination, and read-only mutation visibility.
- Architecture Review: Confirmed the frontend consumes existing typed APIs and state machines
  without introducing a new service boundary or bypassing server-side RBAC and auditing.
- Security Review: Confirmed PKCE S256 and callback-state validation, no browser client secret,
  session-scoped token expiry, sanitized API errors, permission-aware controls, and API-authoritative
  enforcement.
- Performance Review: Confirmed bounded API requests, lazy map loading, stable responsive
  dimensions, a 60.89 KiB gzip primary JavaScript bundle, and isolation of the 272.98 KiB gzip
  MapLibre engine in a map-only chunk.
- Review Result: No significant issues remain. Epic 16 is production-ready and ready to merge.

### 2026-07-25 - Tasks 134-143 - Epic 15 Alerts, Leads, Deals, and Human Workflow

- Description: Materialized autonomous alert candidates into tenant alerts and leads, added
  per-user subscriptions and durable external-delivery work, implemented lead triage and
  conversion, controlled deal stages, workflow tasks, and human investment-review decisions.
- Files Changed: Migration `0057`; agent result/repository integration; API workflow service and
  routes; shared workflow contracts; database, agent, and API tests; architecture, package
  operations guides, root README, and project controls.
- Tests Added: Alert/profile/score lineage contracts, idempotent materialization counters,
  workflow validation and transition tests, authenticated route/RBAC tests, restricted agent
  materialization, and restricted API lead/deal/task/review lifecycle coverage.
- Tests Passed: 461 project-wide standard tests and 291 Docker-backed live tests. Formatting,
  linting, type checking, all production builds, frontend Vite build, migration rollback/reapply,
  Compose validation, four dependency health checks, production worker image build, and the
  offline high-severity dependency audit also passed.
- Design Decisions: Ranked `propertyScoreId` is the immutable autonomous-to-human evidence
  boundary. Workflow mutations use optimistic versions and transactional audits. Database
  triggers validate tenant-linked users and parents, event history is append-only, and deal
  movement is restricted to a forward-only state machine. External subscriptions store secret
  destination references and generate deduplicated delivery work.

### Epic 15 Independent Review Result

- Code Review: Corrected score-evidence selection, deal transition privilege boundaries,
  nullable workflow updates, migration rollback resilience, and exception-safe live fixture
  cleanup.
- Architecture Review: Confirmed PostgreSQL authority, idempotent candidate materialization,
  durable alert delivery handoff, explicit workflow state transitions, and atomic domain/audit
  writes.
- Security Review: Confirmed authenticated RBAC, protected-operation auditing, forced tenant RLS,
  cross-tenant reference rejection, fixed-search-path security-definer functions, bounded inputs,
  immutable event history, and restricted runtime/agent capabilities.
- Performance Review: Confirmed bounded materialization claims with `SKIP LOCKED`, indexed alert
  delivery claims, bounded collection APIs, idempotent unique keys, and no unbounded workflow
  mutation.
- Review Result: No significant issues remain. Epic 15 is production-ready and ready to merge.

### 2026-07-24 - Task 1 - Create Monorepo Structure

- Description: Created npm workspaces monorepo structure for backend, frontend, and shared packages.
- Files Changed: `package.json`, `tsconfig.base.json`, `.gitignore`, `README.md`, `apps/api`, `apps/web`, `packages/shared`.
- Tests Added: Workspace-level verification scripts.
- Tests Passed: `npm run verify`.
- Design Decisions: Use npm workspaces for a simple foundation that AI coding agents can navigate without extra monorepo tooling.

### 2026-07-24 - Task 2 - Define Environment Configuration Standard

- Description: Added `.env.example` and Zod-backed API environment parsing.
- Files Changed: `.env.example`, `apps/api/src/config.ts`, `README.md`.
- Tests Added: API tests indirectly validate default config behavior.
- Tests Passed: `npm run verify`.
- Design Decisions: Keep config explicit, typed, and safe by default.

### 2026-07-24 - Task 3 - Add Docker Compose for Local Infra

- Description: Added local Postgres/PostGIS, Redis, OpenSearch, and RabbitMQ services.
- Files Changed: `docker-compose.yml`, `README.md`.
- Tests Added: Compose healthchecks in service definitions.
- Tests Passed: `npm run verify`.
- Design Decisions: Provide infrastructure expected by later epics without coupling Epic 1 tests to running containers.

### 2026-07-24 - Task 4 - Add Backend Service Template

- Description: Added Express API service with `/health`.
- Files Changed: `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/src/app.ts`, `apps/api/src/index.ts`.
- Tests Added: Health endpoint test.
- Tests Passed: `npm run verify`.
- Design Decisions: Export `createApp` separately from server startup for testability.

### 2026-07-24 - Task 5 - Add Frontend App Shell

- Description: Added Vite React frontend shell.
- Files Changed: `apps/web/package.json`, `apps/web/tsconfig.json`, `apps/web/index.html`, `apps/web/vite.config.ts`, `apps/web/src/App.tsx`, `apps/web/src/main.tsx`, `apps/web/src/styles.css`.
- Tests Added: Frontend shell render test.
- Tests Passed: `npm run verify`.
- Design Decisions: Keep the first UI minimal and functional, not a marketing page.

### 2026-07-24 - Task 6 - Add Shared API/Types Package

- Description: Added shared health and API error contracts.
- Files Changed: `packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/shared/src/index.ts`.
- Tests Added: Shared contract tests.
- Tests Passed: `npm run verify`.
- Design Decisions: Build shared package before dependent workspace typechecks/tests/builds for stable NodeNext package resolution.

### 2026-07-24 - Task 7 - Add CI Pipeline Skeleton

- Description: Added GitHub Actions workflow running install, format, lint, typecheck, tests, build, and audit.
- Files Changed: `.github/workflows/ci.yml`, `.nvmrc`, `package.json`.
- Tests Added: CI verification path mirrors `npm run verify`.
- Tests Passed: `npm run verify`.
- Design Decisions: Use `npm ci` and committed `package-lock.json` for reproducibility.

### 2026-07-24 - Task 8 - Add Structured Logging Utility

- Description: Added pino logger and pino-http request logging with request IDs.
- Files Changed: `apps/api/src/logger.ts`, `apps/api/src/app.ts`.
- Tests Added: API test checks `x-request-id` propagation.
- Tests Passed: `npm run verify`.
- Design Decisions: Structured JSON logs go to stdout/stderr for container readiness.

### 2026-07-24 - Task 9 - Add OpenTelemetry Tracing Baseline

- Description: Added OpenTelemetry Node SDK startup behind `OTEL_ENABLED`.
- Files Changed: `apps/api/src/tracing.ts`, `apps/api/src/index.ts`, `.env.example`, `README.md`.
- Tests Added: Typecheck/build coverage for tracing startup path.
- Tests Passed: `npm run verify`.
- Design Decisions: Tracing is disabled by default to avoid exporter assumptions in local/test environments.

### 2026-07-24 - Task 10 - Add Error Response Standard

- Description: Added `ApiError`, common error codes, and standardized JSON error responses.
- Files Changed: `packages/shared/src/index.ts`, `apps/api/src/errors.ts`, `apps/api/src/app.ts`.
- Tests Added: Standardized 404 response test.
- Tests Passed: `npm run verify`.
- Design Decisions: Error responses include stable code, message, and request ID for observability and frontend handling.

### 2026-07-24 - Task 11 - Enable Required PostgreSQL/PostGIS Extensions

- Description: Added extension migration for PostGIS, topology, trigram search, geospatial helpers, UUID, crypto, and unaccent support.
- Files Changed: `packages/db/migrations/0001_enable_extensions.*.sql`, `packages/db/src/migration-contract.test.ts`.
- Tests Added: Extension contract test.
- Tests Passed: `npm run verify`.
- Design Decisions: Down migration does not drop shared database extensions to avoid damaging other schemas.

### 2026-07-24 - Task 12 - Add Migration Framework and CLI

- Description: Added TypeScript migration loader, checksum validation, advisory locking, transactional apply/rollback, and CLI commands.
- Files Changed: `packages/db/package.json`, `packages/db/src/migrations.ts`, `packages/db/src/cli.ts`, `packages/db/src/index.ts`, `package-lock.json`.
- Tests Added: Migration loading, ordering, apply, checksum, and rollback tests.
- Tests Passed: `npm run verify`.
- Design Decisions: Keep migrations as SQL files for auditability and database-agent readability.

### 2026-07-24 - Tasks 13-24 - Complete Core Database Schema

- Description: Added production schema coverage for references, tenants, users, roles, parcels, properties, owners, MLS/listings, auctions, tax, foreclosure, probate, bankruptcy, code violations, GIS context, valuations, comparable sales, underwriting, renovation, permits, insurance, ML predictions, property scores, risk assessments, images, documents, workflow, audit logs, and data access logs.
- Files Changed: `packages/db/migrations/0002_reference_sources.*.sql` through `packages/db/migrations/0013_audit_logs.*.sql`, `packages/db/src/schema-contract.test.ts`.
- Tests Added: Schema contract tests for required tables, foreign keys, spatial types/indexes, confidence constraints, partitions, and search indexes.
- Tests Passed: `npm run verify`.
- Design Decisions: Use UUID primary keys, explicit foreign keys, PostGIS geometry/geography columns, JSONB explainability fields, and focused indexes aligned to acquisition workflows.

### 2026-07-24 - Task 25 - Add Indexes, Partitions, and Current Snapshot View

- Description: Added default raw-record partition, current property snapshot materialized view, partial active-pipeline indexes, and JSONB explainability indexes.
- Files Changed: `packages/db/migrations/0014_indexes_partitions_snapshots.*.sql`, `packages/db/src/index-partition-contract.test.ts`, `packages/db/src/schema-contract.test.ts`.
- Tests Added: Contract tests for default partition, materialized view, partial indexes, and JSONB indexes.
- Tests Passed: `npm run verify`.
- Design Decisions: Materialized view is created `WITH NO DATA` so deployments can control first refresh timing.

### 2026-07-24 - Task 26 - Add Seed Fixtures

- Description: Added deterministic seed fixture SQL and seed runner for local development and database contract validation.
- Files Changed: `packages/db/seeds/0001_reference_fixtures.sql`, `packages/db/seeds/0002_property_intelligence_fixtures.sql`, `packages/db/src/seeds.ts`, `packages/db/src/seed-cli.ts`, `packages/db/src/index.ts`, `packages/db/package.json`, `packages/db/README.md`.
- Tests Added: Seed ordering and fixture coverage contract tests.
- Tests Passed: `npm run verify`.
- Design Decisions: Track seed checksums in `seed_history` and keep all fixture data explicitly non-production.

### 2026-07-24 - Task 27 - Add Database Integration and Contract Tests

- Description: Added optional live PostGIS integration test that applies migrations, applies seeds, refreshes the property snapshot, and validates seeded acquisition intelligence records.
- Files Changed: `packages/db/src/live-integration.test.ts`, `packages/db/README.md`, `README.md`.
- Tests Added: Opt-in live database integration test gated by `RUN_DB_INTEGRATION=1` and `DATABASE_URL`.
- Tests Passed: `npm run verify` with the live database test skipped by default; contract/unit suites passed.
- Design Decisions: Keep destructive live database validation opt-in so normal verification remains fast and safe.

## Epic 2 Hardening Corrections

- Root Cause: The initial snapshot was intentionally created without data and lacked a managed refresh contract; the default raw-record partition had no partition lifecycle; tenant separation and audit retention depended on application behavior; live database verification was optional.
- Fix: Added migration `0015_operational_security_hardening` with initial snapshot population and refresh ledger, managed calendar partition function, RLS policies, append-only audit triggers, and retention policy metadata.
- Tests Added: Database operation unit tests, hardening schema/CI contracts, and a live PostGIS hardening integration test.
- Verification: Database unit/contract tests, type checking, and lint passed. Live PostGIS execution was pending at this correction stage and was subsequently completed in the Epic 2 live verification recorded below.
- Design Decisions: Tenant context is transaction-local through `app.tenant_id`; canonical property intelligence remains shared, while tenant-owned workflow and financial records are database-isolated.

## Epic 2 Live PostGIS Verification

- Root Cause: The initial local test connected while the PostGIS image entrypoint was still restarting its server; once stable, the suite exposed a superuser RLS-bypass test gap and an incorrect snapshot column assertion.
- Fix: Added migration `0016_runtime_role_security` for a non-superuser, no-bypass-RLS runtime role; ran RLS assertions under that role; corrected the snapshot assertion to `latest_unified_score`; separated privileged partition maintenance from runtime access.
- Tests Added: Runtime-role migration contract and live validation of tenant isolation, audit immutability, snapshot refresh, extensions, and partitions.
- Tests Passed: `RUN_DB_INTEGRATION=1 DATABASE_URL=... npm run test:live --workspace /db` passed with 29 tests on 2026-07-24.
- Design Decisions: Application logins inherit the restricted `eagleeye_runtime` role; migration and scheduled partition operations retain separate privileged credentials.

## Epic 2 Review

- Code Review: Database changes are isolated to `packages/db`, SQL migrations are ordered and reversible, and fixture runners reuse the shared database client abstraction.
- Architecture Review: Schema supports multi-tenant acquisition workflows, high-volume raw data ingestion, spatial analytics, historical property records, AI/ML explainability, and investor dashboard read paths.
- Security Review: Authentication tables support MFA flags and role permissions, audit/data access logs exist, licensed source metadata tracks use restrictions, and migrations use parameterized metadata writes.
- Performance Review: High-volume and spatial tables include GiST, GIN, trigram, partial, and chronological indexes; raw records are partition-ready; current snapshot reads use a materialized view.
- Verification: `npm run verify` passed after Epic 2 implementation.

### 2026-07-24 - Task 28 - Implement Authentication Provider Integration

- Description: Added OIDC JWT validation for issuer, audience, signature, algorithm, expiration, issued-at time, subject, and JWKS key selection.
- Files Changed: `apps/api/src/auth/oidc.ts`, `apps/api/src/auth/context.ts`, `apps/api/src/config.ts`, `apps/api/src/logger.ts`, `apps/api/src/tracing.ts`, dependency and lint configuration.
- Tests Added: OIDC tests for valid, forged, expired, wrong-issuer, wrong-audience, and unknown-key tokens; configuration and redaction tests.
- Tests Passed: API unit tests, lint, formatting, type checking, build, and dependency audit.
- Design Decisions: Trust only externally issued OIDC tokens; require explicit production auth configuration; map expected JOSE validation failures to 401 while preserving infrastructure failures as 500.

### 2026-07-24 - Task 29 - Implement Tenant Resolution Middleware

- Description: Added durable OIDC identity mappings and middleware that resolves tenant and user context from the authenticated issuer and subject.
- Files Changed: `packages/db/migrations/0017_auth_identities.*.sql`, `packages/db/seeds/0003_auth_fixtures.sql`, `apps/api/src/auth/identity-repository.ts`, `apps/api/src/auth/tenant.ts`.
- Tests Added: Tenant middleware, repository, migration contract, and live restricted-role resolution tests.
- Tests Passed: Standard verification and live PostGIS integration suite.
- Design Decisions: Resolve tenant context exclusively from server-managed identity records; do not trust client-supplied tenant identifiers.

### 2026-07-24 - Task 30 - Implement RBAC Permission Checks

- Description: Added database-backed user authorization resolution and deny-by-default permission middleware.
- Files Changed: `packages/db/migrations/0018_user_authorization.*.sql`, `apps/api/src/auth/permissions.ts`, `apps/api/src/auth/permissions.test.ts`.
- Tests Added: Permission catalog, malformed document, unknown permission, administrator, analyst, principal, and viewer role matrix tests.
- Tests Passed: Standard verification and live PostGIS integration suite.
- Design Decisions: Use a closed permission catalog; unknown permissions never become grants; administrator access is limited to the catalog rather than arbitrary strings.

### 2026-07-24 - Task 31 - Implement Service Account Authentication

- Description: Added tenant-scoped service accounts, one-way credential storage, credential generation, runtime resolution, and revocation/expiration enforcement.
- Files Changed: `packages/db/migrations/0019_service_accounts.*.sql`, `apps/api/src/auth/service-account.ts`, `apps/api/src/auth/service-account.test.ts`.
- Tests Added: Credential format, hash verification, malformed and invalid secret, active account, revoked account, repository, middleware, and live runtime-role tests.
- Tests Passed: Standard verification and live PostGIS integration suite.
- Design Decisions: Generate 256-bit opaque secrets and persist only SHA-256 hashes; identify accounts by UUID; compare hashes in constant time; reject inactive, revoked, or expired accounts.

### 2026-07-24 - Task 32 - Implement Audit Logging Middleware

- Description: Added fail-closed audit middleware and transactional PostgreSQL audit persistence for authenticated user and service actions.
- Files Changed: `apps/api/src/auth/audit.ts`, `apps/api/src/auth/audit.test.ts`, `apps/api/src/request-context.ts`, authentication database migrations.
- Tests Added: Commit ordering, rollback, failure propagation, minimal metadata, actor consistency, tenant isolation, immutability, and live persistence tests.
- Tests Passed: Standard verification and live PostGIS integration suite.
- Design Decisions: Persist the audit event before the protected handler; exclude request bodies and credentials; enforce actor consistency and tenant-scoped RLS in PostgreSQL.

### 2026-07-24 - Task 33 - Add Authentication Integration Tests

- Description: Added unified user/service principal resolution, `/auth/me`, runtime database adapters, secure pool configuration, cross-role HTTP tests, and a Docker-backed live authentication flow.
- Files Changed: `apps/api/src/auth/principal.ts`, `apps/api/src/auth/runtime.ts`, `apps/api/src/auth/auth-integration.test.ts`, `apps/api/src/auth/auth-live-integration.test.ts`, `apps/api/src/app.ts`, `apps/api/src/index.ts`, `package.json`, `.github/workflows/ci.yml`, `README.md`, `packages/db/README.md`.
- Tests Added: User/service success paths, missing and unprovisioned identity, audit failure, JWKS outage, permission role matrix, real OIDC signing, restricted database role, persisted audit, and service-account revocation.
- Tests Passed: Full standard verification and the serial Docker-backed database/API live suite.
- Design Decisions: Expose one principal pipeline for users and services; create the database pool only when auth is enabled; bound pool size and statement duration; run live database tests before live API tests.

## Epic 3 Review and Hardening

- Root Cause: Review found a superseded identity resolver remained callable, audit RLS admitted null-tenant rows, audit actor fields lacked a consistency constraint, expected client errors were over-logged, JWKS availability failures were misclassified as authentication failures, and database statements had no timeout.
- Fix: Added migration `0020_auth_security_hardening`, removed the obsolete resolver, tightened audit RLS and actor constraints, corrected log severity and error classification, and added a 10-second statement timeout.
- Tests Added: Hardening migration contracts, authorization error-classification tests, audit policy/constraint tests, log-redaction tests, and repeatable live authentication tests.
- Reviews: Code, architecture, security, and performance reviews completed. The authentication boundary is cohesive, database isolation is enforced, credentials are not retained in logs or plaintext storage, and indexed identity lookups remain constant-time at expected scale.
- Verification: `npm run verify`, `npm audit`, Docker Compose validation, and the Docker-backed PostGIS/API live suite passed on 2026-07-24.

## Epic 3 Independent Review Corrections

### Database Role Enforcement

- Root Cause: Runtime-role safety existed only in deployment documentation, while the application accepted any `DATABASE_URL` and the original live test issued `SET ROLE` from a superuser connection.
- Fix: Added a startup database-role guard that rejects superusers, RLS-bypass roles, protected-table owners, non-inheriting roles, and logins without `eagleeye_runtime` membership.
- Tests Added: Unit role matrix plus live rejection of the migration superuser and acceptance of a real restricted login.
- Verification: API unit/type/lint checks and Docker-backed authentication passed.

### Audit Outcome and Tenant Integrity

- Root Cause: Audit middleware committed an operation-named event before handler completion, and independent foreign keys did not prove that an actor belonged to the audit tenant.
- Fix: Added migration `0021_audit_outcomes_actor_integrity`; audit events now distinguish recorded, attempted, succeeded, and failed outcomes, and composite foreign keys bind user/service actors to tenants.
- Tests Added: Attempt/success/failure middleware tests, migration contracts, live outcome persistence, and live cross-tenant rejection.
- Verification: Database contracts, migrations, PostGIS tests, and live API audit persistence passed.
- Design Decision: Middleware remains fail-closed for the attempted event. Future mutation services must commit the business change and success audit in one database transaction.

### HTTP and Identity Hardening

- Root Cause: Protected responses lacked explicit cache prevention, request IDs were unbounded, proxy trust was implicit, and verified request context retained unused token claims.
- Fix: Added no-store headers, bounded request-ID validation with UUID fallback, explicit trusted-proxy hop configuration, and minimal issuer/subject identity context.
- Tests Added: Cache-header, malformed request-ID, proxy-hop, future-token, and missing-claim tests.
- Verification: API integration, lint, formatting, type checking, and build checks passed.

### Scalability and Complexity

- Root Cause: Authentication logic had repeated security-context construction, and audit scale expectations were undocumented.
- Fix: Centralized user/service security-context construction and documented the distinction between access middleware and transactional mutation auditing.
- Tests Added: Existing specialized and unified middleware suites now exercise the shared context builders.
- Verification: Warm live service authentication completed in single-digit milliseconds locally; final capacity testing remains assigned to the production performance and observability epics.

### Final Correction Verification

- Date: 2026-07-24
- Task Numbers: 28-33 review corrections
- Files Changed: Authentication runtime and middleware, API configuration and logging, migration `0021`, database/API contract and live tests, environment template, README files, and project control documents.
- Tests Passed: 108 standard tests (`65` API, `1` web, `39` database, `3` shared) and 47 Docker-backed live tests (`41` database/PostGIS, `6` API authentication).
- Quality Gates: Formatting, linting, type checking, all workspace production builds, Docker Compose validation, and `npm audit --audit-level=high` passed.
- Infrastructure: PostGIS, Redis, RabbitMQ, and native ARM64 OpenSearch were healthy under Docker Desktop 4.83.0.
- Review Result: The required Epic 3 corrections are complete with no active blocker. Audit partitioning and sustained capacity testing remain planned work for the observability and production-performance epics.

## Epic 3 Full Regression Follow-up

- Date: 2026-07-24
- Task Numbers: 28-33 regression follow-up
- Description: Repeated the complete project regression and added real-process checks beyond the unit and integration suites.
- Root Cause: Native Node.js 24 ESM execution does not expose `Pool` or `Client` as named exports from the CommonJS `pg` package, although the test transformer accepted those imports.
- Files Changed: `apps/api/src/index.ts`, `apps/api/src/auth/auth-live-integration.test.ts`, `packages/db/src/migrations.ts`, `IMPLEMENTATION_LOG.md`, and `CHANGELOG.md`.
- Fix: Import the `pg` package through its default CommonJS-compatible export and keep PostgreSQL client types as erased aliases.
- Tests Passed: API process startup and `/health`, built migration CLI no-op, 108 standard tests, and 47 Docker-backed live tests.
- Infrastructure: PostGIS, Redis, RabbitMQ, and OpenSearch passed direct protocol health checks.
- Scope Note: AI runtimes, ingestion pipelines, investor dashboard workflows, and production deployment scripts are not part of the implemented Epics 1-3 baseline.

## Epic 4 Core Backend API

### 2026-07-24 - Task 34 - Build Property Service CRUD

- Description: Added authenticated property create/read/update/archive routes, safe projections, PostGIS point maintenance, and atomic mutation audits.
- Files Changed: Core property service/routes/runtime, shared contracts, migration `0022`, and property/database tests.
- Tests Added: Validation, mapping, archival, transaction ordering, migration contracts, and spatial update coverage.
- Tests Passed: Task gate and live PostGIS workflow.
- Design Decisions: Use soft archival; keep jurisdiction immutable after creation; treat canonical properties as shared intelligence.

### 2026-07-24 - Task 35 - Build Property History API

- Description: Added a bounded, deterministic timeline across ownership, MLS, tax, foreclosure, auction, legal, and tenant lifecycle records.
- Files Changed: `property-history-service.ts`, tests, routes, runtime, and shared timeline contracts.
- Tests Added: Limit validation, union coverage, ordering, and safe detail projection.
- Tests Passed: Task gate and seeded live API read.
- Design Decisions: Return one chronological contract without exposing raw source payloads.

### 2026-07-24 - Task 36 - Build Owner Service

- Description: Added trigram-backed owner search and current owner portfolio endpoints.
- Files Changed: Owner service/tests, routes/runtime, and shared owner contracts.
- Tests Added: Search bounds, projection minimization, portfolio lookup, and compliance audit wiring.
- Tests Passed: Task gate.
- Design Decisions: Exclude owner mailing addresses from the general property API.

### 2026-07-24 - Task 37 - Build Listing Service

- Description: Added MLS listing, price-history, and status-history reads.
- Files Changed: Listing service/tests, routes/runtime, and shared listing contracts.
- Tests Added: Bounded query and forbidden private/raw field assertions.
- Tests Passed: Task gate and seeded live API read.
- Design Decisions: Never return private remarks or raw licensed listing payloads.

### 2026-07-24 - Task 38 - Build Tax/Distress Service

- Description: Added tax assessments, tax bills, delinquency, auction, foreclosure, and vacancy indicators.
- Files Changed: Distress service/tests, routes/runtime, and shared distress contracts.
- Tests Added: Six-category query coverage, bounds, and raw/terms exclusion checks.
- Tests Passed: Task gate and seeded live API read.
- Design Decisions: Use explicit investment-relevant details and bounded histories.

### 2026-07-24 - Task 39 - Build Legal Event Service

- Description: Added legal event, code violation, probate, and bankruptcy reads.
- Files Changed: Legal service/tests, routes/runtime, and shared legal contracts.
- Tests Added: Category coverage and exclusion of raw payloads, evidence blobs, notes, and unnecessary party names.
- Tests Passed: Task gate and seeded live API read.
- Design Decisions: Mark legal reads compliance-relevant and minimize personal data.

### 2026-07-24 - Task 40 - Build Document/Image Metadata API

- Description: Added tenant-owned image and document metadata list/get/create/update/delete APIs.
- Files Changed: Media service/routes/tests, shared contracts, runtime, and migration `0022`.
- Tests Added: Coordinate-pair validation, immutable storage URI handling, RLS-scoped mutation, safe projections, and live cross-tenant invisibility.
- Tests Passed: Task gate and live metadata lifecycle.
- Design Decisions: Store metadata only; never proxy binary content or return extracted document text.

### 2026-07-24 - Task 41 - Build Valuation API Shell

- Description: Added bounded read-only valuation history with model and feature lineage.
- Files Changed: Valuation service/tests, routes/runtime, and shared valuation contracts.
- Tests Added: Limit checks, empty shell behavior, explicit lineage projection, and live seeded read.
- Tests Passed: Task gate and live API suite.
- Design Decisions: Defer valuation execution and writes to the owning ML epic.

### 2026-07-24 - Task 42 - Build Underwriting API Shell

- Description: Added tenant-isolated underwriting scenario lifecycle routes with reversible archival.
- Files Changed: Underwriting service/routes/tests, request helper, runtime, and shared contracts.
- Tests Added: Tenant/user ownership, server-owned output filtering, archival, RBAC, and live lifecycle.
- Tests Passed: Task gate and live API suite.
- Design Decisions: Require a human creator and prevent clients from supplying calculated ROI/IRR/NPV outputs.

### 2026-07-24 - Task 43 - Build Risk API Shell

- Description: Added append-only risk assessment create/list/get routes with nested risk factors.
- Files Changed: Risk service/routes/tests, runtime, shared contracts, and migration `0022`.
- Tests Added: Score bounds, tenant ownership, factor projection, permission checks, and live creation.
- Tests Passed: Task gate and live API suite.
- Design Decisions: Preserve historical model outputs by omitting update/delete routes.

### 2026-07-24 - Task 44 - Build Score API Shell

- Description: Added latest property score reads with tenant-profile precedence and global fallback.
- Files Changed: Score service/tests, routes/runtime, shared contracts, and migration `0023`.
- Tests Added: Fallback ordering, missing-score handling, and live global-score write denial.
- Tests Passed: Task gate and live API suite.
- Design Decisions: Keep score writes in later scoring epics and make global scores read-only to tenant sessions.

### 2026-07-24 - Task 45 - Add Service-Level Integration Tests

- Description: Added authenticated HTTP integration tests and a restricted-role Core API/PostGIS workflow covering reads, writes, RLS, spatial consistency, and auditing.
- Files Changed: Core API integration/live tests, API live-test script, migrations `0023` and `0024`, README files, and project controls.
- Tests Added: Route authentication/RBAC/validation, transactional audit context, live property/media/document/underwriting/risk workflow, global-score immutability, and jurisdiction consistency.
- Tests Passed: 58 Docker-backed live tests; final standard-suite count is recorded in the Epic 4 final gate below.
- Design Decisions: Preserve append-only live audit fixtures with unique request IDs and clean up mutable test data only.

## Epic 4 Review and Hardening

- Code Review: Services use parameterized SQL, Zod input schemas, explicit projections, stable shared contracts, and narrowly separated route/service/runtime responsibilities.
- Architecture Review: `/v1` APIs reuse the Epic 3 principal pipeline and one tenant transaction runner; valuation, score, and risk outputs remain owned by their later AI epics.
- Security Review: RLS is forced for tenant records, global intelligence is read-only where applicable, legal/licensed fields are minimized, and mutations atomically persist success audits.
- Performance Review: Queries are bounded, deterministic, and aligned with existing chronological, trigram, tenant/property, and spatial indexes. No unbounded scans or offset pagination were introduced.
- Corrections: Fixed stale spatial columns, global-score mutation access, append-only audit cleanup, and inconsistent property jurisdictions.
- Verification: Formatting, linting, type checking, builds, a zero-vulnerability dependency audit, 151 standard tests, Docker health, and 58 live database/API tests passed.
- Review Result: Epic 4 is production-ready within its defined scope and work is stopped before Epic 5.

## Epic 4 Independent Review Corrections

- Date: 2026-07-24
- Task Numbers: 34-45 review corrections
- Description: Corrected every merge-blocking issue identified by the independent Epic 4
  architecture review.
- Files Changed: Core API error handling, router, transaction runner, property/owner/listing/
  distress/legal/media/underwriting/risk services and tests; shared contracts; migrations `0025`
  and `0026`; entitlement seed fixtures; database contract/live tests; README and project controls.
- Tests Added: Database error classification, coordinate-pair validation, bounded owner cursor
  behavior, no-store `/v1` responses, generated-resource audit IDs, migration/schema contracts,
  licensed-source filtering, cross-tenant property write denial, sensitive-column denial,
  parcel/county conflicts, snapshot tenant isolation, archive exclusion, and index presence.
- Tests Passed: 158 standard tests and 63 Docker-backed live tests.
- Clean Install: Applied all 26 migrations and 4 seed files to a new disposable database, then
  passed all 63 live tests before removing the database.

### Root Causes and Fixes

- Snapshot isolation: The global materialized view did not filter archived properties and selected
  the newest tenant-specific score/risk row. It now includes active properties only and joins only
  global (`tenant_id IS NULL`) intelligence.
- Canonical property writes: Globally readable properties had no write owner. A steward tenant is
  assigned on API create, and forced RLS limits update/archive to that steward.
- Licensed data: Visibility trusted source classification alone. Active, time-bounded
  tenant/source entitlements now gate licensed listing, distress, legal, image, and document rows.
- Sensitive database access: Table-wide grants exceeded API projections. Runtime access is now
  column-level for sensitive tables, with a follow-up grant for the auction timestamp required by
  property history.
- HTTP caching: `/v1` did not set an explicit cache policy. All versioned success and error
  responses now use private no-store headers.
- Query bounds: Owner portfolios returned every current property. UUID cursor pagination uses
  `limit + 1`, a stable next cursor, and a supporting current-owner index.
- Database errors: PostgreSQL constraint failures fell through to generic `500` handling. Invalid
  values/check failures map to `400`, while unique/foreign-key/exclusion conflicts map to `409`.
- Spatial integrity: API and database rules allowed incomplete coordinate pairs and a parcel from
  another county. Zod checks, database range/pair constraints, and a composite parcel/county
  foreign key now enforce consistency.
- Audit completeness: Create services audited before exposing the generated identifier. The
  transaction runner now resolves and records the created resource ID in the atomic success audit.
- Verification gap: Existing tests relied heavily on mocked clients. The restricted-role live
  workflow now proves all of these behaviors against PostgreSQL/PostGIS.

### Final Review

- Code Review: Parameterized SQL, explicit projections, bounded query contracts, and transactional
  mutation auditing remain consistent with existing architecture.
- Architecture Review: Tenant-specific intelligence stays out of the global snapshot; entitlement
  and stewardship boundaries are enforced in both service SQL and PostgreSQL policy.
- Security Review: Forced RLS, source entitlements, column-level grants, no-store responses, and
  sanitized database errors passed real restricted-role tests.
- Performance Review: Owner and snapshot lookups have supporting indexes; all newly exposed
  collections are bounded. Production-scale plan thresholds remain assigned to the performance
  epic.
- Review Result: All required corrections are complete; final repository verification is recorded
  in the changelog and project status.

## Epic 5 Data Acquisition Pipeline

### 2026-07-24 - Task 46 - Define Acquisition Contracts and Record Identity

- Description: Added typed source records, provenance/license metadata, connector page contracts,
  strict JSON validation, canonical serialization, and deterministic SHA-256 content hashing.
- Files Changed: `packages/acquisition/src/contracts.ts`, `hashing.ts`, tests, package configuration,
  and package documentation.
- Tests Added: Source-record validation, canonical object ordering, stable hashing, and content
  change detection.
- Tests Passed: Acquisition unit, lint, formatting, type, build, and security gates.
- Design Decisions: Exclude observation time from record identity so repeated delivery of unchanged
  provider evidence deduplicates across runs.

### 2026-07-24 - Task 47 - Add Acquisition Control-Plane Schema

- Description: Added approved-source configurations, versioned checkpoints, a cross-partition
  deduplication registry, ingestion constraints/indexes, raw immutability, and the restricted
  `eagleeye_ingestion` role.
- Files Changed: Database migration `0027`, database schema contracts, acquisition source
  configuration, and tests.
- Tests Added: Migration contract, approval-state, HTTPS, secret exclusion, and database-role
  coverage.
- Tests Passed: Database contracts and live PostGIS migration tests.
- Design Decisions: Keep deduplication keys outside the monthly raw partitions so uniqueness is
  enforceable across all time and under concurrent workers.

### 2026-07-24 - Task 48 - Add Secure Source Transport

- Description: Added HTTPS-only exact-origin JSON retrieval with redirect denial, timeout and abort
  handling, bounded streaming responses, UTF-8/JSON validation, retryability classification, and
  serialized per-source rate limiting.
- Files Changed: `packages/acquisition/src/http.ts`, tests, and package documentation.
- Tests Added: SSRF-origin escape, credentials, redirects, response limits, HTTP classification,
  and rate-spacing tests.
- Tests Passed: Acquisition verification gates and zero-vulnerability dependency audit.
- Design Decisions: Classify transient failures but leave retry execution to Epic 6.

### 2026-07-24 - Task 49 - Add ArcGIS Feature Service Connector

- Description: Added deterministic offset pagination, stable ordering, geometry capture, observed
  timestamps, provider-envelope validation, and resumable checkpoints.
- Files Changed: ArcGIS connector, source configuration, registry, and tests.
- Tests Added: Multi-page reads, checkpoint resume, malformed envelopes, explicit transfer-limit
  behavior, and trailing-slash URL validation.
- Tests Passed: Connector unit and acquisition package gates.
- Design Decisions: Require layer base URLs to end in `/` so URL resolution preserves the complete
  FeatureServer layer path.

### 2026-07-24 - Task 50 - Add Socrata Connector

- Description: Added bounded `$limit`/`$offset` pagination, stable provider ordering, optional
  select/where clauses, row validation, and source-record mapping.
- Files Changed: Socrata connector, registry, and tests.
- Tests Added: Pagination, checkpoint resume, query construction, and malformed-response tests.
- Tests Passed: Connector unit and acquisition package gates.
- Design Decisions: Require explicit ordering to make offset checkpoints deterministic.

### 2026-07-24 - Task 51 - Add Licensed JSON Connector

- Description: Added cursor-based licensed-feed ingestion with injected credential resolution,
  bearer or approved custom headers, nested response paths, and provider cursor validation.
- Files Changed: Licensed JSON connector, connector registry, and tests.
- Tests Added: Secret-reference resolution, credential-header behavior, nested records/cursors, and
  missing-resolver failure tests.
- Tests Passed: Connector unit and acquisition package gates.
- Design Decisions: Resolve credentials only at request time and exclude values from persistence,
  source records, errors, and metrics.

### 2026-07-24 - Task 52 - Add Acquisition Repository

- Description: Added approved-source lookup, ingestion job lifecycle, checkpoint reads, optimistic
  checkpoint updates, and parameterized PostgreSQL persistence contracts.
- Files Changed: `packages/acquisition/src/repository.ts` and repository tests.
- Tests Added: Approval gating, job completion, transaction ordering, optimistic conflict, and
  rollback coverage.
- Tests Passed: Repository unit, integration, type, lint, and formatting gates.
- Design Decisions: Treat checkpoint version conflicts as concurrency failures rather than silently
  overwriting another run.

### 2026-07-24 - Task 53 - Add Immutable Raw Persistence and Deduplication

- Description: Added transactional deduplication claims, immutable partitioned raw inserts,
  duplicate observation counters, and checkpoint advancement.
- Files Changed: Acquisition repository, migration `0027`, persistence tests, and live integration
  tests.
- Tests Added: New-versus-duplicate records, rollback, cross-run deduplication, concurrent safety,
  raw update denial, and immutable-trigger enforcement.
- Tests Passed: Unit tests and restricted-role live PostGIS tests.
- Design Decisions: Commit each page atomically so a failed write cannot advance the resume cursor.

### 2026-07-24 - Task 54 - Add Bounded Acquisition Runner

- Description: Added source approval, connector matching, page/record ceilings, job outcomes,
  sanitized errors, completion metrics, cancellation, and accurate read/insert/duplicate/failure
  counters.
- Files Changed: `packages/acquisition/src/runner.ts` and tests.
- Tests Added: Successful multi-page runs, partial persistence failure, checkpoint preservation,
  connector mismatch, bounds, and metric behavior.
- Tests Passed: Runner unit and acquisition package gates.
- Design Decisions: A fetched page that fails persistence is counted as read and failed while its
  checkpoint remains unchanged.

### 2026-07-24 - Task 55 - Complete Registry, Role Guard, and Epic Verification

- Description: Added connector construction, fail-closed ingestion database-role checks,
  Docker-backed acquisition flow tests, root live-test wiring, documentation, and CI integration.
- Files Changed: Acquisition registry/role guard/live tests, root scripts/lockfile, CI workflow,
  READMEs, and project-control documents.
- Tests Added: Connector registry, unsafe role matrix, restricted live login, repeated-record
  deduplication, checkpoint progression, job outcomes, and raw immutability.
- Tests Passed: 196 standard tests and 102 Docker-backed live tests.
- Design Decisions: Queueing, schedules, retries, dead-letter recovery, and normalization remain
  explicit Epic 6 and Epic 7 boundaries.

## Epic 5 Review and Verification

- Root Causes: Final review found failed pages were recorded as one generic failure after already
  fetched records were omitted from read counts; ArcGIS URLs without a trailing slash could discard
  the configured layer path; completed rate-limit sleeps retained abort listeners.
- Fixes: Track the active page before persistence, pass exact failed-record counts, reject malformed
  ArcGIS base URLs, and remove abort listeners when sleeps complete.
- Tests Added: Failed-page accounting and ArcGIS trailing-slash regression tests.
- Reviews: Code, architecture, security, and performance reviews completed. Source access is
  approved and bounded, secrets are runtime-only, persistence is atomic and immutable, database
  privileges are restricted, and all runs have explicit scale ceilings.
- Verification: `npm run verify` passed with 196 standard tests. The full live suite passed 102
  tests against the normal local database and again after applying 27 migrations and 4 seeds to an
  empty verification database. Docker Compose validation and service health passed; npm reported
  zero vulnerabilities.
- Review Result: Epic 5 is production-ready within its defined scope. Work is stopped pending
  approval for Epic 6.

## Epic 5 Independent Review Corrections

### 2026-07-24 - Tasks 46-55 - Production Hardening Corrections

- Description: Corrected every required finding from the independent Epic 5 architecture review:
  timeout accounting, distributed source throttling, provenance retention, persistence scale,
  selective raw-record immutability, metric isolation, secret and cursor redaction, duplicate
  accounting, source-key validation, deterministic hashing, and ingestion-role privileges.
- Root Causes: The initial transport started its network deadline before provider admission;
  throttling state lived inside connector instances; persistence projected only record identity and
  payload through one query per record; the raw trigger treated evidence and processing metadata
  identically; optional telemetry was awaited on the outcome path; configuration checks were
  shallow; and runner counters conflated duplicate observations with canonical updates.
- Files Changed: Acquisition contracts, hashing, transport, source configuration, connectors,
  registry, repository, runner, package exports and tests; database migrations `0028` and `0029`,
  schema/live contracts, package READMEs, and project-control documents.
- Tests Added: Low-rate admission versus timeout, database-coordinated reservations, recursive
  secret rejection, cursor URL redaction, scalar provider keys, code-point-stable hashing,
  duplicate-only partial runs, metric-failure isolation, complete provenance, constant-round-trip
  5,000-record persistence, least-privilege role behavior, cancellation during slot reservation,
  and concurrent checkpoint rollback.
- Tests Passed: `npm run verify` passed 208 standard tests with 16 deliberate live-test skips;
  formatting, linting, type checking, all workspace builds, and the high-severity dependency audit
  passed. The complete Docker-backed suite passed 115 live tests on the working database and again
  on an empty database after all 29 migrations and 4 seed files were applied.
- Design Decisions: The database is authoritative for approved source rates; workers receive only
  execute permission on the reservation function. Raw provider evidence and collection provenance
  remain immutable while downstream processing status may transition. Page persistence is atomic
  and set-based, and optional metrics are best-effort side effects that cannot change a committed
  acquisition result.
- Verification: Docker Compose configuration validated, PostGIS, Redis, RabbitMQ, and OpenSearch
  were healthy on Apple Silicon, the temporary verification database was removed, and no required
  Epic 5 finding remains open.

## Epic 1 Review Corrections

- Added missing CI workflow.
- Generated `package-lock.json` for reproducible installs.
- Fixed workspace package resolution with shared package build presteps.
- Moved `@vitejs/plugin-react` to web dev dependencies.
- Made CORS environment-configurable.
- Gated OpenTelemetry startup by configuration.
- Added security/header and CORS tests.
- Updated vulnerable dependency chains until `npm audit --audit-level=high` reported zero vulnerabilities.

## Entry Template

```text
Date:
Task Number:
Description:
Files Changed:
Tests Added:
Tests Passed:
Design Decisions:
```

## Epic 6 Queue, Worker, Scheduler, and Recovery Framework

### 2026-07-24 - Task 56 - Define Orchestration Contracts

- Description: Added strict identifier-only queue envelopes, durable topology names, and bounded
  exponential retry policy contracts.
- Files Changed: `packages/orchestration` package contracts, retry policy, exports, and tests.
- Tests Added: Envelope validation/size limits, topology, retry bounds, jitter, and invalid policy.
- Tests Passed: Package unit, format, lint, type, build, and audit gates.
- Design Decisions: Keep property/source payloads out of RabbitMQ; PostgreSQL is authoritative.

### 2026-07-24 - Task 57 - Implement Durable RabbitMQ Transport

- Description: Added confirm publishing, persistent mandatory messages, durable direct exchange,
  quorum run/dead queues, manual acknowledgements, prefetch, and malformed-message dead lettering.
- Files Changed: Orchestration RabbitMQ transport, package dependencies, unit/live tests.
- Tests Added: Topology, confirms, dispositions, malformed messages, infrastructure requeue,
  active-delivery drain, and live RabbitMQ delivery.
- Tests Passed: Unit and Docker-backed RabbitMQ suites.
- Design Decisions: Acknowledge only after durable application state; drain active deliveries on close.

### 2026-07-24 - Task 58 - Add Orchestration Database Control Plane

- Description: Added schedules, jobs, attempts, outbox, indexes, constraints, selective grants, and
  transactional repositories.
- Files Changed: Migrations `0030` and `0031`, database contracts, orchestration repository/tests.
- Tests Added: Schema contracts, atomic job/outbox creation, claims, rollback, and restricted-role live access.
- Tests Passed: Database and orchestration unit/live gates.
- Design Decisions: Link every ingestion run to one immutable orchestration attempt.

### 2026-07-24 - Task 59 - Implement Idempotent Acquisition Worker

- Description: Added claim-run-complete processing, exact attempt linkage, duplicate delivery
  handling, and acknowledgement after lease-protected completion.
- Files Changed: Acquisition repository/runner, orchestration worker/repository, migration `0031`, tests.
- Tests Added: Worker ordering, terminal duplicate delivery, failure delegation, and live linkage.
- Tests Passed: Acquisition, database, orchestration, and live PostGIS/RabbitMQ gates.
- Design Decisions: Retries create new ingestion rows while preserving one orchestration job history.

### 2026-07-24 - Task 60 - Add Schedules and Polling Windows

- Description: Added approved-source due scheduling, active-stream suppression, missed-interval
  catch-up, half-open overlap windows, provider filters, and success-only watermarks.
- Files Changed: Scheduler/repository, acquisition contracts/runner, all source connectors, tests.
- Tests Added: ArcGIS/Socrata/licensed filters, scheduler cycles, locking, gating, and live watermarks.
- Tests Passed: 20 live orchestration checks plus package verification gates.
- Design Decisions: Persist windows once; provider connectors translate the same `[start,end)` contract.

### 2026-07-24 - Task 61 - Add Durable Retry and Outbox Relay

- Description: Added safe failure classification, bounded jittered backoff, atomic retry/dead state,
  outbox leases, confirmed relay publishing, release on failure, and cycle metrics.
- Files Changed: Failure policy, retry repository methods, outbox relay, worker wiring, tests.
- Tests Added: HTTP/database/cancellation classification, exhaustion, message redaction, confirms,
  delayed outbox transactions, and publish failure behavior.
- Tests Passed: 26 live orchestration checks and zero high-severity audit findings.
- Design Decisions: Persist allowlisted error type/status/code only; broker failures never erase outbox state.

### 2026-07-24 - Task 62 - Add Dead Letters and Controlled Replay

- Description: Added terminal dead events, replay audit ledger, operator attribution, preserved
  attempt history, bounded additional attempts, and replay command support.
- Files Changed: Migration `0032`, repository, worker replay command, database/live tests.
- Tests Added: Terminal transition, replay validation, attempt budget, audit ledger, and live replay.
- Tests Passed: 29 live checks after migration application.
- Design Decisions: Replay increases the existing lifetime budget rather than resetting attempt numbers.

### 2026-07-24 - Task 63 - Add Lease and Crash Recovery

- Description: Added lease heartbeats, acquisition abort on lease loss, expired-job/orphan-ingestion
  recovery, stale outbox release, missing-delivery reconciliation, and graceful queue draining.
- Files Changed: Worker, repository, recovery service, RabbitMQ transport, runtime wiring, tests.
- Tests Added: Heartbeat loss, stale work, orphan ingestion finalization, undispatched jobs, and shutdown drain.
- Tests Passed: 34 live orchestration checks plus package gates.
- Design Decisions: Recovery is duplicate-safe and PostgreSQL-driven; intrinsic retryability is
  retained even when the attempt budget is exhausted.

### 2026-07-24 - Task 64 - Assemble Production Worker Runtime

- Description: Added validated worker process, restricted credential resolver, structured logs,
  health endpoints, periodic loops, pruned ARM64 image, Compose runtime profile, CI RabbitMQ, and docs.
- Files Changed: `apps/worker`, `Dockerfile.worker`, Compose, CI, environment example, root/database docs.
- Tests Added: Configuration/TLS, credential allowlist, health policy, container health, and SIGTERM smoke tests.
- Tests Passed: Worker unit/lint/type/build; final ARM64 image became healthy and stopped cleanly.
- Design Decisions: Every replica runs all loops safely through database claims; production refuses
  unencrypted database or broker configuration.

## Epic 6 Final Review and Verification

- Root Causes: Review found bounded provider runs could advance a watermark while a continuation
  cursor remained; broker poison limits could remove a delivery while PostgreSQL still showed a
  queued job; outbox cycle failures lacked explicit runtime counts.
- Fixes: Convert residual continuation cursors into retryable partial runs, reconcile queued work
  without pending/publishing outbox events, report publish failures, and prune development
  dependencies from the runtime image.
- Tests Added: Continuation checkpoint retry, missing broker delivery recovery, outbox cycle counts,
  clean 32-migration rehearsal, and rebuilt image health/shutdown.
- Tests Passed: 245 standard tests, 154 live tests, format, lint, type checking, all production
  builds, Compose validation, all 33 clean migrations, ARM64 image smoke test, and zero audit findings.
- Final Reviews: Code, architecture, security, and performance reviews found no merge-blocking
  issue. Queries are bounded and index-backed; production load thresholds remain in the performance epic.

## Epic 6 Independent Review Corrections

### 2026-07-24 - Tasks 56-64 - Production Hardening Corrections

- Description: Corrected every required finding from the independent Epic 6 review: broker
  lifecycle and mandatory-return handling, bounded missing-delivery recovery, database-clock lease
  decisions, replay authorization, database-role validation, set-based scheduler/recovery queries,
  failure-path coverage, AMQP timestamps, relay concurrency, and outbox retention.
- Root Causes: The initial RabbitMQ wrapper treated confirms as complete routing assurance and did
  not supervise connection loss; missing-delivery reconciliation could publish indefinitely;
  worker-supplied clocks could disagree across replicas; replay trusted a CLI actor string and the
  ingestion role had replay privileges; scheduler/recovery processing issued per-row queries; and
  failure-mode tests did not exercise unroutable messages, dependency loss, or recovery exhaustion.
- Files Changed: RabbitMQ transport and tests; worker dependency supervision, replay CLI,
  configuration, health, and documentation; orchestration repository, scheduler, relay, recovery,
  database-role guards, and tests; migration
  `0034_epic6_orchestration_review_hardening`; schema/live contracts; root architecture,
  environment, database, and project-control documentation.
- Tests Added: Mandatory unroutable return, confirm timeout and connection failure, dependency-loss
  shutdown, unsafe operator-role rejection, database-clock scheduling and lease expiry, concurrent
  scheduler claims, bounded missing-delivery exhaustion, trusted replay attribution, retention
  purge, and bounded relay concurrency.
- Tests Passed: `npm run verify` passed 266 standard tests, formatting, linting, type checking,
  every workspace build, and the high-severity dependency audit. The Docker-backed suite passed
  175 live tests on both the working database and a clean database after all 34 migrations.
- Design Decisions: RabbitMQ loss is a fail-fast process-level dependency failure; PostgreSQL is
  authoritative for time and orchestration state; replay requires a separate operator connection
  and records `session_user`; set-based transitions replace row loops; missing delivery receives
  three visibility-delayed recovery attempts; outbox publication is concurrency-bounded and
  published events have an explicit retention path.
- Verification: Docker Compose configuration validated, RabbitMQ recovered after an intentional
  outage, the worker changed from healthy to unhealthy and exited with code 1 when the broker was
  stopped, the ARM64 image built successfully, and no required Epic 6 finding remains open.

## Epic 7 Normalization and Entity Resolution

### 2026-07-24 - Task 65 - Define Normalization Contracts and Profiles

- Description: Added strict raw, normalized-property, profile, candidate, and match-decision
  contracts with bounded thresholds and Louisiana/California jurisdiction support.
- Files Changed: `packages/normalization/src/contracts.ts`, package configuration, exports, README.
- Tests Added: Contract acceptance, rejection, threshold, and package-boundary coverage.
- Tests Passed: Normalization unit, format, lint, type, build, and audit gates.
- Design Decisions: Version mapping profiles independently from source configuration and preserve
  the exact profile identifier/version on every canonical source link.

### 2026-07-24 - Task 66 - Implement Address Normalization

- Description: Added deterministic Unicode folding, casing, direction/suffix expansion, unit
  handling, city normalization, and ZIP/ZIP+4 parsing.
- Files Changed: `packages/normalization/src/address.ts`, `text.ts`, and domain tests.
- Tests Added: California and Louisiana address variants, units, directions, suffixes, and ZIP+4.
- Tests Passed: Focused normalization domain tests and package verification.
- Design Decisions: Preserve raw address text while matching only on a stable normalized form.

### 2026-07-24 - Task 67 - Implement Parcel Normalization

- Description: Added format-insensitive APN normalization and county-FIPS-scoped parcel keys.
- Files Changed: `packages/normalization/src/parcel.ts` and domain tests.
- Tests Added: Punctuation variants, invalid length/content, and cross-county key separation.
- Tests Passed: Focused domain and package gates.
- Design Decisions: Never treat an APN as globally unique; county jurisdiction is mandatory.

### 2026-07-24 - Task 68 - Implement Owner Normalization

- Description: Added normalized owner names, mailing addresses, and person/corporation/trust/estate
  classification flags.
- Files Changed: `packages/normalization/src/owner.ts` and domain tests.
- Tests Added: Corporate suffix, trust, estate, individual, whitespace, and invalid-name cases.
- Tests Passed: Focused domain and package gates.
- Design Decisions: Store source-owner links separately from canonical owners so later identity
  refinement does not erase source provenance.

### 2026-07-24 - Task 69 - Implement Versioned Source Mapping

- Description: Added safe dotted-path profile mappings, common provider aliases, required-field
  validation, and normalized physical attributes.
- Files Changed: `packages/normalization/src/mapping.ts`, contracts, and mapping tests.
- Tests Added: Default/profile mappings, nested paths, malformed payloads, and physical fields.
- Tests Passed: Mapping unit, type, lint, build, and audit gates.
- Design Decisions: Profiles are data, not executable expressions; mapping cannot invoke provider
  code or interpolate SQL.

### 2026-07-24 - Task 70 - Implement Deterministic Property Matching

- Description: Added county-blocked exact APN and normalized-address resolution with duplicate-safe
  ambiguity handling.
- Files Changed: `packages/normalization/src/matcher.ts` and domain tests.
- Tests Added: Exact parcel/address matches, cross-county exclusions, and duplicate candidates.
- Tests Passed: Matcher unit and package gates.
- Design Decisions: County/APN exact matches outrank address evidence; non-unique exact evidence
  cannot auto-merge.

### 2026-07-24 - Task 71 - Implement Probabilistic Entity Resolution

- Description: Added weighted address/APN/street/ZIP scoring, configurable thresholds, candidate
  separation, explainable reasons, and bounded candidate retrieval.
- Files Changed: Matcher, repository candidate projection, migration `0035`, and tests.
- Tests Added: Auto-match, review, new-property, separation, and score-boundary cases.
- Tests Passed: Unit, database contract, and restricted-role live PostGIS gates.
- Design Decisions: Weighted auto-match requires both threshold clearance and a 0.05 lead over the
  runner-up; ambiguity always enters review.

### 2026-07-24 - Task 72 - Persist Canonical Links, Provenance, and Reviews

- Description: Added canonical property/owner source links, field observations, review cases,
  idempotent canonical persistence, and immutable raw-record lineage.
- Files Changed: Migrations `0035` through `0038`, repository, live tests, database contracts.
- Tests Added: New/matched/review outcomes, repeated hashes, owner links, field lineage, role
  denial, safe failure state, and run leases.
- Tests Passed: Database and normalization unit/live suites.
- Design Decisions: Workers use fixed-search-path security-definer functions and receive no direct
  canonical-property write or broad raw-payload read permission.

### 2026-07-24 - Task 73 - Integrate Normalization into the Worker

- Description: Inserted normalization after successful raw acquisition and before orchestration
  completion, with safe structured counters and runtime configuration.
- Files Changed: `apps/worker`, `Dockerfile.worker`, `.env.example`, root scripts/lockfile, docs.
- Tests Added: Worker configuration defaults/bounds and production image package/runtime smoke.
- Tests Passed: Worker tests, complete workspace build, healthy image, readiness/liveness, SIGTERM.
- Design Decisions: Completed normalization runs are idempotent; active foreign leases and
  infrastructure failures propagate to the existing durable retry/dead-letter policy.

### 2026-07-24 - Task 74 - Harden and Verify Production-Scale Normalization

- Description: Added bounded raw readers, safe failure marking, database-clock leases, fatal versus
  record-error separation, the raw paging index, architecture/operations docs, and full regression.
- Files Changed: Runner/repository/tests, migrations `0036` through `0040`, database contracts,
  architecture, READMEs, CI/live scripts, and project-control documents.
- Tests Added: Lease conflict, persistence retry propagation, SQLSTATE sanitization, bounded paging,
  migration ordering, and clean-database integration.
- Tests Passed: 300 standard tests and 210 Docker-backed live tests; format, lint, type checking,
  all builds, Compose validation, 40 clean migrations, 4 seeds, worker smoke, and zero audit findings.
- Design Decisions: Mapping/profile defects are quarantined per record; database, lease,
  cancellation, and unexpected failures fail the run. Raw pages use an indexed keyset cursor.

## Epic 7 Final Review and Verification

- Reviews: Code, architecture, security, and performance reviews completed. The implementation
  matches the Epic 7 scope, keeps evidence provenance, avoids broad database grants, bounds every
  page/candidate set, and routes ambiguous identity decisions to humans.
- Corrections: Unexpected repository failures no longer become partial data outcomes; active lease
  conflicts are retryable; SQLSTATE-only failure summaries are retained; job-scoped raw paging now
  has a matching partitioned-table index; the Mermaid diagram renders correctly.
- Verification: A disposable database applied all 40 migrations and 4 seed sets before the full
  210-test live suite passed. The production ARM64 worker image built with zero dependency audit
  findings, became healthy against Compose services, served readiness/liveness, and exited 0 on
  SIGTERM. The temporary database and container were removed.
- Review Result: Epic 7 is production-ready within its defined scope. Work is stopped pending
  approval for Epic 8.

## Epic 7 Independent Review Corrections

### 2026-07-24 - Tasks 65-74 - Correct Integrity, Scale, and Recovery Findings

- Description: Closed concurrent canonical creation races; replaced property-record-derived owner
  identity with owner fingerprints; added ownership and physical transition history; made canonical
  address/owner/physical values observation-time aware; validated immutable raw, job, source,
  profile, and candidate lineage; made profile defects fatal; batched page database operations; and
  renewed normalization leases continuously.
- Root Causes: Candidate discovery and creation were separate operations; persistence trusted
  caller JSON; owner links reused property source keys; canonical writes only touched first-seen
  values; profile lookup lived inside record-error isolation; and lease renewal/database calls were
  organized around individual records.
- Files Changed: Migration `0041`, normalization contracts/repository/runner and tests, worker
  acquisition pipeline and tests, database contracts, architecture, package READMEs, project
  status, technical debt, and changelog.
- Tests Added: Concurrent new-decision deduplication, owner and physical history transitions,
  forged-lineage rejection, malformed/missing profile failures, mid-page heartbeat, 500-record
  constant query counts, and acquisition-normalization ordering/failure propagation.
- Verification: The complete gate passed formatting, all lint/type checks, 308 standard tests, 217
  Docker-backed live tests, all production builds, Compose validation, and a zero-vulnerability
  high-severity dependency audit. All 32 normalization live assertions passed. A disposable
  database applied all 41 migrations and 4 seed sets and was then removed.
- Design Decisions: Immutable raw records are the authority for lineage; advisory transaction
  locks serialize canonical identity; source observation time controls canonical state; historical
  evidence remains append-only; and configuration failures enter durable orchestration recovery.
- Review Result: All required independent-review corrections are implemented and verified. Epic 7
  is production-ready and ready to merge; Epic 8 remains stopped pending approval.

## Epic 8: GIS and Spatial Enrichment

### 2026-07-25 - Task 75 - Define GIS Contracts and Coordinate Policy

- Description: Added strict WGS84 coordinate/evidence, viewport, run-request, counter, and
  confidence contracts in the new `@eagleeye/gis` workspace.
- Files Changed: `packages/gis/package.json`, `packages/gis/tsconfig.json`,
  `packages/gis/src/contracts.ts`, package exports, README, and workspace lockfile.
- Tests Added: Coordinate bounds, lineage pairing, viewport bounds, and confidence ceilings.
- Tests Passed: Focused GIS lint, type, unit, build, formatting, and offline audit gates.
- Design Decisions: EPSG:4326 is canonical; confidence is method-capped; spatial requests are
  limited to 1,000 records and 10-degree viewports.

### 2026-07-25 - Task 76 - Add Spatial Persistence and Run Control

- Description: Added immutable coordinate observations, spatial run counters/leases, geometry
  integrity, supporting indexes, and role-checked run-control functions.
- Files Changed: Migrations `0042`, GIS repository and tests, database contracts.
- Tests Added: Migration contract, repository lease/bounds, and restricted-role live run control.
- Tests Passed: Database/GIS unit, build, and live PostGIS gates.
- Design Decisions: One reclaimable spatial run exists per ingestion job; workers access bounded
  security-definer functions through `eagleeye_ingestion`.

### 2026-07-25 - Task 77 - Implement Coordinate Enrichment and History

- Description: Added validated source-coordinate selection, parcel-centroid fallback, immutable
  observations, lineage, and observation-time-aware canonical updates.
- Files Changed: Migration `0043`, GIS repository/live tests, coordinate database contracts.
- Tests Added: Source/fallback policy, stale-evidence prevention, lineage, SRID, and live history.
- Tests Passed: Focused gates and the restricted live GIS suite.
- Design Decisions: The newest valid source coordinate wins; invalid newer evidence cannot mask
  older valid evidence; parcel confidence is capped at 0.90.

### 2026-07-25 - Task 78 - Assign Neighborhoods

- Description: Added idempotent neighborhood reconciliation using exact point-in-polygon coverage.
- Files Changed: Migration `0044`, GIS repository/live tests, neighborhood contracts.
- Tests Added: Overlap determinism, stale-link removal, bounds, permissions, and live idempotency.
- Tests Passed: 79 database assertions at completion plus nine live GIS assertions.
- Design Decisions: Select the smallest covering polygon per neighborhood type with stable UUID
  tie-breaking.

### 2026-07-25 - Task 79 - Assign Schools

- Description: Added attendance-zone assignment and bounded nearest-school fallback.
- Files Changed: Migration `0045`, GIS repository/live tests, school contracts.
- Tests Added: Zone precedence, per-type determinism, 20-mile bound, and repeat execution.
- Tests Passed: 82 database assertions and ten live GIS assertions after correction.
- Design Decisions: One school per type; zones have confidence 1.0, nearest fallback 0.6; assignment
  reconciliation uses separate delete/insert statements for PostgreSQL snapshot correctness.

### 2026-07-25 - Task 80 - Calculate Crime Statistics

- Description: Added explicit trailing-year, one-mile crime aggregation, category counts,
  severity-weighted index, county percentile, and indexed county cohorts.
- Files Changed: Migration `0046`, GIS repository/live tests, crime contracts.
- Tests Added: Time/radius reproducibility, severity/category math, county rank, and live persistence.
- Tests Passed: 85 database assertions and eleven live GIS assertions before final regression.
- Design Decisions: The caller supplies the as-of date; county is denormalized for cohort scale;
  percentile compares identical periods and radii.

### 2026-07-25 - Task 81 - Enrich Environmental Risks

- Description: Added flood coverage, ten-mile hazard exposure, five-mile environmental proximity,
  risk scoring, evidence, and idempotent reconciliation.
- Files Changed: Migration `0047`, GIS repository/live tests, environmental-risk contracts.
- Tests Added: Flood recency/SFHA, spatial prefilters, exact distance, counters, and live outputs.
- Tests Passed: 88 database assertions and twelve live GIS assertions at completion.
- Design Decisions: Geometry bounding boxes precede geography distance; as-of dates make replay
  deterministic; one current flood zone is selected by recency and smallest area.

### 2026-07-25 - Task 82 - Expose Spatial Query APIs

- Description: Added property spatial context and bounded point GeoJSON endpoints with shared
  contracts, tenant transactions, authentication, permissions, auditing, and read-only grants.
- Files Changed: Migration `0048`, shared API contracts, spatial service/routes/runtime, API tests.
- Tests Added: Viewport validation, keyset paging, entitlement filters, route auditing, and live
  restricted-runtime API access.
- Tests Passed: 89 database assertions, 111 API assertions, and 12 live API assertions.
- Design Decisions: Raw polygons are not returned; source-linked details require entitlement;
  responses are private/no-store and pages contain at most 1,000 points.

### 2026-07-25 - Task 83 - Integrate and Harden the GIS Runtime

- Description: Added the lease-aware GIS runner after normalization, heartbeat/recovery behavior,
  worker configuration/logging, Docker packaging, root live-suite wiring, and runbooks.
- Files Changed: GIS runner/tests, worker pipeline/config/runtime/tests, Dockerfile, Compose,
  environment example, root scripts, README, architecture, and project controls.
- Tests Added: Stage order, bounded paging, counters, completed-run no-op, lease conflict, failure
  finalization, durable retry propagation, and configuration limits.
- Tests Passed: 345 standard tests and 252 live tests; all lint/type/format/build gates; Compose
  validation; ARM64 worker image build; zero-vulnerability offline audit.
- Design Decisions: GIS completes before delivery acknowledgement; stages execute sequentially to
  bound database pressure; failed/expired runs are idempotently reclaimable; original failures are
  preserved for durable classification.

### Epic 8 Review Result

- Code Review: Corrected valid-coordinate ordering and PostgreSQL school reconciliation behavior.
- Architecture Review: Confirmed GIS remains inside the durable acquisition boundary and uses the
  existing database authority, retry, audit, entitlement, and role models.
- Security Review: Confirmed fixed search paths, caller-role checks, bounded inputs, read-only API
  grants, source entitlements, no raw polygon output, and zero high-severity dependency findings.
- Performance Review: Confirmed keyset paging, GiST/bounding-box predicates, sequential worker
  pressure, county-denormalized percentile cohorts, bounded API pages, and successful image build.
- Review Result: Epic 8 is production-ready and ready to merge. Epic 9 has not started.

### 2026-07-25 - Epic 8 Independent Review Corrections

- Root Causes: Derived crime statistics discarded contributor-source lineage; school assignments
  checked school but not zone provenance; GIS tables relied on service-query filtering instead of
  database RLS; a null `LEFT JOIN` crime row contributed severity one; county percentile updates
  were restricted to requested properties; reference-layer changes had no fan-out to existing
  properties; lease ownership had no generation fence inside mutating stages; school fallback used
  `current_date`; map viewports were too broad; response contracts and observation callbacks were
  insufficiently defensive.
- Description: Added migration `0049_epic8_review_hardening`, moved the GIS repository and runner
  to generation-fenced v2 functions, added durable source invalidation scopes, contributor-aware
  forced RLS, zero-incident and full-cohort crime corrections, deterministic school dates, tighter
  map limits and index support, explicit shared spatial contracts, and best-effort observation
  callbacks.
- Files Changed: Migration `0049`; GIS repository, runner, contracts, live tests, and README;
  worker pipeline/tests; shared API contracts; spatial API validation/tests; database contracts;
  architecture, root README, project controls, technical debt, and changelog.
- Tests Added: Zero-incident crime, full-county percentile refresh, licensed-derived-data denial,
  reference invalidation fan-out, school-year replay, stale-generation takeover, telemetry
  isolation, one-degree viewport validation, migration security/fencing contracts, and map-index
  contracts.
- Tests Passed: 352 standard tests and 260 Docker-backed live tests across database, acquisition,
  normalization, orchestration, GIS, authentication, and Core API suites.
- Verification: Formatting, workspace lint, type checking, all production builds, the frontend
  Vite bundle, migration down/up, runtime-profile Compose validation, healthy PostGIS/Redis/
  RabbitMQ/OpenSearch services, the ARM64 acquisition-worker image build, and an offline
  high-severity dependency audit with zero vulnerabilities all passed.
- Design Decisions: Derived GIS output is hidden unless every contributing source is accessible;
  invalidations are deduplicated by source/reason/jurisdiction and claimed by a run; successful
  completion resolves claims; monotonically increasing generations plus advisory transaction locks
  fence stale stage writers; all temporal stages use one run as-of date; wider map delivery remains
  deferred to cached tiles/clustering in Epic 9.
- Review Result: All required independent-review corrections are implemented. Epic 8 is
  production-ready and ready to merge; Epic 9 has not started.

### 2026-07-25 - Tasks 84-91 - Epic 9 Search and Caching

- Description: Added a production search capability backed by a coalescing PostgreSQL projection
  outbox, strict OpenSearch documents, external-generation bulk writes and tombstones, signed
  query-bound cursors, tenant-scoped Redis caching, bounded geotile clusters, authenticated API
  routes, a dedicated indexer, and a least-privilege reindex operation.
- Files Changed: Migrations `0050`-`0051`; new `packages/search` and `apps/search-worker`
  workspaces; API search runtime, routes, services, configuration, and shared contracts; worker
  Dockerfile and Compose profile; CI, environment examples, architecture, READMEs, dependency
  manifests, lockfile, and project controls.
- Tests Added: Strict contract and mapping tests; cursor tamper/query-replay tests; cache
  tenant/fail-open tests; fenced indexer and malformed-bulk tests; migration security contracts;
  API service and route coverage; worker configuration, role, and health tests; live PostGIS,
  OpenSearch, and Redis projection/search/cache coverage.
- Tests Passed: 391 standard tests and 269 Docker-backed live tests across the project. The
  strengthened live search regression also passed after adding executed physical-delete and
  tenant-specific score-isolation assertions.
- Verification: Formatting, workspace lint, type checking, all production builds, frontend Vite
  build, Compose validation, reproducible `npm ci` in the search-worker image, restricted database
  role startup, outbox processing, liveness/readiness endpoints, and dependency audits with zero
  vulnerabilities all passed.
- Design Decisions: PostgreSQL is authoritative; one coalesced row per property bounds backlog
  growth. External generations fence stale workers. Search cursors are HMAC-signed and bound to the
  normalized query. Cache keys include tenant, epoch, and query digest. Redis fails open with short
  TTLs; OpenSearch outages become sanitized `503` responses. Indexing and reindexing use separate
  restricted capability roles.

### Epic 9 Independent Review Result

- Code Review: Corrected physical-delete triggers, global-versus-tenant intelligence projection,
  cursor replay across changed queries, cache invalidation after stale database completion,
  malformed bulk-response handling, and sanitized OpenSearch transport failures.
- Architecture Review: Confirmed PostgreSQL authority, coalesced outbox delivery, bounded
  search-after pagination, dedicated indexer ownership, and independent cache degradation.
- Security Review: Confirmed authenticated permission checks and protected-operation audits,
  tenant-scoped cache keys, strict schemas, bounded inputs, secret minimization, TLS enforcement in
  production configuration, fixed-search-path database functions, and least-privilege worker and
  operator roles.
- Performance Review: Confirmed bounded bulk claims, skip-locked leases, keyset reindexing,
  three-shard strict index mapping, capped result counts, short cache TTLs, and geotile aggregation
  instead of raw wide-area point delivery.
- Review Result: No significant issues remain. Epic 9 is production-ready and ready to merge.

### 2026-07-25 - Tasks 92-97 - Epic 10 ML Platform Foundation

- Description: Added governed feature/model contracts, canonical feature hashing, immutable feature
  snapshots, training/evaluation/deployment control tables, SHA-256-verified JSON-only model
  loading, deterministic linear/logistic inference, confidence intervals and contributions,
  idempotent prediction requests, and lease/generation-fenced persistence.
- Files Changed: Migration `0052`; new `packages/ml` workspace and README; root live-suite script,
  lockfile, CI ML integration flag, architecture, root README, and project controls.
- Tests Added: Feature schema/hash validation, model artifact integrity and metadata checks,
  inference/confidence/contribution behavior, repository mapping, failure sanitization,
  malformed-feature isolation, database contracts, and a restricted-role live lifecycle covering
  feature registration through persisted prediction.
- Tests Passed: 401 project-wide standard tests and 273 Docker-backed live tests at the shared
  regression checkpoint. The final focused ML gate passed eight unit tests and one live test after
  review hardening.
- Verification: Formatting, all workspace lint/type/build gates, frontend Vite bundle, migration
  rollback/reapply, workspace lock resolution, restricted direct-table denial, and npm installation
  audit with zero vulnerabilities passed.
- Design Decisions: PostgreSQL is the ML control-plane authority. Feature and model versions are
  immutable. Production deployment requires immutable passed evaluation evidence. Runtime
  artifacts are bounded non-executable JSON with size and digest verification. Requester,
  inference, and operator capabilities are separate. Confidence is calibration multiplied by
  feature completeness, with a 95% residual interval for the safe regression runtime.

### Epic 10 Independent Review Result

- Code Review: Corrected interval tuple typing, idempotency-key input collisions, null output
  validation, malformed claimed-feature batch poisoning, and migration rollback resilience.
- Architecture Review: Confirmed the foundation supports later domain engines without embedding
  valuation, vision, risk, or scoring policy prematurely.
- Security Review: Confirmed no executable model deserialization, bounded artifact size,
  constant-time digest comparison, sanitized error persistence, fixed search paths, direct-table
  denial, forced tenant RLS on feedback, and separated capability roles.
- Performance Review: Confirmed bounded 100-row skip-locked claims, indexed pending work, immutable
  snapshot deduplication, active-deployment uniqueness, retry budgets, and capped explanation size.
- Review Result: No significant issues remain. Epic 10 is production-ready and ready to merge.

### 2026-07-25 - Tasks 98-105 - Epic 11 Valuation and Investment Engines

- Description: Added typed valuation/finance contracts, bounded spatial comparable retrieval,
  deterministic comp similarity and adjustments, ARV and rent estimation, flip and rental return
  models, target-constrained offer recommendations, confidence/sensitivity outputs, and durable
  estimate and recommendation evidence.
- Files Changed: Migration `0053`; ML valuation contracts, math, comparable, ARV, rental, return,
  offer, and repository modules; unit/contract/live tests; ML and architecture READMEs; project
  controls.
- Tests Added: Comp eligibility and adjustment, minimum evidence, rent estimates, finance formulas,
  target ROI binding, future evidence, invalid input, repository mapping and evidence encoding,
  migration security/integrity contracts, and a restricted-role PostGIS lifecycle.
- Tests Passed: 417 project-wide standard tests and 277 Docker-backed tests, including two ML live
  workflows, plus migration apply/rollback/reapply.
- Verification: Formatting, all workspace lint/type/build gates, frontend Vite production build,
  Compose validation, four healthy infrastructure services, PostGIS source retrieval, atomic comp
  persistence, idempotent replay, tenant recommendation persistence, and the offline high-severity
  advisory audit with zero vulnerabilities passed.
- Design Decisions: Calculation modules are pure and deterministic. Candidate reads are
  county/type/radius/age bounded. Three comps are required. Offer ceilings use the stricter target
  profit or target ROI and subtract confidence-aware uncertainty. PostgreSQL stores complete
  source lineage through fixed-search-path capability functions.

### Epic 11 Independent Review Result

- Code Review: Corrected target ROI being explanatory rather than binding, future-dated evidence,
  excessive rental adjustments, JavaScript-array JSON encoding, and numeric precision on
  idempotent retries.
- Architecture Review: Confirmed valuation remains a domain layer over the Epic 10 ML foundation,
  with PostgreSQL/PostGIS authoritative for evidence and no new service or dependency boundary.
- Security Review: Added comp source/property integrity, recommendation evidence/property
  integrity, forced tenant RLS, bounded inputs, direct-table denial, and fixed search paths.
- Performance Review: Confirmed indexed county/type spatial prefilters, radius/age/result caps,
  no unbounded evidence arrays, and atomic set-based evidence inserts.
- Review Result: No significant issues remain. Epic 11 is production-ready and ready to merge.

### 2026-07-25 - Tasks 106-113 - Epic 12 Vision Renovation Analysis

- Description: Added strict vision asset/output contracts, SHA-256 and MIME verification, all
  required repair categories, scope-aware cost estimation, view/quality confidence, high-risk
  escalation, effective-dated regional catalogs, immutable evidence, and human review.
- Files Changed: Migration `0054`; ML vision contracts, runtime, estimator, repository, unit and
  live tests; ML, architecture, root, and project-control documentation.
- Tests Added: Image integrity/signature and identity checks, bounded output validation, duplicate
  scope handling, structural escalation, sparse-image reserves, missing costs, JSON repository
  mapping, database contracts, migration rollback, and restricted-role end-to-end lifecycle.
- Tests Passed: 428 project-wide standard tests and 281 Docker-backed tests, including three ML
  live workflows and migration rollback/reapply.
- Design Decisions: Model execution is injected behind a non-executable adapter boundary. Missing
  visual evidence increases uncertainty rather than proving zero repair. Catalogs are regional,
  effective-dated, complete across 14 categories, and explicitly activated. Worker, operator, and
  reviewer capabilities are separate.

### Epic 12 Independent Review Result

- Code Review: Corrected legacy finding-type compatibility, JavaScript-array JSON encoding,
  image-delete behavior, global idempotency, output collision detection, MIME spoofing,
  basis-scaled unseen reserves, and historical catalog reproducibility.
- Architecture Review: Confirmed the vision engine extends the ML trust boundary without choosing
  or embedding a vendor/model and produces a valuation-compatible repair range.
- Security Review: Confirmed bounded bytes/dimensions/findings, signature and digest checks,
  fixed-search-path functions, direct-table denial, forced tenant RLS, evidence-property/model
  integrity, and separate reviewer authority.
- Performance Review: Confirmed 25 MiB/20,000-pixel input ceilings, 500 findings per image, 100
  images per estimate, set-based persistence, indexed property/image lookups, and no unbounded
  inference payloads.
- Review Result: No significant issues remain. Epic 12 is production-ready and ready to merge.

### 2026-07-25 - Tasks 114-122 - Epic 13 Professional Investment Scoring

- Description: Added a governed 145-factor catalog, direction-aware normalization, flip/rental
  strategy weighting, conservative missing-data treatment, freshness confidence, critical-risk
  caps, deterministic risk/competition/trend predictions, and reconstructable explanations.
- Files Changed: Migration `0055`; ML scoring contracts, catalog, estimators, scorer, repository,
  unit and live tests; ML, architecture, root, changelog, and project-status documentation.
- Tests Added: Catalog uniqueness and bounds, normalization and missing-data confidence, critical
  caps, future/duplicate evidence, monthly trend continuity, competition pressure, noisy-or risk,
  repository JSON mapping, database governance/security contracts, and a restricted-role live
  profile-to-score lifecycle with replay collision checks.
- Tests Passed: 439 project-wide standard tests and 283 Docker-backed tests, including four ML
  live workflows and migration rollback/reapply.
- Design Decisions: Missing factors remain visible with conservative values and zero confidence.
  Profile versions are immutable and explicitly activated. Market trends require contiguous
  monthly non-future evidence. Score, competition, trend, confidence, and all factor contributions
  persist atomically through a tenant-scoped least-privilege function.

### Epic 13 Independent Review Result

- Code Review: Corrected count-based annualization for irregular trend observations, rejected
  negative and materially gapped market series, and extended idempotency collision checks to
  competition and trend payloads.
- Architecture Review: Confirmed scoring composes normalized, GIS, valuation, renovation, and ML
  evidence without adding a new service boundary or changing approved architecture.
- Security Review: Confirmed fixed-search-path functions, direct-table revocation, forced tenant
  RLS, tenant-bound profile authorship, immutable definitions, bounded payloads, and separated
  operator/engine capabilities.
- Performance Review: Confirmed constant-time in-memory factor evaluation, 145-row bounded
  evidence snapshots, indexed tenant ranking and property history, and single-transaction
  persistence.
- Review Result: No significant issues remain. Epic 13 is production-ready and ready to merge.

### 2026-07-25 - Tasks 123-133 - Epic 14 Autonomous Acquisition Agent

- Description: Added an ingestion-scoped autonomous coordinator that discovers affected canonical
  properties, creates tenant/profile work, executes nine ordered intelligence stages, ranks
  opportunities, and emits durable alert candidates within the existing acquisition delivery.
- Files Changed: Migration `0056`; new agent workspace contracts, coordinator, repository, role
  guard, unit and live tests; acquisition-worker pipeline/runtime/configuration/container files;
  environment, database, architecture, and project-control documentation.
- Tests Added: Stage ordering and validation, bounded concurrency, retryable and terminal failure
  handling, heartbeat and cycle recovery behavior, idempotent replay, safe generation parsing,
  SQL adapter mapping, role capability checks, migration contracts, worker pipeline sequencing,
  and a restricted-role PostGIS lifecycle.
- Tests Passed: 451 project-wide standard tests and 287 Docker-backed tests, including the
  restricted-role agent lifecycle, plus migration `0056` rollback/reapply.
- Design Decisions: The agent coordinates immutable outputs owned by existing domain engines
  rather than duplicating model logic. Missing evidence is a stable skipped stage. PostgreSQL owns
  cycle/work/rank/outbox state; the existing scheduler, source throttles, retry policy, dead-letter
  handling, and recovery loops remain authoritative.

### Epic 14 Independent Review Result

- Code Review: Corrected intelligence-stage resolution that checked worker identity but omitted
  the exact property-work lease generation.
- Architecture Review: Confirmed the coordinator preserves existing domain-engine ownership,
  executes a fixed stage contract, and remains inside the durable acquisition acknowledgement
  boundary.
- Security Review: Confirmed function-only `eagleeye_agent` access, fixed function search paths,
  tenant/profile isolation, bounded payloads, sanitized errors, and direct-table denial.
- Performance Review: Confirmed bounded 1,000-row claims, configurable concurrency, indexed
  ingestion discovery, `SKIP LOCKED`, cycle/property heartbeats, and set-based final ranking.
- Review Result: No significant issues remain. Epic 14 is production-ready and ready to merge.

### 2026-07-25 - Tasks 191-192 - Human-Assisted Release Preparation (Blocked)

- Description: Reviewed both remaining release tasks, executed every available local/Docker gate,
  repaired release-image and web-header defects, and created exact staging, production, rollback,
  approval, and evidence runbooks. Neither task was marked complete.
- Files Changed: API/web/worker/search-worker/migration Dockerfiles; CI workflow; cloud deployment
  contract; release runbooks; project status, changelog, and technical-debt controls.
- Tests Added: API runtime dependency-closure CI probe and contract assertions for workspace-local
  dependencies, runtime package hardening, npm removal, and web security-header coverage.
- Tests Passed: Clean install; 505 standard tests; 306 live integration tests; formatting, lint,
  type checking, builds, npm audit, Compose/service health, 58-migration apply/rollback/reapply,
  migration-image run, logical backup/isolated restore, Terraform validation, Actionlint,
  Prometheus validation, five ARM64 builds, hardened API/web smoke, 9-check k6 smoke, five zero
  high/critical image scans, and ZAP passive baseline with zero failures.
- Outstanding Results: Trivy IaC failed with one critical and five high findings. AWS staging,
  cross-region restore, independent penetration test, sustained load, UAT, approvals, production
  launch, and post-launch evidence were not executed.
- Design Decisions: Local evidence never substitutes for protected exact-SHA staging evidence.
  Security findings require remediation or a signed, expiring exception. Production remains an
  attended human decision, and routine rollback does not reverse migrations or overwrite a live
  database.
