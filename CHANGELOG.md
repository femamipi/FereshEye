# Changelog

All notable project changes will be documented in this file.

The format is based on Keep a Changelog, and this project will use semantic versioning once releases begin.

## [Unreleased]

### Added

- Added release-readiness, staging validation, production launch, rollback, and immutable evidence
  runbooks with objective gates, exact operator commands, external prerequisites, and explicit
  human approval points while keeping Tasks 191 and 192 blocked.
- Expanded CI to build all five production images, verify non-root runtime users, and test API
  runtime dependency closure from the final image.
- Added protected AWS Terraform bootstrap with versioned remote state, locking, immutable ECR
  repositories, GitHub OIDC, and a scoped deployment role.
- Added multi-AZ VPC/Fargate production infrastructure with private RDS PostgreSQL, Redis,
  RabbitMQ, IAM-signed OpenSearch, CloudFront/S3, DNS/TLS, regional/global WAF, autoscaling,
  paging alarms, and cross-region locked backups.
- Added non-root ARM64 API, migration, and web images plus an approval-gated two-pass deployment
  workflow that requires exact-commit CI, digest pinning, migrations before activation, ECR scan
  clearance, service stability, and endpoint smoke tests.
- Added immutable activated-deployment evidence and a protected exact-SHA staging workflow with a
  read-only AWS posture role, authenticated k6 99.9% availability/one-second p95 gates,
  digest-pinned passive ZAP scanning, and 90-day evidence retention.

### Fixed

- Added the missing resource-scoped SNS and AWS Backup deployment permissions, including the
  required Backup storage supporting action, without granting administrator access.
- Added idempotent runtime PostgreSQL principal provisioning and credential verification between
  migrations and ECS service activation. Deployment now fails before service apply when API,
  worker, or search role attributes, memberships, ownership, or credentials are unsafe.
- Fixed the API production image omitting workspace-local OpenTelemetry dependencies.
- Fixed Nginx cache-header locations suppressing CSP, referrer, content-type, and permissions
  security headers on web and asset responses.
- Upgraded fixable Alpine runtime packages and removed npm/npx from Node runtime images, reducing
  the local high/critical Trivy image finding count to zero across all five release images.

- Added fail-closed production TLS, CORS, diagnostics, trace-export, and placeholder-secret
  validation plus a bounded API abuse limiter with quota/retry headers.
- Added non-root read-only worker runtime controls, least-privilege CI permissions, CycloneDX SBOM
  generation, and runtime-user/dependency-scope verification.
- Added security reporting, threat modeling, lawful data governance, privacy/legal-hold guidance,
  and a complete security incident-response procedure.

- Added separate API/worker liveness and readiness endpoints, bounded Prometheus RED metrics,
  protected production diagnostics, and trace/span correlation in structured API logs.
- Added pinned Prometheus/Grafana Compose services, SLO and backup alerts, and a provisioned
  operational dashboard.
- Added restrictive checksum-verified PostgreSQL logical backups, guarded empty-target restores,
  executable PostGIS/migration/schema recovery checks, and RPO/RTO/disaster-recovery runbooks.

- Added tenant acquisition summary reporting with pipeline, attention, conversion, win-rate,
  exposure, and acquired-value metrics.
- Added authenticated, audited, formula-safe opportunity and deal CSV exports with explicit safe
  projections, UUID keyset cursors, and 1,000-row page limits.
- Added the investor reporting workspace with compact operational metrics, pipeline visualization,
  export filters, permission-aware actions, responsive states, and accessible progress semantics.
- Added migration `0058` export-cursor indexes plus report service, route, restricted-role live,
  web, migration, and CSV security tests.

- Added Epic 16 authenticated investor workspace with acquisition metrics, bounded property
  discovery, list/map/split views, property intelligence details, alert subscriptions, lead
  triage, deal pipeline, workflow tasks, and human investment reviews.
- Added browser OIDC authorization-code + PKCE session handling, typed API errors, responsive and
  accessible operational states, permission-aware navigation/actions, and lazy MapLibre loading.
- Added 15 frontend tests and CI opt-in coverage that prevents autonomous agent and workflow API
  live suites from silently skipping.

- Added Epic 15 tenant alert and acquisition workflow capability with exact ranked-score
  materialization, per-user subscriptions, durable external-delivery work, lead triage, deal
  conversion, controlled deal stages, workflow tasks, and human investment review.
