# EagleEye AI Distressed Property Hunting

AI-powered real estate acquisition platform for professional investors.

## Workspace

This repository is an npm workspaces monorepo.

- `apps/api`: backend API service
- `apps/web`: frontend web application
- `packages/shared`: shared API contracts and utility types
- `packages/db`: PostgreSQL/PostGIS migrations, fixtures, and operational controls
- `packages/acquisition`: approved-source connectors and immutable raw acquisition pipeline
- `packages/orchestration`: durable queue, scheduler, retries, leases, outbox, and recovery
- `packages/gis`: PostGIS enrichment, coordinate provenance, spatial risk, and lease-aware runner
- `apps/worker`: production acquisition worker runtime

## Runtime Version

Use Node.js 20 for local development and CI. The expected version is recorded in `.nvmrc`.

## Local Infrastructure

Start local dependencies:

```bash
docker compose up -d
```

Services:

- PostgreSQL/PostGIS: `localhost:5432`
- Redis: `localhost:6379`
- OpenSearch: `localhost:9200`
- RabbitMQ: `localhost:5672`
- RabbitMQ management UI: `localhost:15672`

## Environment

Copy `.env.example` to `.env` for local development.

Important settings:

- `CORS_ORIGINS`: comma-separated list of allowed browser origins. Defaults to `http://localhost:5173`.
- `OTEL_ENABLED`: set to `true` to start OpenTelemetry instrumentation. Defaults to `false` so local development and tests do not require an exporter.
- `OTEL_SERVICE_NAME`: service name used by OpenTelemetry when enabled.
- `AUTH_ENABLED`: enables protected API routes and is mandatory in production.
- `AUTH_ISSUER_URL`, `AUTH_AUDIENCE`, `AUTH_JWKS_URL`: OIDC token validation settings.
- `DATABASE_URL`: application database login. Production must use a login granted the
  `eagleeye_runtime` role, never the migration owner or a superuser.
- `DATABASE_POOL_MAX`: bounded API connection pool size.
- `TRUST_PROXY_HOPS`: exact number of trusted reverse-proxy hops. Defaults to `0`; do not enable
  forwarded client IPs without matching the deployed load-balancer topology.
- `VITE_API_BASE_URL`: browser-visible API origin.
- `VITE_OIDC_*`: public browser OIDC authorization-code + PKCE settings. Never expose a client
  secret through a `VITE_*` variable.

## Authentication And Authorization

EagleEye delegates human authentication to an OIDC provider. The API validates asymmetric access
tokens against the configured issuer, audience, expiry, algorithm allowlist, and JWKS. Provider
subjects are provisioned in `auth_identities`; tenant IDs supplied by clients are never trusted.

Worker credentials use the format `ee_sa_<account-uuid>.<random-secret>`. Only the SHA-256 hash of
the 256-bit random credential is stored. Credentials can be revoked or expired, and a newly
generated plaintext credential must be delivered once through an approved secrets manager.

RBAC permissions are normalized against the API's closed permission catalog. Unknown permission
documents grant nothing. Protected material operations must compose authentication, permission
checking, and fail-closed audit middleware in that order. `/auth/me` returns the current actor and
effective permissions.

When authentication is enabled, API startup verifies the effective PostgreSQL login before opening
the HTTP listener. The login must inherit `eagleeye_runtime`, must not be a superuser, table owner,
or `BYPASSRLS` role, and must have role inheritance enabled. This is enforced at runtime rather
than treated as a deployment convention.

Protected responses use `Cache-Control: no-store`. Every `/v1` response, including authorization
and validation failures, uses `Cache-Control: private, no-store` and `Pragma: no-cache`. Incoming
request IDs are accepted only when they use a bounded safe character set; invalid values are
replaced with server-generated UUIDs.

Protected-operation auditing writes a fail-closed `attempted` event before invoking the handler and
an append-only `succeeded` or `failed` completion event when the response finishes. Mutation
services must place their business write and success audit event in the same database transaction;
the response middleware is the authorization/access trail and is not a substitute for a
transactional domain-event audit.

## Common Commands

```bash
npm install
npm run dev:api
npm run dev:web
npm run lint
npm run typecheck
npm test
npm run test:live
npm run build
npm run format
npm run security:audit
npm run verify
```

`npm run verify` is the canonical local and CI verification command. It runs formatting, linting,
type checking, tests, production builds, and the high-severity security audit.

`npm run test:live` runs database, acquisition, normalization, orchestration/RabbitMQ, GIS, API
authentication, and Core Backend API integration tests against disposable PostGIS and RabbitMQ
services.

## Data Acquisition

