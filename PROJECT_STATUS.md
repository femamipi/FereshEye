# Project Status

## Current Epic

**Epic 20: Cloud Deployment and Production Launch**

Status: Blocked at the external staging and launch gate. Tasks 180-190 are complete and verified.
Task 191 local release validation and human handoff documentation are prepared, but production-like
staging, independent penetration, cross-region recovery, sustained load, UAT, security
dispositions, and approvals have not been executed. Task 192 requires that evidence plus an
attended production launch. The three repository-owned staging blockers identified during
prerequisite review are resolved locally; neither task is complete.

## Completed Tasks

- Task 1: Create monorepo structure
- Task 2: Define environment configuration standard
- Task 3: Add Docker Compose for local infra
- Task 4: Add backend service template
- Task 5: Add frontend app shell
- Task 6: Add shared API/types package
- Task 7: Add CI pipeline skeleton
- Task 8: Add structured logging utility
- Task 9: Add OpenTelemetry tracing baseline
- Task 10: Add error response standard
- Task 11: Enable required PostgreSQL/PostGIS extensions
- Task 12: Add migration framework and CLI
- Task 13: Add reference, source, ingestion, and raw record schema
- Task 14: Add tenant, user, role, and user-role schema
- Task 15: Add parcel, property, address, and property lifecycle schema
- Task 16: Add owner, owner address, and ownership history schema
- Task 17: Add MLS, listing, sale, and rental history schema
- Task 18: Add auction, tax, and foreclosure schema
- Task 19: Add probate, bankruptcy, code violation, legal event, and vacancy schema
- Task 20: Add GIS context schema for neighborhoods, schools, crime, flood, hazards, and environmental risks
- Task 21: Add valuation, comparable sales, underwriting, renovation, permit, insurance, and rental estimate schema
- Task 22: Add ML model, prediction, scoring, and risk assessment schema
- Task 23: Add image, document, workflow, deal, and vision metadata schema
- Task 24: Add audit and data access logging schema
- Task 25: Add production indexes, partition defaults, and current property snapshot materialized view
- Task 26: Add deterministic database seed fixtures and seed runner
- Task 27: Add database integration and contract tests
- Task 28: Implement OIDC authentication provider integration
- Task 29: Implement tenant resolution middleware
- Task 30: Implement RBAC permission checks
- Task 31: Implement service account authentication
- Task 32: Implement audit logging middleware
- Task 33: Add authentication integration tests and role matrix
- Task 34: Build Property Service CRUD
- Task 35: Build Property History API
- Task 36: Build Owner Service
- Task 37: Build Listing Service
- Task 38: Build Tax/Distress Service
- Task 39: Build Legal Event Service
- Task 40: Build Document/Image metadata API
- Task 41: Build Valuation API shell
- Task 42: Build Underwriting API shell
- Task 43: Build Risk API shell
- Task 44: Build Score API shell
- Task 45: Add service-level integration tests
- Task 46: Define acquisition contracts, provenance, and deterministic record hashing
- Task 47: Add approved-source configuration, checkpoints, deduplication, and ingestion role
- Task 48: Add secure bounded HTTP transport and per-source rate limiting
- Task 49: Add ArcGIS Feature Service connector
- Task 50: Add Socrata connector
- Task 51: Add licensed JSON connector with secret-manager credential resolution
- Task 52: Add PostgreSQL acquisition job and checkpoint repository
- Task 53: Add atomic immutable raw persistence and cross-run deduplication
- Task 54: Add bounded acquisition runner, outcomes, counters, and metrics
- Task 55: Add connector registry, database-role guard, live tests, documentation, and CI wiring
- Task 56: Define orchestration envelopes, topology, and retry contracts
- Task 57: Implement durable RabbitMQ transport
- Task 58: Add orchestration database schema and repository
- Task 59: Implement idempotent acquisition worker and attempt linkage
- Task 60: Implement schedules and incremental polling windows
- Task 61: Implement retry classification, backoff, and outbox relay
- Task 62: Implement dead-letter handling and controlled replay
- Task 63: Implement leases, recovery, and graceful shutdown
- Task 64: Assemble worker runtime, deployment configuration, CI, and documentation
- Task 65: Define normalization contracts and profiles
- Task 66: Implement address normalization
- Task 67: Implement parcel normalization
- Task 68: Implement owner normalization
- Task 69: Implement versioned source mapping
- Task 70: Implement deterministic property matching
- Task 71: Implement probabilistic entity resolution
- Task 72: Persist canonical links, provenance, and human-review cases
- Task 73: Integrate normalization into the acquisition worker
- Task 74: Harden, document, and verify normalization at production scale
- Task 75: Define GIS contracts, coordinate policy, and spatial bounds
- Task 76: Add spatial persistence, run control, leases, and restricted repository
- Task 77: Implement coordinate enrichment and immutable coordinate history
- Task 78: Implement deterministic neighborhood assignment
- Task 79: Implement attendance-zone and nearest-school assignment
- Task 80: Implement crime proximity statistics and county-relative scoring
- Task 81: Implement flood, hazard, and environmental risk enrichment
- Task 82: Add authenticated spatial-context and bounded property-map APIs
- Task 83: Integrate lease-aware GIS enrichment into the durable worker pipeline
- Task 84: Define property search contracts and strict OpenSearch index mapping
- Task 85: Add the durable search projection outbox and restricted database roles
- Task 86: Implement generation-fenced OpenSearch projection and tombstones
- Task 87: Implement tenant-scoped Redis caching and epoch invalidation
- Task 88: Add authenticated bounded property search API
- Task 89: Add authenticated geotile property-cluster API
- Task 90: Add the dedicated search indexer and bounded reindex operation
- Task 91: Harden, test, document, and package search for deployment
- Task 92: Define versioned ML feature and artifact contracts
- Task 93: Add governed feature sets, training runs, and model registry persistence
- Task 94: Add immutable feature snapshots and evaluation-gated deployments
- Task 95: Implement bounded SHA-256-verified safe model loading
- Task 96: Implement idempotent lease-fenced inference and prediction persistence
- Task 97: Add ML confidence, explanations, feedback/monitoring foundations, tests, and operations
  documentation
