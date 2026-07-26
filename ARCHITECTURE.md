# Runtime Architecture

## Epic 6 Orchestration

```mermaid
flowchart LR
  S["Set-based scheduler"] -->|"job and outbox in one transaction"| P[("PostgreSQL")]
  P --> R["Bounded outbox relay"]
  R -->|"mandatory persistent publish"| Q[("RabbitMQ quorum run queue")]
  Q --> W["Acquisition worker"]
  W --> C["Approved-source connector"]
  W -->|"attempt, ingestion, checkpoint, outcome"| P
  X["Set-based recovery"] -->|"database-clock leases and visibility budget"| P
  O["Authenticated replay operator"] -->|"security-definer replay function"| P
  P --> R
```

PostgreSQL owns schedule, job, attempt, lease, retry, replay, and delivery state. RabbitMQ messages
contain only a schema version, message type, job identifier, and occurrence timestamp. Duplicate
delivery is safe because a job must be atomically claimed before acquisition starts.

## Delivery State

```mermaid
stateDiagram-v2
  [*] --> Pending
  Pending --> Publishing: relay claim
  Publishing --> Published: routable publisher confirm
  Publishing --> Pending: reject, return, timeout, or lease expiry
  Published --> Running: consumer claims job
  Published --> Pending: visibility timeout and recovery budget available
  Published --> DeadLettered: third recovery exhausted
  Running --> Succeeded
  Running --> RetryScheduled
  Running --> DeadLettered
  RetryScheduled --> Pending
```

Mandatory RabbitMQ returns are correlated to the in-flight publish and prevent the outbox record
from becoming `published`. Recovery cannot create a new delivery every cycle: it waits for the
visibility timeout and allows three recovery deliveries before producing a terminal dead event.

## Failure Operations

- **RabbitMQ connection or channel loss:** readiness becomes false, in-flight confirms fail, active
  deliveries drain, and the process exits nonzero for deployment-managed restart.
- **PostgreSQL pool/control-loop failure:** readiness becomes false and the process exits nonzero.
  Uncommitted work rolls back; expired leases are recovered by another replica.
- **Worker crash:** RabbitMQ requeues unacknowledged delivery. PostgreSQL lease recovery marks the
  orphan ingestion run failed and schedules the next attempt using database time.
- **Unroutable publication:** the mandatory return releases the outbox record to pending. Operators
  should restore the durable binding; no event is marked delivered.
- **Consumer outage:** visibility recovery is rate-bounded and terminally capped, preventing
  unbounded duplicate-message growth.
- **Shutdown:** readiness is cleared first; control loops stop, consumption is cancelled, active
  deliveries drain, and dependencies close. Publish confirms have a bounded timeout.

Alert on nonzero worker exits, readiness failures, outbox publish failures, dispatch-recovery
increments, broker-delivery exhaustion, dead-letter creation, and recovery batch saturation.

## Epic 7 Normalization

```mermaid
flowchart LR
  R["Immutable raw record"] --> P["Versioned source profile"]
  P --> N["Address, parcel, owner, and physical normalization"]
  N --> B["County-blocked candidate lookup"]
  B --> M{"Resolution decision"}
  M -->|"exact or confident"| C[("Canonical property and owner")]
  M -->|"below review threshold"| C
  M -->|"ambiguous"| H["Human review queue"]
  C --> T["Serialized transactional persistence"]
  T --> L["Source links, field lineage, and state history"]
```

Normalization runs after raw acquisition and before orchestration completion. Its database-clock
lease is independent of the acquisition lease, so an abandoned run can be reclaimed without
duplicating source links. Candidate searches are jurisdiction-scoped and limited to 100 by the
database function and 25 by the worker. Exact county/APN and address matches take precedence;
weighted matches require a threshold and candidate separation. Ambiguity never auto-merges.
Raw records use bounded keyset pages backed by a job/time/identifier index. Candidate retrieval,
persistence, and malformed-record updates are set-based per page. Property identity advisory locks
make the final lookup and create atomic across concurrent workers. Owner, address, and physical
canonical values advance only for newer observations, while ownership and physical transitions
remain append-only.

The ingestion login cannot directly read raw payload tables or write canonical property tables.
Fixed-search-path security-definer functions provide bounded raw reads, candidate projection,
canonical persistence, and safe failure marking. Persistence derives and validates source/job/hash/
profile lineage from the immutable raw row rather than trusting worker JSON. Source links, field
observations, and physical history retain the raw partition key and use restrictive foreign keys.