- Added migration `0057` with forced tenant RLS, optimistic versions, cross-tenant reference
  validation, append-only workflow events, idempotent cycle-scoped materialization, and
  least-privilege agent/runtime grants.
- Added authenticated and audited `/v1` workflow APIs, shared response contracts, unit/contract
  coverage, and restricted-role PostGIS integration tests.

- Added Epic 14 autonomous acquisition coordination with ingestion-scoped property discovery,
  tenant/profile work partitioning, nine ordered intelligence stages, durable cycle/work/stage
  state, opportunity ranking, and an idempotent alert outbox.
- Added migration `0056` with bounded `SKIP LOCKED` claims, database-clock leases, generation
  fencing, heartbeats, retry budgets, immutable stage hashes, and function-only agent access.
- Integrated acquisition, normalization, GIS, and autonomous intelligence into one durable worker
  delivery boundary with production container and environment configuration.

- Added Epic 13 professional investment intelligence with a governed 145-factor catalog,
  direction-aware normalization, flip/rental weighting, conservative missing-data handling,
  freshness confidence, critical-risk caps, and reconstructable factor explanations.
- Added deterministic risk, competition, and monthly market-trend predictions plus migration
  `0055` for immutable profile versions and atomic tenant-isolated score evidence.

- Added Epic 12 computer-vision renovation analysis with verified bounded image inputs, strict
  versioned findings for all required repair categories, multi-view scope deduplication, regional
  repair ranges, confidence, risk escalation, and unseen-scope reserves.
- Added migration `0054` with effective-dated Louisiana/California cost catalogs, immutable
  image/model/finding/estimate lineage, tenant-isolated human review, and separate vision worker,
  operator, and reviewer capabilities.

- Added Epic 11 valuation and investment engines with deterministic comparable adjustment,
  comparable-based ARV and rent estimates, flip and rental returns, target-profit/target-ROI offer
  ceilings, confidence scoring, and downside/base/upside sensitivity cases.
- Added migration `0053` with bounded PostGIS sale/rental candidate retrieval, atomic idempotent
  estimate and comp-evidence persistence, a least-privilege valuation capability, and forced-RLS
  tenant investment recommendations.

- Added Epic 10 ML platform foundation with migration `0052`, versioned feature manifests,
  canonical feature hashing, immutable snapshots, training runs, model evaluations, active
  deployments, prediction requests, tenant feedback, and monitoring metrics.
- Added a safe JSON-only linear/logistic runtime with bounded artifact reads, SHA-256 integrity
  verification, calibrated confidence, 95% residual intervals, missing-feature evidence, and
  bounded contribution explanations.
- Added separate ML operator, requester, and inference capabilities plus idempotent,
  retry-bounded, lease/generation-fenced prediction persistence and restricted-role live tests.
- Added Epic 9 search and caching with migrations `0050`-`0051`, a coalescing property projection
  outbox, strict versioned OpenSearch mapping, external-generation bulk writes and tombstones,
  signed query-bound cursors, and bounded reindexing.
- Added authenticated property discovery and geotile cluster APIs with tenant-scoped,
  epoch-versioned Redis caching and fail-open cache behavior.
- Added a dedicated least-privilege search worker, ARM64-compatible container packaging, Compose
  runtime profile, CI services, health checks, live PostGIS/OpenSearch/Redis tests, and operations
  documentation.
- Added Epic 8 GIS and spatial enrichment with WGS84 coordinate provenance, deterministic
  neighborhood and school assignment, crime statistics, flood/hazard/environmental risk, and
  migrations `0042` through `0048`.
- Added a bounded lease-aware GIS runner after normalization, with durable orchestration retry,
  reclaimable failed/expired runs, idempotent replay, counters, worker configuration, and ARM64
  container packaging.
- Added authenticated and audited property spatial-context and point-only GeoJSON viewport APIs
  with keyset pagination, source-entitlement filtering, and read-only runtime grants.
- Added GIS contracts, database migration contracts, repository/runner tests, restricted-role live
  PostGIS coverage, authenticated live API coverage, and spatial operations documentation.
- Added migration `0049_epic8_review_hardening` with GIS contributor lineage, forced source RLS,
  reference-layer invalidation fan-out, lease generations and fenced stage functions,
  deterministic school replay, and an active-map cursor index.