- Task 98: Define valuation and finance contracts
- Task 99: Implement bounded PostGIS comparable candidate retrieval
- Task 100: Implement comparable adjustment, similarity, and ARV estimation
- Task 101: Implement comparable-based rental estimation
- Task 102: Implement flip investment return modeling
- Task 103: Implement rental investment return modeling
- Task 104: Implement target-constrained offer recommendation, confidence, and sensitivity cases
- Task 105: Add durable valuation evidence, restricted persistence, tests, and documentation
- Task 106: Define versioned vision input, output, finding, and repair-category contracts
- Task 107: Add bounded image integrity, MIME, dimension, and adapter trust controls
- Task 108: Implement model-output validation, view quality, boxes, scope, severity, and confidence
- Task 109: Implement regional effective-dated repair cost catalogs
- Task 110: Implement scope-deduplicated category repair ranges and unseen-scope reserves
- Task 111: Implement aggregate renovation confidence, risk levels, and review escalation
- Task 112: Add immutable image/model/catalog lineage and tenant human-review decisions
- Task 113: Add vision unit/contract/live tests, dataset requirements, and operations documentation
- Task 114: Define professional investment scoring contracts and categories
- Task 115: Add a governed catalog of more than 100 normalized scoring factors
- Task 116: Implement probability, severity, exposure, and confidence risk prediction
- Task 117: Implement competition pressure prediction
- Task 118: Implement leakage-safe monthly market trend prediction
- Task 119: Implement strategy-weighted property investment scoring
- Task 120: Add confidence, freshness, critical-risk caps, and factor explainability
- Task 121: Add immutable score profiles and atomic tenant-isolated persistence
- Task 122: Add scoring unit, contract, live, regression, and operations documentation
- Task 123: Define autonomous acquisition cycle, work, stage, and result contracts
- Task 124: Discover canonical properties affected by each completed ingestion job
- Task 125: Partition property work by tenant and active default score profile
- Task 126: Execute the fixed valuation, renovation, rental, return, competition, trend, risk,
  score, and ranking stage sequence