Malformed mapped records are marked with a sanitized error type and do not block the rest of a
page. Missing or malformed profiles are configuration failures. A heartbeat runs throughout page
processing; database, lease, cancellation, configuration, and unexpected failures fail the
normalization run and propagate to durable orchestration so its bounded retry and dead-letter
policy remains authoritative.

## Epic 8 Spatial Enrichment

```mermaid
flowchart LR
  A["Acquisition"] --> N["Normalization"]
  N --> G["Lease-aware GIS runner"]
  G --> C["Coordinate provenance"]
  C --> B["Neighborhood and school assignment"]
  B --> R["Crime, flood, hazard, and environmental risk"]
  R --> P[("PostgreSQL / PostGIS")]
  P --> X["Authenticated spatial-context API"]
  P --> M["Bounded point GeoJSON API"]
```

Spatial work is part of the durable delivery boundary: orchestration acknowledges only after
normalization and GIS both finish. Each ingestion job owns one reclaimable spatial run. The runner
uses UUID-keyset pages of at most 1,000 properties, renews its database-clock lease every one-third
of the lease interval, executes stages sequentially to bound database pressure, and records
sanitized counters and outcomes. Failed work is idempotently replayed by the existing retry and
dead-letter control plane. A monotonically increasing lease generation fences every mutating
stage; run-scoped advisory locks serialize a finishing stale stage with its replacement.

Reference GIS rows enqueue deduplicated state/county invalidations. Runs process both directly
changed canonical properties and existing properties covered by claimed invalidations, then resolve
those invalidations only after successful completion.

WGS84 points are canonical, while immutable observations retain method, confidence, observation
time, source, and raw-record lineage. Polygon assignment uses indexed bounding predicates plus
exact coverage; distance work uses geometry bounding boxes before geography calculations. Crime
cohorts carry an indexed county key. The read API returns no source polygons, enforces permissions
and protected-operation auditing, applies forced-RLS source entitlements to source and derived GIS
rows, and limits property-map requests to 1,000 point features in a maximum one-degree span and
area.

## Epic 9 Search and Caching

```mermaid
flowchart LR
  P[("PostgreSQL source of truth")] -->|"generation-fenced outbox"| W["Search indexer"]
  W -->|"external-version bulk writes"| O[("OpenSearch property index")]
  W -->|"advance cache epoch"| R[("Redis")]
  A["Authenticated API"] -->|"bounded search_after queries"| O
  A -->|"tenant-scoped short-TTL results"| R
  A --> C["Property discovery and map clusters"]
```

Property, global score, risk, valuation, rental, and archival changes enqueue one coalesced search
projection per property. Claims use database-clock leases and `SKIP LOCKED`; monotonically
increasing generations fence stale workers. OpenSearch uses strict mappings, external versions,
bulk upserts and tombstones, bounded total counts, signed `search_after` cursors, and geotile
aggregation for wider maps. PostgreSQL remains authoritative.

Redis keys contain a tenant identifier, cache epoch, and SHA-256 query digest. Search results use a
30-second default TTL and clusters use 15 seconds. Index mutations advance the epoch; Redis
degradation bypasses caching rather than failing authorized search. OpenSearch degradation returns
a sanitized `503`. The dedicated indexer verifies a restricted database role, exposes separate
liveness and readiness endpoints, and exits nonzero on dependency failure.

## Epic 10 ML Platform Foundation

```mermaid
flowchart LR
  F["Versioned feature manifest"] --> S[("Immutable feature snapshot")]
  A["Verified JSON model artifact"] --> L["SHA-256 and schema loader"]
  E["Passed evaluation evidence"] --> D["Production deployment"]
  S --> Q[("Idempotent prediction request")]
  D --> Q
  Q -->|"lease and generation claim"| I["Bounded inference runner"]
  L --> I
  I --> P[("Prediction, confidence, interval, explanation")]
  P --> M[("Feedback and monitoring metrics")]
```

Feature sets and model artifacts are immutable by name/version. Canonical JSON hashing prevents
training-serving ambiguity, while artifact size, SHA-256, runtime kind, prediction target, and
feature-set metadata are verified before inference. Executable serialization formats are outside
the trust boundary.

Separate operator, requester, and inference capabilities expose fixed-search-path functions
without direct control-table access. Production promotion requires passed evaluation evidence.
Prediction requests use unique idempotency keys, `SKIP LOCKED` claims, bounded leases and retries,
and generation-fenced completion. Confidence combines registered calibration with feature
completeness; outputs retain prediction intervals, missing-feature evidence, and bounded feature
contributions.