- Added migration `0041_normalization_integrity_and_batching` with raw/profile lineage validation,
  concurrent property-identity locking, latest-observation canonical updates, owner and physical
  history, profile-shape constraints, and bounded batch functions.
- Added live concurrency, owner/physical transition, forged-lineage, profile-failure, heartbeat,
  constant-query-count, and acquisition-to-normalization boundary coverage.
- Added Epic 7 normalization with strict source contracts, versioned field mappings,
  Louisiana/California address normalization, county-scoped APNs, owner classification, and
  normalized physical attributes.
- Added deterministic county/APN and normalized-address matching plus bounded weighted entity
  resolution with configurable auto-match and human-review thresholds.
- Added migrations `0035` through `0040` for normalization leases/profiles, canonical property and
  owner source links, field-level lineage, human-review records, bounded worker functions, and an
  index-backed raw-record keyset paging path.
- Added an idempotent normalization stage to the acquisition worker and Docker image, with
  per-record quarantine, infrastructure retry propagation, safe counters, and database-clock
  leases.
- Added normalization unit, repository, contract, restricted-role PostGIS, clean-migration, and
  production worker image smoke coverage.

### Fixed

- Prevented initial cloud releases from running migrations before endpoint-dependent secrets can
  be populated by separating infrastructure initialization from service activation.
- Prevented nested Terraform provider caches from inflating Docker contexts by roughly 1.3 GB,
  corrected CloudFront-compatible web encryption, narrowed deploy IAM actions, and separated
  search-capable task credentials from restricted worker/migration credentials.
- Prevented staging validation from trusting mutable endpoint variables or deployment credentials;
  endpoints now come from matching deployment evidence and AWS checks assume a staging-only
  read role.
- Disabled Buildx provenance indexes for release images so ECR scan gates evaluate the tagged
  ARM64 image manifest reliably.
- Added ECS task-definition readiness checks for acquisition and search workers and bounded all
  desired replica inputs to their configured autoscaling ranges.

- Scoped worker production dependency installation to each service workspace, removing unrelated
  frontend packages including MapLibre from both runtime images.
- Hardened metric authentication with constant-time comparison and made operational probes
  explicitly non-cacheable.
- Verified Epic 19 with 495 standard tests, both hardened image builds, SBOM generation, all
  production builds/static gates, and zero offline dependency vulnerabilities.

- Repaired replication-disabled agent/workflow live-test cleanup that left orphaned histories,
  subscriptions, audits, normalization profiles, and score-profile versions. A backup taken after
  both corrected live tests now restores with every foreign key valid.
- Replaced unbounded metrics latency samples with fixed histogram counters, made missing backup
  telemetry alert, and prevented restore tooling from cleaning populated databases.
- Verified Epic 18 with 491 standard tests, focused live PostGIS tests, an isolated restore drill,
  healthy monitoring containers, all production builds, and zero offline dependency
  vulnerabilities.

- Verified Epic 17 with 485 standard tests, the modified restricted-role live reporting workflow,
  migration rollback/reapply, all production builds, and zero offline dependency vulnerabilities.

- Exposed database-approved terminal deal and task transitions, made decided reviews read-only,
  preserved alert subscription policy during toggles, isolated frontend tests, and hid mutation
  controls from read-only actors.
- Verified Epic 16 with 475 standard tests, 293 Docker-backed tests, all production builds,
  Compose validation, four healthy dependencies, and zero offline dependency vulnerabilities.

- Bound alert evidence to the immutable score selected by the rank stage, fenced deal transitions
  behind the database state machine, and made live-test trigger-mode cleanup exception-safe.
- Verified Epic 15 with 461 standard tests, 291 Docker-backed tests, migration rollback/reapply,
  all production builds, the production worker image, Compose validation, and zero vulnerabilities
  in the offline cache.

- Fenced intelligence-stage resolution by the exact property-work lease generation so a stale
  process cannot read or record evidence after a replacement claim.
- Verified Epic 14 with 451 standard tests, 287 Docker-backed tests, migration rollback/reapply,
  all production builds, Compose validation, and zero vulnerabilities in the offline cache.

- Prevented irregular or future market evidence from distorting annualized trends and made
  idempotent score replays reject changed competition or trend payloads.
- Enforced immutable score-profile definitions while retaining controlled activation/retirement.

- Preserved legacy open-ended vision finding types while adding the controlled renovation
  taxonomy, fixed image-deletion evidence joins, global idempotency, output collision detection,
  MIME spoofing, and reproducible historical catalog selection.