- Task 127: Persist durable cycle, property-work, and immutable stage-run state
- Task 128: Rank opportunities and create idempotent alert candidates
- Task 129: Add bounded claims, concurrency, database-clock leases, and heartbeats
- Task 130: Integrate the agent with existing schedules, source rate limits, and durable delivery
- Task 131: Add bounded retry, recovery, idempotency collision, and attempt-budget behavior
- Task 132: Add restricted runtime role, worker configuration, and production container wiring
- Task 133: Add unit, contract, restricted-role live, migration, regression, and operations coverage
- Task 134: Materialize autonomous alert candidates into tenant alerts
- Task 135: Add per-user alert subscriptions and durable delivery work
- Task 136: Preserve idempotent alert, lead, profile, and score lineage
- Task 137: Add lead triage, assignment, priority, and dismissal workflows
- Task 138: Add append-only lead event history
- Task 139: Convert qualified leads into active acquisition deals
- Task 140: Add controlled deal-stage transitions and immutable history
- Task 141: Add assignable property/deal workflow tasks
- Task 142: Add tenant-isolated human investment-review decisions
- Task 143: Add authenticated workflow APIs, restricted-role tests, and operations documentation
- Task 144: Add typed investor API client and browser OIDC/PKCE session
- Task 145: Build responsive authenticated application shell and navigation
- Task 146: Build acquisition overview dashboard
- Task 147: Build bounded property discovery filters and result list
- Task 148: Add interactive GIS property map and split view
- Task 149: Add property intelligence detail workflow
- Task 150: Build alert inbox and subscription controls
- Task 151: Build lead triage and conversion workflow
- Task 152: Build controlled deal pipeline
- Task 153: Build workflow task management
- Task 154: Build human investment review workflow
- Task 155: Add responsive, accessible loading, error, empty, and permission states
- Task 156: Add frontend tests, production build, documentation, and CI verification
- Task 157: Define reporting/export contracts and bounded query policy
- Task 158: Build tenant acquisition summary reporting
- Task 159: Build bounded opportunity CSV export
- Task 160: Build bounded deal CSV export
- Task 161: Add authenticated reporting APIs and investor reporting view
- Task 162: Add reporting indexes, tests, documentation, and live verification
- Task 163: Define service objectives and telemetry contracts
- Task 164: Add API and worker liveness, readiness, and bounded metrics
- Task 165: Correlate structured logs with OpenTelemetry traces
- Task 166: Add Prometheus rules and Grafana provisioning
- Task 167: Add checksum-verified PostgreSQL logical backups
- Task 168: Add guarded empty-target restore verification
- Task 169: Define backup retention, RPO, RTO, and disaster-recovery runbooks
- Task 170: Add operational contract, live recovery, and container smoke tests
- Task 171: Repair live-fixture integrity and document observability operations
- Task 172: Enforce fail-closed production transport, origin, and secret configuration
- Task 173: Add bounded per-process API abuse limiting and quota responses
- Task 174: Harden diagnostics, readiness caching, and constant-time metric authentication
- Task 175: Harden worker containers with least privilege and read-only filesystems
- Task 176: Add least-privilege CI, CycloneDX SBOM, and runtime-image checks
- Task 177: Document threat boundaries and lawful data governance
- Task 178: Add security reporting and incident-response procedures
- Task 179: Add production security contracts, reviews, tests, and documentation
- Task 180: Add protected AWS bootstrap and remote Terraform state
- Task 181: Build immutable ARM64 production images
- Task 182: Provision multi-AZ network and private data subnets
- Task 183: Provision managed PostgreSQL, Redis, RabbitMQ, and OpenSearch
- Task 184: Add IAM-authenticated managed OpenSearch access
- Task 185: Define hardened ECS tasks, services, and migration control plane
- Task 186: Add private web origin, CloudFront, DNS, TLS, and WAF
- Task 187: Add service scaling, health gates, and rollback controls
- Task 188: Add cloud alarms and operations paging
- Task 189: Add cross-region locked backup and disaster recovery
- Task 190: Add OIDC release workflow, immutable image gates, and two-phase activation

## Remaining Tasks

- Task 191: Complete production-like staging, load, recovery, penetration, and acceptance evidence
- Task 192: Execute the attended production launch

## Blockers

- No approved AWS account credentials, Terraform backend names, hosted zone, certificates, OIDC
  tenant/client, endpoint-dependent secret values, or monitored operations subscription are
  available in this workspace.
- Required legal, security, data/ML, product, and operations approvals and staging evidence have
  not been supplied.
- The protected staging workflow cannot run without a successful activated staging deployment,
  read-only AWS validation role, expiring validation service credential, and deployed release SHA.
- Production launch and post-deployment smoke/load/recovery validation cannot be simulated or
  truthfully marked complete without those external resources and approvals.
- The local Trivy IaC scan has one critical and five high findings covering runtime egress,
  deployment-role breadth, public ALB intent, and KMS-key policy. Security must require remediation
  or approve documented, time-bounded exceptions before staging entry is approved.
- No repository-owned blocker remains for SNS/Backup deployment permissions or runtime PostgreSQL
  principal ordering. These corrections still require a real bootstrap plan/apply and activated
  staging run before they can be accepted as cloud evidence.

## Decisions Made

- AWS is the production baseline. Terraform provisions two-AZ public/private/data networking,
  Fargate, RDS PostgreSQL 16, ElastiCache Redis, Amazon MQ RabbitMQ, managed OpenSearch,
  CloudFront/S3, Route53, WAF, CloudWatch, and cross-region AWS Backup.
- The first approved deployment is infrastructure-only with services at zero. Operators populate
  endpoint-dependent secrets before a separately approved run that migrates, transactionally
  provisions and authenticates restricted database principals, and only then activates services.
- Bootstrap IAM grants exact SNS topic/subscription and AWS Backup vault/plan/selection actions,
  scopes resources where AWS supports it, and grants only the required unscopable Backup storage
  mount action. Existing `eagleeye-*` `iam:PassRole` and KMS permissions support backup selection
  and encrypted cross-region vaults.