## Epic 11 Valuation and Investment Engines

```mermaid
flowchart LR
  P[("PostgreSQL / PostGIS")] -->|"bounded spatial candidates"| C["Comparable engine"]
  C --> A["Adjusted ARV"]
  P -->|"bounded rental observations"| R["Rent estimate"]
  A --> F["Flip return model"]
  R --> N["Rental return model"]
  F --> O["Risk-adjusted offer"]
  N --> O
  O --> E[("Tenant recommendation and evidence")]
  C --> E
```

Candidate retrieval is county/type prefiltered, radius and age bounded, and backed by property
GiST and sale/rental history indexes. Pure calculation modules apply deterministic versioned
policies; estimates require three eligible observations and expose their confidence components.
Persistence is atomic and idempotent, cross-checks every source event against its property, and
retains adjustment details and rank. Tenant recommendations use forced RLS and reference only
valuation evidence for the same property.

## Epic 12 Vision Renovation Analysis

```mermaid
flowchart LR
  I["Licensed property image"] --> V["Size, signature, SHA-256 verification"]
  V --> M["Versioned vision adapter"]
  M --> F[("Image findings and confidence")]
  F --> C["LA/CA effective cost catalog"]
  C --> R["Scope-deduplicated repair range"]
  R --> H{"Human review required?"}
  H -->|"yes"| Q[("Reviewer decision and correction")]
  H -->|"no"| O[("Renovation estimate")]
  Q --> O
```

The runtime accepts only bounded verified image bytes and strictly validated model outputs. No
executable computer-vision artifact format is deserialized in-process; model execution is injected
behind the adapter contract. Cost estimation treats absence of visible findings as uncertainty,
not proof of zero damage. PostgreSQL retains image, model, catalog, finding, estimate, and review
lineage with separated worker/operator/reviewer capabilities and tenant RLS.

## Epic 13 Professional Investment Scoring

```mermaid
flowchart LR
  E["Normalized property evidence"] --> F["145-factor catalog"]
  V["ARV, rent, repair, returns"] --> F
  G["GIS hazards and neighborhood"] --> F
  F --> N["Direction-aware normalization"]
  N --> S["Strategy-weighted score"]
  C["Competition prediction"] --> S
  T["Monthly market trend"] --> S
  R["Probability x severity x exposure risk"] --> S
  S --> X["Confidence, critical caps, explanations"]
  X --> P[("Immutable tenant score evidence")]
```

## Epic 14 Autonomous Acquisition Agent

```mermaid
flowchart LR
  S["Approved-source schedule"] --> A["Acquisition"]
  A --> N["Normalization"]
  N --> G["GIS enrichment"]
  G --> C["Autonomous cycle coordinator"]
  C --> W[("Tenant/profile property work")]
  W --> I["Ordered intelligence stages"]
  I --> R["Tenant/profile ranking"]
  R --> O[("Alert candidate outbox")]
  C -->|"retryable failure"| D["Existing retry and dead-letter control plane"]
```

Each completed ingestion job owns one reclaimable agent cycle. Discovery is restricted to
canonical properties linked to that ingestion job, then partitioned by tenant and the exact active
default score-profile version. Property work executes ARV, renovation, rental, returns,
competition, market trend, risk, score, and rank in a fixed sequence. Domain engines retain
ownership of immutable model outputs; unavailable legally usable evidence is recorded as a stable
skip, never replaced by a fabricated estimate.

PostgreSQL owns cycle, work, immutable stage audit, ranking, and alert-outbox state. Claims are
bounded and use `SKIP LOCKED`. Database-clock leases, heartbeats, and monotonically increasing
generations fence stale workers at every read and mutation. Stage replays are hash checked, poison
work has a lifetime attempt ceiling, and retryable failures flow through the existing scheduler,
backoff, recovery, and dead-letter controls. Alert candidates require an exact-profile `pursue`
score that meets both configured confidence and review thresholds.

Profiles are versioned and immutable after registration. Missing factors retain conservative
values and zero confidence, while stale evidence decays linearly. The scoring worker persists the
factor snapshot and supporting competition/trend predictions in one database transaction through
a fixed-search-path function; PostgreSQL RLS and idempotency checks preserve tenant isolation and
replay safety.