- Verified Epic 12 with 428 standard tests, 281 Docker-backed tests, migration rollback/reapply,
  all production builds, Compose validation, and zero vulnerabilities in the offline cache.

- Prevented future-dated evidence, excessive rental adjustments, mismatched comp source/property
  lineage, cross-property recommendation evidence, and numeric-precision false collisions on
  idempotent estimate retries.
- Verified Epic 11 with 417 standard tests, 277 Docker-backed tests, migration rollback/reapply,
  all production builds, Compose validation, healthy infrastructure, and zero vulnerabilities in
  the offline advisory cache.

- Required passed immutable evaluation evidence before production model deployment and added
  database-side feature-manifest structure validation.
- Rejected idempotency-key reuse with different prediction inputs, null prediction outputs, and
  mismatched model/registry metadata.
- Isolated malformed feature evidence to its own claimed prediction request so one invalid row
  cannot poison a batch or remain indefinitely leased.
- Verified Epic 10 with 401 project-wide standard tests, 273 Docker-backed live tests, all
  static/build gates, migration rollback/reapply, and zero dependency vulnerabilities.
- Fixed physical property deletes not producing search tombstones and tenant-specific scores or
  risks incorrectly invalidating the global search projection.
- Fixed signed cursors being reusable with changed queries, stale projection completions failing
  to invalidate caches, malformed bulk responses risking incorrect acknowledgement, and raw
  OpenSearch transport failures surfacing as internal errors.
- Decoupled core API startup from optional Redis/OpenSearch availability, removed cursor secrets
  from the indexer, restricted full reindexing to a bounded operator capability, and strengthened
  live trigger-isolation coverage.
- Verified Epic 9 with 391 standard tests, 269 Docker-backed live tests, all static/build gates,
  Compose validation, a healthy restricted-role ARM64 search-worker image, and zero dependency
  vulnerabilities.
- Fixed zero-incident properties receiving a crime index of one from the synthetic `LEFT JOIN`
  row, and refreshed every affected county percentile when its cohort changes.
- Fixed licensed crime aggregates, school-zone assignments, and other source-linked GIS rows being
  readable without database-enforced contributor entitlements.
- Fixed neighborhood, school, crime, flood, hazard, and environmental source updates failing to
  enqueue existing properties for recomputation.
- Fixed expired workers being able to continue unfenced spatial writes after lease takeover.
- Fixed nearest-school assignment using wall-clock time instead of the run's explicit as-of date.
- Reduced map requests to a maximum one-degree span and area, added an active-map cursor index, and
  replaced untyped spatial response records with explicit shared contracts.
- Fixed observation callbacks being able to turn successful durable processing into a retry.
- Added live regressions for zero crime, full-cohort percentile refresh, licensed-source RLS,
  dated school replay, reference invalidation, and stale-generation takeover.
- Fixed invalid newest coordinate evidence masking an older valid source coordinate by validating
  candidates before recency ranking.
- Fixed broad crime-percentile cohort joins by persisting and indexing county IDs on property crime
  statistics and restricting ranking to requested counties.
- Fixed same-snapshot school delete/insert conflicts by reconciling assignments in separate
  statements.
- Verified the corrected Epic 8 review baseline with 352 standard tests and 260 Docker-backed live
  tests across the database, acquisition, normalization, orchestration, GIS, and API workspaces;
  migration rollback/reapply, all builds, Compose validation, healthy infrastructure, the ARM64
  worker image, and the offline dependency audit also passed.
- Fixed concurrent `new` decisions creating duplicate canonical properties by serializing county/APN
  and county/address identity creation inside the persistence transaction.
- Fixed owner source keys being tied to property record keys, owner changes being ignored, and
  matched observations failing to update canonical address or physical attributes.
- Fixed security-definer persistence trusting caller-supplied source, job, hash, profile,
  observation-time, and candidate jurisdiction values.
- Fixed missing or malformed profiles being treated as non-retryable record errors.
- Fixed lease renewal occurring only after an entire sequential page and record-at-a-time candidate,
  persistence, and failure database calls.
- Verified the corrected Epic 7 baseline with 308 standard tests, 217 Docker-backed live tests,
  clean application of 41 migrations and 4 seed sets, all builds, Compose validation, and zero
  high-severity dependency vulnerabilities.