- Images are ARM64, non-root, read-only, digest-pinned, scan-on-push artifacts. The deployment
  fails on high or critical ECR findings and requires successful CI for the exact commit.
- Managed OpenSearch requests use task-role credentials and AWS SigV4. Worker and migration tasks
  use a separate restricted task role without OpenSearch authority.
- API and both worker services run at two replicas minimum, use deployment circuit breakers, and
  scale on service CPU. ECS monitors fail-closed readiness for all three services. Replica loss,
  API health, RDS, Redis, and OpenSearch red status page the operations topic.
- RDS retains 35 days of point-in-time recovery; daily AWS Backup recovery points are copied to a
  locked, customer-key-encrypted vault in a second region.
- The Epic 20 implementation gate passed 500 standard tests, formatting, linting, type checking,
  every workspace build, Compose validation, both Terraform validations, workflow lint, three
  ARM64 image builds and hardened smoke checks, and the dependency audit with zero findings.
- Task 191 now has an exact-SHA protected staging workflow, immutable deployment evidence,
  read-only AWS posture checks, digest-pinned k6/ZAP tools, authenticated 99.9% availability and
  one-second p95 gates, and 90-day evidence retention. Its local k6 smoke passed 9 checks with zero
  failed requests; the posture verifier accepted a compliant fixture and rejected public RDS.
- The post-gate regression passed 505 standard tests, all static/build gates, both Terraform
  modules, all workflow lint, Compose validation, and the dependency audit with zero findings.
- Local Docker Scout scanning was not authorized because it would transmit private image-derived
  metadata externally. The mandatory in-account ECR scan remains a staging and release gate.
- The 2026-07-25 release-readiness pass executed all available local gates. It repaired API
  production dependency closure, Nginx security-header inheritance, and fixable runtime-image
  vulnerabilities. Five ARM64 images then had zero high/critical Trivy vulnerability findings,
  the pinned ZAP baseline had zero failures, and the pinned k6 smoke passed 9 checks.
- Root release controls now define exact staging, migration, recovery, security, penetration,
  load, UAT, production, rollback, approval, and evidence procedures. These documents prepare a
  human-assisted release and do not complete Tasks 191 or 192.
- The staging-blocker correction gate passed 518 standard tests and 320 Docker-backed live tests,
  project-wide lint/type/build checks, both Terraform validations, Actionlint, changed-file
  formatting, offline high-severity audit, static secret-log scans, and the rebuilt non-root
  migration image. No AWS plan/apply or cloud resource operation was executed.

- Production API startup fails closed without database TLS, explicit HTTPS CORS origins, protected
  metrics, TLS OTLP when enabled, and non-placeholder diagnostics/search secrets.
- The API uses a bounded fixed-window per-process limiter for defense in depth. Distributed
  cross-replica quotas remain the managed gateway's responsibility in Epic 20.
- Metrics bearer comparison is constant time, probes are non-cacheable, and health/metrics paths
  remain outside investor API quotas for private monitoring reliability.
- Worker containers run non-root with read-only filesystems, all capabilities dropped,
  `no-new-privileges`, process limits, and ephemeral scratch space.
- Runtime worker dependencies are installed by workspace. Rebuilt images exclude unrelated
  frontend packages and contain neither MapLibre nor its parser dependency.
- CI has read-only repository permissions, generates a CycloneDX SBOM, verifies non-root images,
  and retains the existing complete test/build/audit gates.
- The Epic 19 gate passed 495 standard tests, all lint/type/build gates, Compose validation,
  SBOM generation, both hardened image builds and dependency-scope checks, and the offline audit
  with zero vulnerabilities.

- HTTP RED metrics use route templates, method, and status class only. Histograms retain fixed
  bucket counters, and production metrics require both a private network and bearer credential.
- Liveness represents process health; readiness fails closed on critical dependency failure.
  Active trace/span IDs are included in structured API logs.
- Prometheus evaluates 99.9% API availability, one-second p95 latency, worker readiness, and
  backup freshness; absent backup metrics alert rather than appearing healthy.
- PostgreSQL targets a 15-minute RPO and 60-minute regional RTO using managed continuous WAL plus
  daily encrypted snapshots. Portable logical backups are checksum verified.
- Restore tooling requires an explicit guard and an empty isolated database. Recovery acceptance
  requires checksum, foreign-key reconstruction, PostGIS, migration, schema, and workflow checks.
- The restore drill exposed replication-disabled live-test cleanup gaps in agent and workflow
  fixtures. Child histories, subscriptions, audits, profiles, and profile versions are now
  explicitly removed, and a post-test backup/restore completed successfully.