## Epic 15 Alerts, Leads, Deals, and Human Workflow

```mermaid
flowchart LR
  A[\"Agent alert candidate\"] --> M[\"Bounded idempotent materialization\"]
  M --> I[(\"Tenant alert inbox\")]
  M --> L[(\"Lead and immutable events\")]
  M --> O[(\"External delivery outbox\")]
  I --> API[\"Authenticated workflow API\"]
  L --> API
  API --> D[\"Controlled deal stages\"]
  API --> T[\"Workflow tasks\"]
  API --> H[\"Human investment review\"]
  D --> E[(\"Append-only stage history\")]
```

The rank-stage `propertyScoreId` is the immutable evidence boundary between autonomous scoring and
human workflow. Materialization locks a bounded cycle-scoped candidate set, validates the exact
tenant/property/profile/decision lineage, and creates at most one alert per candidate and one lead
per tenant/property. Replays return stable persisted counts. Enabled email and webhook
subscriptions create deduplicated delivery work without storing provider credentials or raw
destinations.

Workflow mutations run inside tenant-scoped transactions with optimistic versions and atomic
success audits. Database constraints and triggers reject cross-tenant assignees, owners, parents,
and review references. Deal movement follows an explicit forward-only state machine in a
fixed-search-path security-definer function; the runtime cannot directly update deals or delete
workflow evidence. Collection reads are bounded, and event histories are append-only.

## Epic 16 Investor Frontend Dashboard and Workflow UI

```mermaid
flowchart LR
  U["Investor browser"] --> O["OIDC authorization code + PKCE"]
  O --> S["Authenticated React workspace"]
  S --> A["Typed /v1 API client"]
  A --> API["Core API RBAC and audit boundary"]
  S --> D["Dashboard and discovery"]
  S --> W["Alerts, leads, deals, tasks, reviews"]
  D --> M["Lazy MapLibre GIS view"]
  M --> T["Approved raster tile provider"]
```

The browser is a public OIDC client and contains no client secret. Callback state and PKCE verifier
are held in session storage, access tokens expire locally with a safety margin, and every protected
request uses the bearer token against the existing API authorization boundary. Client-side
permission guards improve usability but do not replace API RBAC.

The dashboard consumes bounded collection endpoints. Property discovery is restricted to supported
states and bounded result counts, with list, map, and split modes sharing one selected-property
detail surface. MapLibre is dynamically imported so its rendering engine is isolated from the
initial application bundle. Workflow actions preserve optimistic resource versions and expose only
database-approved lead, deal, task, and review state transitions.

## Epic 17 Reporting and Exports

```mermaid
flowchart LR
  U["Authenticated investor"] --> R["Acquisition summary"]
  U -->|"data:export"| E["Bounded CSV export API"]
  R --> T["Tenant transaction + forced RLS"]
  E --> T
  T --> L[("Leads and properties")]
  T --> D[("Deals and workflow")]
  E --> C["RFC 4180 encoder + formula neutralization"]
  C --> A["Compliance audit + attachment response"]
```

Reporting remains part of the Core API and uses no new service boundary. Summary calculations run
against tenant-scoped workflow tables and derive conversion and closed-deal win rates only when a
valid denominator exists. Opportunity and deal exports use explicit projections, state and score
filters, UUID keyset cursors, a hard 1,000-row page limit, and tenant-plus-ID indexes from migration
`0058`.

`deals:read` permits summary access while the separate `data:export` grant controls downloads.
Every report/export read is protected and audited; exports intentionally omit raw records,
licensed/private remarks, document text, legal-party identifiers, credentials, and destination
references. CSV cells are always quoted and potentially executable spreadsheet prefixes are
neutralized.

## Epic 18 Observability, Backup, and Disaster Recovery

```mermaid
flowchart LR
  A["API and workers"] --> M["Bounded Prometheus metrics"]
  A --> T["OpenTelemetry traces + correlated JSON logs"]
  M --> P[("Prometheus")]
  P --> G["Grafana dashboards"]
  P --> L["SLO and backup alerts"]
  D[("PostgreSQL / PostGIS")] --> B["Checksum-verified logical backup"]
  B --> R["Empty-target restore drill"]
  R --> V["PostGIS, migration, and schema verification"]
  V --> C["Controlled regional cutover"]
```

Liveness indicates a running process; readiness reflects critical dependency availability and
fails closed. HTTP metrics use route templates, methods, and status classes only, preventing
tenant, property, request, or raw URL cardinality. Histograms retain fixed bucket counters rather
than individual observations. Production metrics require a separate bearer credential and
network isolation. Trace IDs and span IDs correlate structured logs with OpenTelemetry spans.