Epic 5 acquisition supports approved ArcGIS, Socrata, and licensed JSON feeds. Source configuration
stores secret-manager references rather than credentials. The runtime enforces HTTPS, exact source
origins, response byte limits, request timeouts, source rate limits, bounded pages/records,
immutable partitioned raw storage, cross-run deduplication, and versioned checkpoints.

Epic 6 adds durable approved-source schedules, persisted polling windows, RabbitMQ quorum queues,
transactional outbox delivery, bounded retries, dead letters, controlled replay, lease
heartbeats, crash recovery, and the production worker runtime.

Epic 7 adds versioned source mappings, strict Louisiana/California address and parcel
normalization, owner classification, county-blocked deterministic and weighted property matching,
ambiguous-match review records, canonical source links, field-level provenance, and an idempotent
normalization stage inside the acquisition worker. See `packages/normalization/README.md`.

Epic 8 adds immutable coordinate observations, neighborhood and school assignment, one-mile crime
statistics, flood/hazard/environmental enrichment, and a lease-aware GIS stage after normalization.
Authenticated APIs expose entitlement-filtered property spatial context and bounded point-only
GeoJSON viewports. Review hardening adds database-enforced GIS source entitlements, contributor
lineage for derived crime statistics, county/state invalidation fan-out for reference-layer
changes, deterministic as-of dates, and generation-fenced lease takeover. See
`packages/gis/README.md`.

The reviewed runtime uses PostgreSQL time for distributed scheduling and leases, rejects
unroutable mandatory messages, fails fast on dependency loss, bounds broker-delivery recovery,
retains published outbox rows for a configurable period, and authorizes replay through a separate
database-authenticated operator role. See `ARCHITECTURE.md` for runtime and failure flows.

Run the worker locally with a restricted `eagleeye_ingestion` login:

```bash
npm run build --workspace @eagleeye/worker
DATABASE_URL="$WORKER_DATABASE_URL" \
QUEUE_URL="amqp://eagleeye:eagleeye@localhost:5672" \
node apps/worker/dist/index.js
```

Use `docker compose --profile runtime up --build` after migrations and restricted worker-login
provisioning. Worker configuration, source secret references, health endpoints, replay operations,
and scaling guidance are documented in `apps/worker/README.md`.

## Property Search

Authenticated `GET /v1/properties/search` provides bounded property discovery with signed keyset
cursors. `GET /v1/map/property-clusters` provides geotile aggregation for wider map views.
PostgreSQL remains authoritative; the dedicated search worker maintains a strict OpenSearch
projection and advances tenant-scoped Redis cache epochs. Set `SEARCH_ENABLED=true` and provide the
search settings in `.env.example`. Provisioning and failure behavior are documented in
`packages/search/README.md` and `apps/search-worker/README.md`.

## ML Platform

The `@eagleeye/ml` workspace supplies versioned feature contracts, canonical feature hashing,
verified JSON-only model artifacts, evaluation-gated deployments, idempotent lease-fenced
prediction work, calibrated confidence/intervals, and contribution explanations. PostgreSQL
migration `0052` separates model operators, prediction requesters, and inference workers through
least-privilege function capabilities. See `packages/ml/README.md` for the trust boundary and live
verification workflow.

## Valuation Engines

The ML workspace also provides comparable-sale ARV, comparable-rent, flip-return, rental-return,
and confidence-aware offer engines. Migration `0053` adds PostGIS candidate retrieval, complete
comparable lineage, idempotent estimate persistence, and tenant-isolated investment
recommendations. Formula and live-verification details are in `packages/ml/README.md`.

## Vision Renovation Analysis

The ML workspace verifies bounded image assets, validates versioned defect detections across the
required repair categories, estimates regional repair ranges, escalates hidden/high-risk concerns,
and persists complete model/image/catalog/reviewer lineage through migration `0054`. Dataset and
evaluation requirements are documented in `packages/ml/README.md`.

## Professional Investment Scoring

The ML workspace provides a governed 145-factor investment score plus deterministic risk,
competition, and monthly market-trend predictions. Conservative missing-data treatment,
freshness-weighted confidence, critical-risk caps, strategy profiles, and factor-level
explanations prevent opaque score inflation. Migration `0055` adds immutable profile versions and
tenant-isolated atomic score evidence. Formula and verification details are in
`packages/ml/README.md`.

## Investment Workflow

Migration `0057` converts qualified autonomous candidates into idempotent tenant alerts and leads,
retains exact score/profile evidence, and creates durable email or webhook delivery work from
per-user subscriptions. Authenticated `/v1` APIs support alert acknowledgement, lead triage and
assignment, lead-to-deal conversion, controlled deal-stage transitions, workflow tasks, and human
investment-review decisions. Optimistic versions prevent lost updates; append-only event history,
transactional audit records, forced RLS, and database-enforced tenant reference checks preserve
workflow accountability.

## Investor Frontend

