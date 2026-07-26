# GIS and Spatial Enrichment

`@eagleeye/gis` enriches canonical Louisiana and California properties with PostGIS-backed
coordinate provenance, neighborhood, school, crime, flood, hazard, and environmental context.

All coordinates use WGS84 (`EPSG:4326`). Spatial evidence must identify its method, confidence,
observation time, and immutable raw-record partition key when sourced from acquisition data.
Viewport and distance operations are bounded before reaching PostgreSQL.

## Runtime

The acquisition worker invokes spatial enrichment only after normalization succeeds. A run claims
one `spatial_enrichment_runs` lease per ingestion job, reads canonical property IDs in UUID-keyset
pages, and executes coordinate, neighborhood, school, crime, flood, hazard, and environmental
stages sequentially. Successful runs are idempotent; failed or expired runs may be reclaimed by the
durable orchestration retry path.

Every acquired run receives a monotonically increasing lease generation. Mutating functions take
that generation, validate the database-clock lease, and hold a run-scoped transaction advisory
lock. A worker from an expired generation cannot write after another worker takes over.

Reference-layer inserts, updates, and deletes create deduplicated state/county invalidations.
The next run for that source includes both properties directly changed by the ingestion job and
existing properties affected by pending invalidations. Successful completion resolves the claimed
invalidations; failed runs retain them for retry.

Set `GIS_BATCH_SIZE` between `1` and `1000` and `GIS_LEASE_SECONDS` between `30` and `3600`.
Production tuning should keep the batch small enough for one page to finish well within a lease.
Lease heartbeats run every one-third of the configured lease.

## Recovery

- A concurrent worker that encounters an active lease fails the delivery so orchestration retries.
- A worker that finds a completed run returns `already_succeeded` without recomputing.
- Stage failures mark the spatial run `failed`, retain counters and a sanitized error type, and
  rethrow the original error for the existing retry/dead-letter policy.
- Expired leases are reclaimed by the next delivery. Every stage reconciles or upserts its output,
  so replay cannot duplicate canonical assignments.
- School, crime, flood, hazard, and environmental calculations use the run's explicit as-of date.
- GIS source and derived tables enforce source entitlements with forced RLS. Derived crime
  statistics retain all contributing source identifiers; attendance-zone assignments require
  access to both the school and the zone.
- Operators should inspect `spatial_enrichment_runs.error_summary`, the worker request/job logs, and
  Postgres query latency before replaying dead-lettered work.

## Read API

`GET /v1/properties/:propertyId/spatial-context` returns entitlement-filtered spatial intelligence.
`GET /v1/map/properties` returns point-only GeoJSON with keyset pagination and a maximum
one-degree span and area. Both routes require `properties:read`, emit audit records, and disable
response caching.