- Added Epic 6 orchestration with versioned identifier-only queue messages, RabbitMQ durable
  exchange/quorum queues, publisher confirms, manual acknowledgement, and graceful delivery drain.
- Added migrations `0030` through `0033` for acquisition schedules, durable jobs/attempts,
  transactional outbox events, exact ingestion-attempt linkage, recovery indexes, and attributed
  dead-letter replay.
- Added migration `0034_epic6_orchestration_review_hardening` for bounded dispatch recovery,
  dispatch visibility timestamps, protected replay audit retention, a separate orchestration
  operator role, trusted replay attribution, and least-privilege outbox retention.
- Added approved-source scheduling with half-open overlap windows and provider-specific ArcGIS,
  Socrata, and licensed-feed incremental filters.
- Added bounded retry classification/backoff, lease heartbeats, orphan-ingestion recovery, missing
  broker-delivery reconciliation, and controlled replay with a 20-attempt lifetime cap.
- Added `apps/worker` with structured logs, health endpoints, restricted secret-reference
  resolution, scheduler/relay/recovery loops, replay command, and fail-closed runtime configuration.
- Added a pruned ARM64 worker image, Compose runtime profile, RabbitMQ-backed CI integration, and
  worker operations/scaling documentation.
- Added the Epic 5 acquisition package with typed source records, provenance, deterministic content
  hashing, approved-source validation, bounded run contracts, and safe metrics.
- Added ArcGIS Feature Service, Socrata, and secret-manager-backed licensed JSON connectors.
- Added HTTPS-only, exact-origin, redirect-denying, response-bounded source transport with
  per-source rate limiting and retryability classification.
- Added migration `0027_acquisition_pipeline_control_plane` with approved-source configuration,
  optimistic checkpoints, cross-partition deduplication, immutable raw-record enforcement,
  ingestion job constraints, indexes, and the least-privilege `eagleeye_ingestion` role.
- Added atomic raw-record persistence that claims deduplication keys, inserts new evidence, records
  duplicate observations, and advances checkpoints in one transaction.
- Added acquisition unit, contract, security, repository, connector, and restricted-role live
  integration coverage.
- Added migrations `0028` and `0029` for complete raw provenance, duplicate counters, recursive
  secret controls, selective evidence immutability, column-level grants, and a least-privilege
  distributed provider-rate reservation function.
- Added set-based page persistence and real PostGIS concurrency coverage.
- Added the complete Epic 4 `/v1` Core Backend API for properties, history, owners, listings, distress, legal records, media/document metadata, valuations, underwriting, risk, and scores.
- Added shared Zod request contracts and typed API response resources for all Epic 4 surfaces.
- Added tenant transaction handling that commits successful domain mutations and audit records atomically.
- Added migrations `0022` through `0024` for property archival, tenant-owned media/risk RLS, runtime grants, global-score write protection, and property jurisdiction integrity.
- Added migrations `0025` and `0026` for source entitlements, canonical-property stewardship,
  spatial and parcel integrity, active/global snapshot isolation, least-privilege runtime
  projections, owner/risk indexes, and the property-history auction timestamp grant.
- Added cursor pagination to owner portfolios and generated-resource IDs to successful mutation
  audit records.
- Added authenticated HTTP integration tests and Docker-backed Core API/PostGIS workflows under a restricted `NOBYPASSRLS` login.
- Added OIDC JWT authentication with issuer, audience, signature, algorithm, claim, and JWKS validation.
- Added server-side OIDC identity mapping and tenant resolution through restricted database functions.
- Added a closed RBAC permission catalog, deny-by-default authorization middleware, and cross-role integration coverage.
- Added tenant-scoped service accounts with 256-bit opaque credentials, one-way hash storage, expiration, and revocation.
- Added fail-closed authenticated action auditing for user and service actors.
- Added `/auth/me`, unified principal resolution, runtime database adapters, and Docker-backed end-to-end authentication tests.
- Added migrations `0017` through `0020` for identity, user authorization, service accounts, and authentication security hardening.
- Added `packages/db` workspace for PostgreSQL/PostGIS migrations, seed fixtures, and database tests.
- Added ordered SQL migrations for reference data, tenants/users/roles, properties, parcels, owners, MLS/listing history, auctions, taxes, foreclosure, legal distress, GIS context, valuations, comparable sales, underwriting, renovation, insurance, ML predictions, property scores, risk assessments, media, workflow, audit logs, and data access logs.
- Added migration framework with checksums, advisory locks, transactions, rollback support, and CLI commands.
- Added production-oriented indexes, default raw-record partition, and `current_property_snapshot` materialized view.
- Added deterministic database seed fixtures and checksum-tracked seed runner.
- Added database schema, seed, migration, partition, and optional live PostGIS integration tests.
- Created npm workspaces monorepo with `apps/api`, `apps/web`, and `packages/shared`.
- Added local Docker Compose infrastructure for Postgres/PostGIS, Redis, OpenSearch, and RabbitMQ.
- Added Express API foundation with `/health`, structured JSON logging, request IDs, Helmet, CORS configuration, OpenTelemetry baseline, and standardized API errors.
- Added Vite React frontend shell.
- Added shared API contracts for health and error responses.
- Added GitHub Actions CI workflow.
- Added `.nvmrc`, `.env.example`, Prettier, ESLint, TypeScript configs, and reproducible `package-lock.json`.
- Added `npm run verify` for full local and CI verification.
- Initialized and maintained project control documents.