Prometheus evaluates 99.9% API availability, one-second p95 latency, worker readiness, and backup
freshness objectives. PostgreSQL recovery targets a 15-minute RPO through managed continuous WAL
archiving and a 60-minute regional RTO. Logical backups are written with restrictive permissions,
validated with `pg_restore --list`, and protected by SHA-256 checksums. Restore tooling refuses
populated targets and requires an explicit operator guard. Monthly drills rebuild an isolated
database and verify PostGIS, migration metadata, core tables, and application smoke workflows
before any traffic cutover.

## Epic 19 Security, Compliance, and Production Hardening

```mermaid
flowchart LR
  I["Managed gateway / WAF"] --> Q["Distributed quotas"]
  Q --> A["Hardened private API"]
  A --> L["Bounded process limiter"]
  A --> O["OIDC + RBAC + audit"]
  A --> D[("TLS PostgreSQL + forced RLS")]
  W["Non-root read-only workers"] --> D
  C["Least-privilege CI"] --> S["CycloneDX SBOM + audit"]
  S --> R["Immutable release artifact"]
  E["Threat, compliance, incident runbooks"] --> O
```

Production configuration fails closed unless OIDC, explicit HTTPS CORS origins, database TLS,
protected metrics, and TLS OTLP export when enabled are configured. Recognizable placeholder
diagnostic and cursor secrets are rejected. A bounded fixed-window limiter protects each API
process and emits standard quota/retry headers; ingress-level distributed quotas remain the
authoritative cross-replica control.

Runtime workers are non-root, read-only, capability-free, process bounded, and use only ephemeral
scratch space. CI has read-only repository permissions, installs the lockfile, emits a CycloneDX
SBOM, verifies non-root images, and runs the dependency audit. Backup/database dumps and generated
SBOMs are excluded from source and container contexts.

The threat model treats tenant workflows, licensed sources, owner/legal information, credentials,
model artifacts, decisions, audits, and backups as protected assets. Compliance policy requires
approved legal basis and source terms, data minimization, export controls, privacy-request
verification, legal-hold awareness, quarterly access review, and prohibition of discriminatory or
harassing use. Incident response preserves audit/trace evidence, uses narrow reversible
containment, requires controlled restoration, and assigns counsel review for notifications.

## Epic 20 AWS Cloud Deployment

```mermaid
flowchart LR
  U["Investor browser"] --> C["CloudFront + global WAF"]
  C --> S[("Private versioned S3")]
  U --> A["Route53 + regional WAF + TLS ALB"]
  A --> E["Private multi-AZ ECS API"]
  E --> D[("RDS PostgreSQL / PostGIS")]
  E --> R[("Encrypted Redis")]
  W["Autoscaled workers"] --> Q[("Amazon MQ RabbitMQ")]
  W --> D
  X["Search indexers"] --> O[("IAM-signed OpenSearch")]
  B["AWS Backup"] --> V[("Locked cross-region vault")]
  G["OIDC release workflow"] --> M["Migration task before activation"]
```

Terraform separates public edge, private runtime, and isolated data subnets across two availability
zones. Runtime services use ARM64 Fargate tasks with non-root users, read-only filesystems,
capabilities removed, private networking, digest-pinned images, deployment circuit breakers, and
minimum two-replica capacity. API and search tasks receive only the task-role authority needed for
IAM-signed OpenSearch; worker and migration tasks use a restricted role.

The first approved deployment creates managed infrastructure with all services at zero. Operators
then populate endpoint-dependent secrets before a second approved run executes the migration task
and activates services. Exact-commit CI, environment approval, immutable image digests, ECR high/
critical scan clearance, stable ECS services, and API/web smoke tests are mandatory release gates.
RDS keeps 35-day point-in-time recovery, and daily recovery points are copied to a locked
customer-key-encrypted vault in a second region.

An activated staging deployment emits immutable evidence for its exact SHA. The protected staging
workflow derives endpoints from that evidence, assumes a staging-only read role, verifies private
encrypted managed-service posture and edge WAFs, applies authenticated 99.9% availability and
one-second p95 thresholds, runs a passive web security baseline, and retains all reports for 90
days. Independent penetration, isolated recovery, queue/search throughput, accessibility, and
investor acceptance remain explicit human launch gates.