- The Epic 18 gate passed 491 standard tests, two focused live PostGIS workflows, a complete
  logical backup/restore drill, all lint/type/build checks, Compose and Prometheus validation,
  healthy Prometheus/Grafana containers, and the offline audit with zero vulnerabilities.

- Reporting remains in the Core API because it composes existing acquisition workflow data and
  does not require an independent consistency, scaling, or ownership boundary.
- Acquisition summaries execute as one tenant-scoped database statement. Exports use explicit
  safe projections, UUID keyset cursors, and a hard 1,000-row page limit.
- CSV output quotes every field, uses CRLF records, and neutralizes spreadsheet formula prefixes.
  Export access requires the distinct `data:export` permission and emits compliance audit events.
- Reporting reads run under forced tenant RLS. Export projections exclude raw source payloads,
  licensed contributor data, private owner details, and internal model artifacts.
- The Epic 17 gate passed 485 standard tests, the modified restricted-role live reporting
  workflow, migration `0058` rollback/reapply, all lint/type/build gates, and the offline
  high-severity audit with zero vulnerabilities.

- Spatial enrichment uses WGS84 (`EPSG:4326`), immutable coordinate observations, bounded
  UUID-keyset batches, and database-clock leases under the restricted ingestion role.
- Canonical coordinates prefer the newest valid source coordinate, then a valid parcel centroid;
  invalid newer evidence cannot mask older valid evidence.
- Neighborhood assignment selects the smallest covering polygon per neighborhood type. School
  assignment prefers attendance zones and uses a 20-mile nearest-school fallback.
- Crime statistics use an explicit as-of date, a trailing 365-day one-mile radius,
  severity-weighted counts, and county-denormalized/indexed percentile cohorts.
- Flood, hazard, and environmental enrichment applies indexed geometry bounds before exact
  geography predicates and atomically reconciles current outputs.
- Spatial APIs require `properties:read`, emit protected-operation audits, filter source-linked
  details by entitlement, return point-only GeoJSON, and cap viewports and page sizes.
- PostgreSQL remains authoritative for search. A coalescing outbox and external generations fence
  stale OpenSearch writes, including archival and physical-delete tombstones.
- Search uses bounded filters, signed query-bound `search_after` cursors, and geotile clusters.
  Redis cache keys are tenant-scoped and epoch-versioned; Redis degradation fails open while
  OpenSearch degradation returns a sanitized `503`.
- Search indexing and reindex enqueueing use separate non-login capability roles inherited by
  restricted operational logins.
- ML artifacts are bounded JSON-only `safe_linear_v1` documents. Size and SHA-256 are verified
  before schema parsing; executable pickle/joblib deserialization is outside the trust boundary.
- Feature manifests, feature snapshots, model versions, and evaluation evidence are immutable by
  version. Production deployment requires passed evaluation evidence.
- ML operators, requesters, and inference workers use separate fixed-search-path capabilities.
  Prediction requests are idempotent, retry-bounded, lease-fenced, and generation-fenced.
- Baseline confidence combines registered calibration with feature completeness; stored outputs
  retain intervals, imputed feature names, and the 20 largest absolute feature contributions.
- Valuation candidates are county/type prefiltered and bounded by PostGIS radius, evidence age,
  and result count. Only arms-length sales and non-short-term rental observations are eligible.
- ARV and rent require at least three adjusted comps. Confidence retains count, similarity,
  dispersion, completeness, and low/high uncertainty evidence.
- Flip and rental returns use explicit cost, income, NOI, debt, and cash-basis formulas. Offer
  ceilings satisfy the stricter target-profit or target-ROI constraint and include confidence-aware
  downside/base/upside cases.
- Valuation and rent persistence is atomic and idempotent with complete comp lineage.
  Recommendations use forced tenant RLS and reject cross-property evidence.
- The corrected Epic 11 gate passed 417 standard tests and 277 Docker-backed tests, all
  production builds, Compose validation, four healthy dependencies, migration rollback/reapply,
  and the offline high-severity audit with zero vulnerabilities.
- Vision inputs are bounded and verified by MIME signature and SHA-256 before inference. Strict
  versioned outputs cover all required repair categories with normalized boxes, scope, severity,
  confidence, quantity, view, and quality.
- Renovation costs use effective-dated Louisiana/California catalogs, deduplicate the same scope
  across views, retain separate components, and add reserves for unseen scope and low confidence.
- High-risk findings and weak image coverage/quality require human review. Image, model, catalog,
  finding, estimate, and reviewer lineage is immutable and tenant-isolated.
- The corrected Epic 12 gate passed 428 standard tests and 281 Docker-backed tests, all production
  builds, Compose validation, migration rollback/reapply, and the offline high-severity audit with
  zero vulnerabilities.
