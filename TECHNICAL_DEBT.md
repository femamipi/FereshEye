# Technical Debt

This document tracks shortcuts, future improvements, unresolved issues, and cleanup work discovered during implementation.

## Active Debt

- The release-readiness Trivy IaC scan reports one critical and five high findings: unrestricted
  runtime egress, broad deployment-role S3 actions, SSE-S3 on state/web buckets, AWS-managed SNS
  encryption, and the intentionally public API ALB. Security must require remediation or record
  scoped, expiring exceptions before staging approval; do not suppress these findings silently.
- The MapLibre production chunk is 1.03 MB minified and 273 KB gzip. It is dynamically isolated
  and immutable-cacheable, but route-level map loading and bundle-budget enforcement should be
  measured against real investor devices in staging.
- ECS runtime egress currently traverses private NAT with unrestricted destination IPs because
  approved public-record providers and OIDC endpoints are dynamic. Introduce DNS-aware egress
  policy or a controlled outbound proxy after the approved source inventory is finalized.

## Future Improvements

- Add typed test coverage for frontend test setup if custom matchers are reintroduced.
- Add real OpenTelemetry exporter configuration during the observability epic.
- Add identity-provider provisioning automation, key-rotation operations, and secrets-manager-backed service credential issuance during production hardening.
- Add distributed authentication rate limiting and revocation caching when the shared cache and API gateway capabilities are introduced.
- Partition high-volume audit storage and run sustained concurrency/capacity tests during the observability and production performance epics.
- Add OpenAPI generation and compatibility checks when the external API publication workflow is introduced.
- Load-test protected read auditing and partition audit storage during the observability and production performance epics.
- Add production-scale fixtures and automated `EXPLAIN (ANALYZE, BUFFERS)` regression thresholds
  for owner portfolio and property snapshot reads during the performance epic.
- Add dedicated licensed-record access events and entitlement administration workflows during the
  compliance and production-hardening epics.
- Consolidate the bounded distress and legal projections into fewer database round trips after
  production telemetry identifies whether network latency warrants the added SQL complexity.
- Calibrate weighted entity-resolution thresholds and feature weights from adjudicated production
  review pairs once representative Louisiana and California labels exist.
- Add county-specific APN formatting rules and a complete USPS secondary-unit, suffix, and
  post-direction corpus after licensed Louisiana and California source samples are available.
- Add reviewer assignment, adjudication APIs, and an operator UI in Epic 15; Epic 7 provides the
  durable pending-review data contract.
- Add production-cardinality `EXPLAIN (ANALYZE, BUFFERS)` and throughput regression thresholds for
  candidate blocking and normalization paging during the production performance epic.
- Evaluate hash partitioning and retention tiers for `source_record_deduplication` using production
  cardinality and duplicate-rate telemetry during the scaling epic.
- Add streaming JSON parsers for providers that cannot keep responses below the configured bounded
  response ceiling.
- Define telemetry-backed partitioning and archival thresholds for long-lived orchestration jobs,
  attempts, replay audits, and retained dead-letter evidence during the observability epic.
- Add automated container-level dependency chaos scenarios for RabbitMQ and PostgreSQL to the
  production deployment pipeline; Epic 6 currently covers the state machines in automated tests
  and verifies RabbitMQ process failure with a local image smoke test.
- Calibrate flood, hazard, environmental, and crime severity weights against licensed Louisiana
  and California loss/outcome datasets when representative labels become available.
- Add production-cardinality spatial fixtures and automated `EXPLAIN (ANALYZE, BUFFERS)` thresholds
  for viewport, polygon assignment, proximity, and county percentile queries.
- Add object-store adapters, distributed artifact caching, and domain-specific conformal/quantile
  calibration as the valuation, vision, and risk model epics introduce their production artifacts.
- Add automated drift-window computation and deployment rollback policies in the observability and
  production-hardening epics; Epic 10 provides durable metric and deployment records.
- Calibrate comparable half-lives, adjustment rates, minimum evidence counts, and confidence
  mapping by property type and Louisiana/California market once representative adjudicated sales,
  rents, renovations, and realized returns are available.
- Add production-cardinality `EXPLAIN (ANALYZE, BUFFERS)` thresholds for PostGIS comparable
  retrieval and county/type/date candidate plans during the production performance epic.
- Train and calibrate category-specific vision models only after licensed, property-disjoint
  Louisiana/California photo, inspection, scope, and realized-cost datasets meet the documented
  coverage and adjudication requirements.
- Add sandboxed image decoding, malware scanning, object-store streaming, and GPU inference
  adapters in production deployment; Epic 12 defines and verifies the adapter trust boundary.

## Resolved Debt

- Resolved managed OpenSearch authentication with AWS task credentials and SigV4 request signing.
- Resolved manual cloud provisioning with version-locked Terraform, remote state protection,
  immutable artifacts, migration-before-activation, autoscaling, alarms, and rollback controls.

- Resolved unbounded/unverified image inference inputs with byte, dimension, MIME-signature, and
  SHA-256 controls plus strict bounded output schemas.
- Resolved sparse-photo zero-cost bias and duplicate multi-view repairs with unseen-scope reserves,
  scope deduplication, quality/coverage confidence, and mandatory high-risk review.

- Resolved ad hoc valuation math with deterministic comparable adjustment, ARV, rent, flip,
  rental-return, offer, confidence, sensitivity, and durable evidence contracts.
- Resolved unverifiable estimate lineage and cross-property source references with atomic
  idempotent persistence and source-to-property integrity checks.

- Resolved training-serving feature ambiguity with immutable manifests, canonical feature hashes,
  pinned model/feature versions, and verified artifact metadata.