### Security and Operations

- Restricted normalization workers to role-checked, fixed-search-path functions for raw reads,
  candidate projection, canonical persistence, and safe failure marking; direct raw-payload reads
  and canonical/review reads or property writes remain denied.
- Made active normalization lease conflicts and database failures retryable through the durable
  orchestration policy while retaining sanitized record-level quarantine.
- Added startup verification for the restricted `eagleeye_ingestion` worker login and expanded
  protected-table ownership checks to the orchestration control plane.
- Required PostgreSQL TLS and AMQPS for production worker configuration; source credentials resolve
  only from allowlisted deployment-secret environment references.
- Persisted only allowlisted failure metadata and kept provider payloads, URLs, messages, and
  credentials out of queue envelopes and orchestration errors.
- Added explicit safe database projections that exclude raw payloads, private MLS remarks, extracted document text, and unnecessary legal-party data.
- Added active, time-bounded tenant entitlements for licensed listing, distress, legal, image, and
  document source records.
- Added forced property RLS so canonical records remain globally readable while writes are limited
  to the tenant steward.
- Added `private, no-store` and `Pragma: no-cache` to every `/v1` response.
- Made global media, risk assessments, and property scores read-only while tenant-owned records remain mutable through command-specific RLS.
- Added live cross-tenant invisibility, global-score immutability, append-only audit, and jurisdiction-integrity tests.
- Added fail-closed runtime database-role validation before the API opens its listener.
- Added migration `0021_audit_outcomes_actor_integrity` with explicit audit outcomes, migration preflight checks, and composite actor/tenant foreign keys.
- Added non-cacheable protected responses, bounded request-ID validation, and explicit trusted-proxy hop configuration.
- Expanded live authentication tests to use a real restricted PostgreSQL login and cover unsafe roles, expiry, suspension, revocation, and cross-tenant audit rejection.
- Added the Epic 2 operational hardening migration: initialized and tracked property-snapshot refreshes, managed monthly raw-record partitions, database-enforced tenant RLS, append-only audit/data-access records, and sensitive-data retention policies.
- Added snapshot-refresh and partition-maintenance database commands, including failure recording for refresh operations.
- Made disposable live PostGIS integration tests a required GitHub Actions check.
- Added hardening unit, schema-contract, CI-contract, and live PostGIS integration coverage.
- Added a restricted `eagleeye_runtime` database role so application access cannot bypass tenant RLS.
- Removed the superseded identity-only resolver, tightened audit RLS to tenant-only runtime access, and added database actor-consistency constraints.
- Added bounded authentication database pools, statement timeouts, credential/log redaction, and fail-closed audit behavior.

### Changed

- Root live verification now includes the normalization/PostGIS suite between acquisition and
  orchestration.
- RabbitMQ dependency loss now marks the worker unready and exits nonzero so the container
  supervisor can restart it; confirms are timeout-bounded and mandatory returns are treated as
  publish failures.
- Scheduler, lease, recovery, and retention decisions now use PostgreSQL time, while scheduling
  and expired-job recovery execute as set-based transitions.
- Outbox relays now publish with configurable bounded concurrency, and published events can be
  purged through a retention function without granting broad table mutation.
- Dead-letter replay now requires a dedicated operator database connection and records the
  authenticated PostgreSQL session identity instead of accepting caller-supplied attribution.