- Professional scoring uses 145 governed factors across 12 categories. Missing evidence receives
  a conservative value and zero confidence; stale evidence decays, and observed critical failures
  cap the investment score.
- Competition uses seven bounded pressure components. Market trends require 6-60 non-future
  monthly observations and annualize over actual elapsed time. Risk uses probability, severity,
  exposure, confidence, and noisy-or aggregation.
- Score profile definitions are immutable and explicitly activated. Atomic persistence retains
  profile, factor, competition, trend, confidence, decision, and explanation lineage under forced
  tenant RLS and replay collision checks.
- The corrected Epic 13 gate passed 439 standard tests and 283 Docker-backed tests, all production
  builds, frontend Vite build, Compose validation, migration rollback/reapply, and the offline
  high-severity audit with zero vulnerabilities.
- Autonomous acquisition cycles are keyed to completed ingestion jobs and discover only canonical
  properties linked to that job. Work is isolated by tenant and exact active default score-profile
  version.
- Intelligence stages execute in a fixed auditable order. The coordinator consumes immutable
  outputs owned by the valuation, vision, and scoring engines; absent legally usable evidence is
  explicitly skipped rather than estimated from defaults.
- Cycle and property claims use bounded `SKIP LOCKED` batches, database-clock leases, monotonic
  generation fences, heartbeats, idempotent stage hashes, and a 20-attempt poison-work ceiling.
- Agent alert candidates require an exact-profile `pursue` decision that meets the profile's score
  and confidence thresholds. Final ranking is tenant/profile scoped.
- The corrected Epic 14 gate passed 451 standard tests and 287 Docker-backed tests, all production
  builds, frontend Vite build, Compose validation, migration rollback/reapply, and the offline
  high-severity audit with zero vulnerabilities.
- Autonomous alert materialization uses the immutable ranked `propertyScoreId`, exact
  tenant/property/profile/decision lineage, bounded cycle-scoped locking, and idempotent persisted
  counts.
- Alert subscriptions retain destination references rather than provider credentials or raw
  endpoints. Enabled email and webhook channels create deduplicated durable delivery work.
- Workflow mutations use optimistic versions and atomic success audits. Cross-tenant references are
  rejected by forced RLS and database triggers; workflow history is append-only.
- Deal stages advance only through the explicit database state machine. The runtime cannot directly
  update deals or delete workflow evidence.
- The corrected Epic 15 gate passed 461 standard tests and 291 Docker-backed tests, all production
  builds, the production worker image build, Compose validation, migration rollback/reapply, and
  the offline high-severity audit with zero vulnerabilities.
- Spatial enrichment runs after normalization and before delivery acknowledgement. Failures enter
  durable retry/dead-letter handling; completed spatial runs are no-ops.
- GIS source and derived tables use forced RLS. Crime statistics retain contributor source IDs,
  and attendance-zone reads require entitlement to both the school and zone source.
- GIS reference changes create deduplicated state/county invalidations so existing properties are
  included in subsequent source runs and invalidations resolve only after success.
- Spatial leases use monotonically increasing generations. Every mutating stage validates the
  generation and database-clock lease under a run-scoped transaction advisory lock.
- School, crime, flood, hazard, and environmental stages share the run's explicit as-of date.
- Property-map requests are limited to a one-degree span and area, 1,000 points, keyset paging, and
  an active-property cursor index.
- The corrected Epic 8 gate passed 352 standard tests and 260 Docker-backed live tests, all
  production builds, Compose validation, and the high-severity dependency audit.