- Resolved unsafe executable model deserialization by defining a bounded JSON-only baseline runtime
  with size and SHA-256 verification.
- Resolved ungoverned model promotion and prediction retries with immutable evaluation gates,
  separated capabilities, idempotency keys, leases, generations, and retry budgets.
- Resolved bounded property discovery with signed query-bound cursors, strict OpenSearch
  projections, and tenant-scoped Redis result caching.
- Resolved wider map delivery with bounded geotile clusters rather than exposing unbounded raw
  property points.
- Resolved GIS derived-data entitlement gaps by retaining crime contributor lineage and enforcing
  source-aware forced RLS on source and derived tables.
- Resolved stale spatial intelligence after GIS reference-layer changes with durable state/county
  invalidation scopes.
- Resolved unfenced spatial lease takeover with monotonically increasing generations and
  transaction-scoped stage fencing.
- Resolved zero-incident crime scoring, stale county percentile cohorts, wall-clock school replay,
  untyped spatial response records, and overly broad map viewports from the Epic 8 review.
- Resolved missing CI workflow from Epic 1 review.
- Resolved missing lockfile from Epic 1 review.
- Resolved unrestricted CORS from Epic 1 review.
- Resolved unsafe default OpenTelemetry startup from Epic 1 review.
- Resolved vulnerable dependency chain from Epic 1 review.
- Resolved callable legacy identity resolution and permissive null-tenant audit access found during the Epic 3 review.
- Resolved authentication infrastructure failures being classified as invalid credentials.
- Resolved missing database statement timeout and incomplete credential-field log redaction.
- Resolved fail-open runtime database-role configuration from the independent Epic 3 review.
- Resolved incomplete audit outcomes and cross-tenant actor references from the independent Epic 3 review.
- Resolved protected-response caching, request-ID validation, and proxy-trust findings from the independent Epic 3 review.
- Resolved non-atomic mutation success auditing with a shared tenant transaction runner.
- Resolved spatial columns lagging patched latitude/longitude values.
- Resolved tenant runtime mutation access to global property scores.
- Resolved inconsistent property state, county, and state-code combinations.
- Resolved archived properties and tenant-specific risk/score data leaking into the global current
  property snapshot.
- Resolved cross-tenant mutation of globally readable canonical properties through tenant
  stewardship and forced property RLS.
- Resolved licensed-source visibility being inferred from source flags without tenant
  entitlements.
- Resolved sensitive broad runtime table grants with column-level projections.
- Resolved cacheable `/v1` investment data and error responses.
- Resolved unbounded owner portfolio reads and missing current-owner/risk-factor indexes.
- Resolved PostgreSQL integrity conflicts being reported as internal server errors.
- Resolved incomplete property/image coordinate integrity and parcel/county mismatch enforcement.
- Resolved successful create audits omitting generated resource identifiers.
- Resolved failed acquisition pages being under-counted after their records had already been
  fetched.
- Resolved ArcGIS URLs without a trailing slash discarding the configured layer path during
  standards-compliant relative URL resolution.
- Resolved network timeouts expiring during valid rate-limit waits.
- Resolved per-process provider limits with database-coordinated cross-worker reservations.
- Resolved loss of source observation, metadata, and license provenance.
- Resolved row-at-a-time raw persistence with set-based page operations.
- Resolved raw immutability blocking downstream processing-state transitions.
- Resolved telemetry callbacks changing successful acquisition outcomes.
- Resolved nested/query secret persistence, replayable cursor URLs, and broad control-plane update
  grants.
- Resolved collision-prone non-scalar source keys and locale-sensitive hash ordering.
- Resolved duplicate observations being reported as canonical updates.
- Resolved missing durable queue delivery, scheduled polling windows, retry budgets, dead-letter
  replay, and abandoned-job recovery with the Epic 6 orchestration control plane.
- Resolved missing container build validation by adding the production worker image to CI.
- Resolved unsupervised RabbitMQ lifecycle failures and ignored mandatory message returns.
- Resolved unbounded missing-delivery recovery with visibility-delayed attempts and terminal
  dead-lettering.
- Resolved application-clock lease decisions and row-at-a-time scheduler/recovery processing.
- Resolved caller-supplied replay attribution and ingestion-role replay authority with a dedicated
  operator role and database-session attribution.
- Resolved unbounded outbox relay concurrency and missing published-event retention controls.
- Resolved missing versioned source normalization and county-scoped canonical entity resolution.
- Resolved ambiguous property matches being auto-merged by adding a durable human-review path.
- Resolved broad worker access to raw payloads and canonical property writes with bounded,
  role-checked security-definer functions.
- Resolved unnecessary ingestion-role reads of canonical source links and human-review evidence.
- Resolved unindexed job-scoped raw-record normalization paging.
- Resolved database persistence failures being quarantined as bad records instead of entering
  durable orchestration retry handling.
- Resolved concurrent canonical-property creation, stale owner/physical state, untrusted
  persistence lineage, invalid-profile quarantine, page-level lease gaps, and record-at-a-time
  normalization database calls in migration `0041` and the Epic 7 review correction.
- Resolved missing canonical coordinate provenance, stale spatial assignments, and unbounded GIS
  execution with migrations `0042` through `0048` and the lease-aware spatial runner.
- Resolved invalid newest source coordinates masking older valid evidence during the Epic 8 review.
- Resolved broad county crime percentile joins by denormalizing and indexing the county cohort key.

## Debt Item Template

```text
Date:
Related Task:
Category:
Description:
Impact:
Recommended Resolution:
Status:
```