- Root live verification now includes orchestration/PostGIS and RabbitMQ suites.
- Bounded acquisition runs with a continuation cursor now finish partial and retry from the
  committed checkpoint instead of advancing the polling watermark.
- Expanded root README and database package documentation with migration, seed, and opt-in live integration test commands.
- Restricted CORS to configured origins instead of allowing all origins.
- Gated OpenTelemetry startup behind `OTEL_ENABLED`.
- Updated OpenTelemetry, Vite, and Vitest dependency chains to clear high-severity security audit findings.
- Replaced broad OpenTelemetry auto-instrumentation with explicit HTTP and Express instrumentation.
- Migrated the lint stack to ESLint 10 flat configuration and updated dependencies to eliminate published audit findings.

### Fixed

- Fixed unexpected persistence failures being consumed as malformed-record outcomes.
- Fixed normalization keyset paging lacking a matching ingestion-job index at raw-data scale.
- Fixed ingestion workers retaining unnecessary direct reads of canonical links and pending review
  evidence.
- Fixed the Epic 7 Mermaid architecture diagram using escaped quotes that prevented rendering.
- Fixed publisher confirms incorrectly treating unroutable mandatory messages as delivered.
- Fixed RabbitMQ connection/channel loss leaving workers healthy and running without a queue.
- Fixed undispatched-job recovery creating a new outbox delivery every recovery cycle without a
  terminal budget.
- Fixed scheduler and lease decisions depending on potentially skewed application clocks.
- Fixed dead-letter replay trusting an arbitrary CLI actor and being available to ingestion
  workers.
- Fixed acquisition role validation overlooking inherited protected-table ownership and elevated
  role-creation privileges.
- Fixed scheduler and recovery database work growing linearly in round trips with batch size.
- Fixed AMQP message timestamps being emitted in milliseconds instead of protocol seconds.
- Fixed queued jobs becoming stranded when a broker delivery exhausted its delivery policy by
  reconciling database work that has no pending or publishing outbox event.
- Fixed expired leases being recorded as intrinsically non-retryable when their retry budget was
  already exhausted.
- Fixed outbox publish failures being indistinguishable from successful cycle counts.
- Fixed request timeouts expiring while requests waited for valid provider-rate admission.
- Fixed rate limits being scoped to one connector instance instead of all workers for a source.
- Fixed cancellation during a database rate-slot reservation waiting through the reserved delay.
- Fixed raw records discarding observation timestamps, connector metadata, and collection-time
  license terms.
- Fixed page persistence issuing multiple database round trips per record.
- Fixed raw-evidence immutability preventing processing status and error metadata transitions.
- Fixed metrics callbacks changing or masking committed acquisition outcomes.
- Fixed query-string credentials, nested configuration secrets, and licensed cursor values leaking
  into persisted source URLs.
- Fixed duplicate-only partial runs being classified as failures and duplicate observations being
  counted as canonical updates.
- Fixed object-valued provider keys collapsing to `"[object Object]"` and locale-dependent hash
  ordering.
- Fixed ingestion workers having broad update access to deduplication identity and checkpoint keys.
- Fixed failed acquisition-page counters so fetched records are reported as read and failed while
  the uncommitted checkpoint remains unchanged.
- Fixed ArcGIS relative URL resolution by requiring layer base URLs to end with `/`.
- Fixed the HTTP rate-limiter sleep helper retaining abort listeners after successful delays.
- Fixed property geometry/geography remaining stale after coordinate patches.
- Fixed archived properties and tenant-specific score/risk rows appearing in the global current
  property snapshot.