The React investor workspace provides acquisition metrics, bounded Louisiana/California property
discovery, list/map/split presentation, property intelligence details, alert subscriptions and
inbox actions, lead triage, deal-stage control, workflow tasks, and human review decisions. The
browser uses OIDC authorization code with PKCE and validates callback state before storing the
short-lived access token in session storage. API mutations carry optimistic versions and display
sanitized conflict or failure messages.

MapLibre is loaded only when a map view is requested, keeping the primary dashboard bundle small.
The map uses OpenStreetMap raster tiles for local development; production deployment must set an
approved tile-provider policy and attribution before launch. See `apps/web/README.md`.

## Reporting And Exports

Authenticated investors with `deals:read` can view tenant-scoped acquisition summaries covering
alerts, lead conversion, deal outcomes and exposure, task workload, and human reviews. Users with
the separate `data:export` permission can download explicit opportunity and deal CSV projections.
Exports accept Louisiana/California filters, opportunity score thresholds, UUID keyset cursors,
and at most 1,000 rows per response.

CSV output uses RFC 4180 quoting and neutralizes spreadsheet formula prefixes. Export routes are
compliance-audited, return no raw source payloads, private remarks, legal-party data, or secret
references, and execute inside the existing forced-RLS tenant transaction.

## Operations and Recovery

The API exposes separate liveness and dependency readiness checks plus bounded-label Prometheus
request, error, latency, uptime, and concurrency metrics. Production metrics require a bearer
credential and a private monitoring network. Worker health ports expose liveness, readiness, and
process/readiness gauges. Trace and span IDs are added to structured API logs whenever an active
OpenTelemetry span exists.

The `observability` Compose profile provides pinned Prometheus and Grafana services, SLO-based
alerts, and a provisioned service dashboard. Checksum-verified logical backup and empty-target
restore scripts, RPO/RTO policy, monthly recovery drills, and the regional disaster-recovery
procedure are documented in `ops/README.md`.

## Production Security

Production startup rejects plaintext database transport, wildcard/local CORS origins,
unprotected diagnostics, non-TLS trace export, and recognizable placeholder secrets. API and
authentication paths have a bounded per-process fixed-window limiter; the managed gateway adds
the authoritative distributed quota in production. Health and metrics paths remain available to
private probes.

Workers run as non-root users with a read-only filesystem, dropped Linux capabilities,
`no-new-privileges`, bounded process counts, and an ephemeral `/tmp`. CI uses least-privilege
repository permissions, deterministic lockfile installation, a CycloneDX SBOM, complete tests,
container builds, and dependency auditing. Security reporting, threat modeling, data governance,
and incident handling are documented in `SECURITY.md` and `ops/security`.

## Core Backend API

Authenticated endpoints are versioned under `/v1`. Read routes require `properties:read` or
`deals:read`; mutation routes require the corresponding review, score, or deal-write permission.
All list/history limits are bounded and all mutations are audited.

- Properties: create, read, update, archive, unified history
- Owners: search and cursor-paginated current property portfolio
- Listings: MLS records plus price and status history
- Distress/legal: tax, auction, foreclosure, vacancy, legal event, code violation, probate, bankruptcy
- Media: tenant-owned image and document metadata lifecycle
- Intelligence shells: valuation history, underwriting scenarios, append-only risk assessments, latest property score
- Workflow: alert subscriptions and inbox, lead triage, deals, tasks, and investment reviews

The API returns explicit safe projections. Raw source payloads, private MLS remarks, extracted
document text, inspector notes, and unnecessary legal-party identifiers are not returned.
Licensed-source records are returned only when the authenticated tenant has an active,
time-valid entitlement to that source. Public/commercially redistributable records remain shared.
API-created canonical properties carry a tenant steward: all tenants may read active canonical
property intelligence, but only the steward tenant may update or archive that property.

PostgreSQL integrity errors are normalized at the HTTP boundary. Invalid values and check
violations return `400`; uniqueness, foreign-key, and exclusion conflicts return `409`; internal
database details are never included in responses.

## CI

GitHub Actions runs the full verification suite on pushes to `main` and pull requests.

## Epic 1 Scope

Epic 1 establishes the project foundation: repository structure, environment configuration, local infrastructure, backend and frontend shells, shared types, CI, logging, tracing, and standardized API errors.

## Database Layer

The PostgreSQL/PostGIS schema lives in `packages/db`. Use `npm run migrate --workspace @eagleeye/db` and `npm run seed --workspace @eagleeye/db` with `DATABASE_URL` to initialize a disposable local database. Live database integration tests are required in CI and opt-in locally with `RUN_DB_INTEGRATION=1`. The database package documents required snapshot refresh, raw-record partition, tenant RLS, and append-only audit operations.

# FereshEye

# FereshEye

# FereshEye

# FereshEye