- The project uses an npm workspaces monorepo with `apps/api`, `apps/web`, `packages/shared`, and `packages/db`.
- Node.js 20 is the baseline runtime for CI and local development.
- Local infrastructure is provided by Docker Compose with Postgres/PostGIS, Redis, OpenSearch, and RabbitMQ.
- The API foundation uses Express, Helmet, pino/pino-http, Zod-backed environment config, and standardized API error responses.
- CORS is configured through `CORS_ORIGINS`; unrestricted CORS is not used.
- OpenTelemetry is available but gated by `OTEL_ENABLED=false` by default.
- `npm run verify` is the canonical verification command.
- Database changes are managed through ordered SQL migrations with checksums, transaction boundaries, advisory locks, and rollback support.
- The schema is designed for Louisiana and California residential acquisition analytics with PostGIS spatial data, property history, MLS/listing history, owner history, legal distress signals, valuations, ML predictions, property scores, image metadata, and audit logs.
- Raw ingestion records are range-partitioned by ingestion time and include a default partition for local/dev safety.
- Dashboard/search reads are supported by `current_property_snapshot`, a refreshable materialized view.
- Seed fixtures are deterministic, non-production, checksum-tracked, and idempotent by primary key or natural uniqueness.
- Live database integration tests are opt-in with `RUN_DB_INTEGRATION=1` and should be run only against disposable databases.
- Authentication uses externally issued OIDC JWTs validated against an issuer, audience, algorithm allowlist, and JWKS; EagleEye stores no user passwords.
- OIDC subjects are mapped to tenants and users through server-side database records. Tenant identity is never accepted from request headers or token-defined application claims.
- Authorization uses a closed permission catalog with deny-by-default middleware. Unknown or malformed role permissions grant no access.
- Service accounts use 256-bit opaque credentials. Only SHA-256 credential hashes are persisted, and revoked or expired accounts cannot authenticate.
- User and service authorization resolution runs through security-definer database functions with minimal execute grants. Superseded identity-only resolution is removed.
- Authenticated requests write append-only, tenant-scoped audit records before protected handlers execute. Audit failure is fail-closed.
- Runtime database access uses the restricted `eagleeye_runtime` role, row-level security, a bounded connection pool, and a statement timeout.
- API startup rejects database logins that are superusers, bypass RLS, own protected tables, do not inherit roles, or lack `eagleeye_runtime` membership.
- Audit records carry explicit attempted/succeeded/failed outcomes and database-enforced actor-to-tenant relationships.
- Protected identity responses are non-cacheable; request IDs are bounded and trusted proxy hops are explicit.
- Security-sensitive HTTP metadata and credentials are redacted from structured logs.
- OpenTelemetry uses explicit HTTP and Express instrumentation instead of the broad auto-instrumentation bundle.
- The final Epic 3 gate passed 108 standard tests and 47 Docker-backed live tests; all four Docker Compose dependencies were healthy.
- Core APIs are versioned under `/v1`, validate inputs with Zod, use explicit response projections, and bound every history/list query.
- Canonical property intelligence is globally readable; tenant-owned media, documents, underwriting, risks, and scores are isolated with transaction-local PostgreSQL RLS.
- Successful domain mutations and their `succeeded` audit records commit atomically; attempted access records remain fail-closed.
- Property deletion is archival, underwriting deletion is deactivation, and risk/model outputs are append-only at the API boundary.
- Valuation and score shells are read-only until their owning ML epics implement model execution.
- Global property scores are read-only to tenant runtime sessions, and property state/county/code consistency is enforced with composite foreign keys.
- The independent Epic 4 review corrections add source-entitlement enforcement, tenant property
  stewardship, active/global snapshot isolation, cursor-bounded owner portfolios, database error
  normalization, complete successful-mutation resource auditing, spatial integrity checks,
  least-privilege runtime projections, and supporting indexes.
- The final corrected Epic 4 gate passed 158 standard tests and 63 Docker-backed live tests; all
  Docker Compose dependencies were healthy.
- Acquisition runs are limited to enabled, compliance-approved source configurations; licensed
  credentials are resolved at request time and are never stored in source configuration.
- Source HTTP access is HTTPS-only, exact-origin, redirect-denying, response-bounded, and
  rate-limited. ArcGIS layer base URLs must end in `/`.
- Raw acquisition records are immutable and content-addressed. A non-partitioned deduplication
  registry prevents duplicates across monthly raw-record partitions and concurrent runs.
- Raw inserts, duplicate observations, and optimistic checkpoint advancement commit in one
  PostgreSQL transaction.
- Acquisition uses the restricted `eagleeye_ingestion` role; startup rejects superuser,
  `BYPASSRLS`, table-owner, non-inheriting, or incorrectly provisioned logins.
- RabbitMQ carries identifier-only, versioned messages through durable direct-exchange bindings and
  quorum run/dead queues; PostgreSQL remains the authoritative job state.
- Scheduling and outbox claims use `FOR UPDATE SKIP LOCKED`, so every worker replica can safely run
  scheduler, relay, consumer, and recovery loops.
- Polling windows are persisted half-open intervals with overlap and advance only after successful
  lease-protected completion. Runs that hit page or record ceilings retry from their checkpoint.
- Retry state, attempt outcomes, and outbox events commit atomically. Error persistence is
  allowlisted and excludes provider bodies, URLs, credentials, and arbitrary messages.
- Dead-letter replay preserves attempt history, requires the separate restricted orchestration
  operator role and a reason, derives actor identity from the authenticated database session, and
  caps the lifetime attempt budget at 20.
- Worker leases heartbeat during acquisition. Expired jobs finalize orphan ingestion runs, and
  recovery recreates missing outbox events when broker deliveries disappear. Recovery uses a
  visibility delay and a three-delivery budget before atomically dead-lettering stranded work.
- Worker startup requires a restricted `eagleeye_ingestion` login. Production configuration
  requires PostgreSQL TLS and AMQPS.