- Fixed cross-tenant updates and archival of API-created canonical properties.
- Fixed licensed-source records being visible without a tenant entitlement.
- Fixed broad runtime reads of sensitive owner, MLS, legal, and document columns.
- Fixed unbounded owner portfolio reads and missing current-owner/risk-factor lookup indexes.
- Fixed PostgreSQL integrity errors being returned as `500` instead of safe `400`/`409` responses.
- Fixed half-populated or out-of-range coordinates and parcel/county mismatches reaching storage.
- Fixed successful create audit records lacking the generated domain resource ID.
- Fixed the restricted property-history projection lacking access to `auction_events.created_at`.
- Fixed property state, county, and state-code values being independently valid but mutually inconsistent.
- Fixed the runtime role being able to mutate globally shared property scores.
- Fixed request-schema typing for Zod defaults and transforms.
- Fixed live Core API cleanup attempting to delete append-only audit records.
- Fixed native Node.js ESM startup for the API server and database migration CLI by using the CommonJS-compatible `pg` default export.
- Fixed fail-open acceptance of superuser, RLS-bypass, table-owner, or incorrectly provisioned API database logins.
- Fixed operation audit records lacking attempted/succeeded/failed semantics.
- Fixed audit foreign keys allowing an actor from another tenant.
- Fixed authenticated identity responses being eligible for local cache storage.
- Fixed unbounded, unsafe incoming request identifiers and implicit proxy trust.
- Removed unused OIDC claims from request security context and centralized principal context construction.
- Fixed missing CI skeleton identified in Epic 1 review.
- Fixed workspace shared package resolution by building `@eagleeye/shared` before dependent workspace checks.
- Fixed TypeScript build configs to avoid emitting test files into package `dist` outputs.
- Fixed API lint/type issues in request ID handling.
- Fixed frontend smoke test matcher dependency issue.
- Fixed expected 401/404 responses being logged as server errors.
- Fixed JWKS/provider availability errors being misreported as invalid credentials.
- Fixed live authentication test fixture collisions and append-only audit request ID reuse.

### Verification

- The independently reviewed Epic 6 gate passed 266 standard tests and 175 Docker-backed live
  tests on 2026-07-24. A clean database applied all 34 migrations, the final pruned ARM64 worker
  image became healthy, an intentional RabbitMQ outage made it unhealthy and exit with code 1, and
  the high-severity dependency audit found zero vulnerabilities.
- The corrected Epic 5 gate passed 208 standard tests and 115 Docker-backed live tests on
  2026-07-24. The live suite passed against the working database and a freshly created database
  after all 29 migrations and 4 seed files were applied.
- The corrected gate also passed formatting, linting, type checking, every workspace build,
  Docker Compose validation, healthy PostGIS/Redis/RabbitMQ/OpenSearch services on Apple Silicon,
  and `npm audit --audit-level=high` with zero vulnerabilities.
- The Epic 5 gate passed 196 standard tests and 102 Docker-backed live tests on 2026-07-24,
  including 36 acquisition tests against the restricted ingestion role.
- A clean-install rehearsal applied all 27 migrations and 4 seed files to an empty
  PostgreSQL/PostGIS database before passing all 102 live database, acquisition, API, and
  authentication tests.
- Formatting, linting, type checking, all workspace builds, Docker Compose validation, four-service
  Docker health, and `npm audit --audit-level=high` with zero vulnerabilities passed for Epic 5.
- The corrected Epic 4 suite passed 158 standard tests and 63 Docker-backed live tests on
  2026-07-24. The live gate uses real PostgreSQL/PostGIS and a restricted runtime login to verify
  RLS, entitlements, least-privilege grants, spatial constraints, audit IDs, error mapping, indexes,
  cache policy, snapshot isolation, API workflows, and authentication.
- A clean-install rehearsal applied all 26 migrations and 4 seed files to a new disposable
  PostgreSQL/PostGIS database before passing all 63 live tests.
- Epic 4 initially passed 151 standard tests and 58 Docker-backed live tests on 2026-07-24, plus formatting, linting, type checking, production builds, Docker health checks, and dependency auditing.
- Full regression on 2026-07-24 verified real API process startup, the built migration CLI, all four Docker services, and the complete standard and live test suites under Node.js 24.
- The final Epic 3 correction gate passed on 2026-07-24: 108 standard tests and 47 Docker-backed live tests, plus formatting, linting, type checking, production builds, and a zero-high-severity dependency audit.
- The serial Docker-backed database and API live integration suite passed locally on 2026-07-24, including real PostGIS migrations, restricted runtime-role enforcement, OIDC authentication, service authentication and revocation, audit outcomes, and cross-tenant actor rejection.
- Docker Compose configuration validation passed on Apple Silicon with Docker Desktop 4.83.0.
- `npm run verify` passed after the Epic 2 hardening corrections on 2026-07-24.

- `npm run verify` passed after Epic 2 database-layer implementation on 2026-07-24.
- Database package tests passed with contract/unit tests and one opt-in live integration test skipped by default unless `RUN_DB_INTEGRATION=1` is set.
- `npm run verify` passed on 2026-07-24.
- `npm audit --audit-level=high` passed with zero vulnerabilities on 2026-07-24.

### Removed

- No removals yet.