- RabbitMQ publishing is mandatory, confirm-backed, and timeout-bounded. Unroutable messages and
  channel or connection loss fail the worker readiness check and cause supervised process exit.
- Scheduler, lease, recovery, and retention decisions use the PostgreSQL clock. Scheduler and
  recovery transitions are set-based, and outbox publishing uses bounded concurrency.
- Published outbox records are purged through a least-privilege retention function; replay audit
  rows cannot be removed by deleting jobs.
- The independently reviewed Epic 6 gate passed 266 standard tests and 175 Docker-backed live
  tests. A clean database applied all 34 migrations, the pruned ARM64 worker image reached healthy
  status, and an intentional RabbitMQ outage made the worker unhealthy and exit with code 1.
- The corrected Epic 5 gate passed 208 standard tests and 115 Docker-backed live tests. A clean
  database rehearsal applied all 29 migrations and 4 seeds before repeating all live tests.
- Provider admission is coordinated in PostgreSQL across workers. The ingestion role can reserve
  slots only through a fixed-search-path security-definer function and cannot directly modify the
  rate-limit control table.
- Acquisition pages are persisted with constant database round trips using set-based operations;
  raw evidence retains collection provenance while only processing-state metadata remains mutable.
- Source configuration and persisted request metadata reject or redact nested secrets, URL query
  credentials, fragments, and replayable licensed-feed cursors.
- Source normalization is profile-versioned and strict for Louisiana and California addresses,
  county-scoped parcel identifiers, owners, and physical property attributes.
- Entity resolution blocks candidates by county, gives deterministic APN/address matches
  precedence, and requires both a configured score threshold and candidate separation before a
  weighted auto-merge. Ambiguous records enter a durable human-review queue.
- Canonical source links and field observations retain immutable raw-record partition keys.
  Repeated source hashes are idempotent, while database-clock leases make abandoned runs
  reclaimable.
- The worker reads raw payloads and writes canonical entities only through bounded,
  fixed-search-path security-definer functions. Its restricted ingestion login has no broad raw
  read or direct property-write privilege.
- Mapping failures are quarantined per record. Repository, lease, and infrastructure failures
  terminate the run and propagate into the durable orchestration retry policy.
- Missing or malformed profiles are fatal configuration failures. Candidate lookup, persistence,
  and failure marking use bounded page-level database calls, while continuous heartbeats protect
  long-running pages.
- Canonical persistence derives immutable lineage from locked raw records, validates active profile
  and candidate jurisdiction, serializes county/APN and county/address creation, and preserves
  owner and physical transitions with latest-observation canonical state.
- Raw normalization paging is keyset-based and supported by
  `(ingestion_job_id, ingested_at, raw_record_id)` on the partitioned evidence table.
- The corrected Epic 7 gate passed 308 standard tests and 217 Docker-backed live tests, with only
  conditionally optional tests skipped. A disposable database applied all 41 migrations and 4 seed
  sets; Compose validation, all builds, and the high-severity dependency audit passed.
- Epic 9 passed 391 standard tests and 269 Docker-backed live tests before its strengthened search
  trigger regression was rerun successfully. Formatting, linting, type checking, all builds,
  Compose validation, the ARM64 search-worker image, restricted-role startup, outbox processing,
  health checks, and zero-vulnerability installation/image audits passed.
- The independent Epic 9 review corrected physical-delete projection, tenant-specific score/risk
  isolation, query-bound cursors, stale-completion invalidation, dependency startup behavior,
  sanitized outages, worker secret scope, health coverage, and bounded least-privilege reindexing.
- Epic 10 passed 401 project-wide standard tests and 273 Docker-backed live tests before the final
  malformed-feature recovery regression increased the ML package baseline to eight passing unit
  tests. Formatting, linting, type checking, all builds, frontend bundling, migration rollback/
  reapply, lockfile reproducibility, and zero-vulnerability installation audit passed.
- The independent Epic 10 review added database-side manifest structure checks, immutable
  evaluation evidence, mandatory production evaluation gates, safe idempotency collision handling,
  and per-claim malformed-feature isolation.
- The investor frontend is a public OIDC authorization-code + PKCE client with session-scoped
  tokens; server-side API RBAC and protected-operation auditing remain authoritative.
- Frontend navigation and mutations reflect effective permissions. Property discovery and workflow
  collections are bounded, optimistic versions protect mutations, and terminal records are
  read-only.
- MapLibre is dynamically imported so the main application bundle remains 60.89 KiB gzip; the GIS
  engine is isolated in a map-only chunk.
- The corrected Epic 16 gate passed 475 standard tests and 293 opt-in Docker-backed tests, all
  static and production build gates, Compose validation with four healthy dependencies, and the
  offline high-severity audit with zero vulnerabilities.
