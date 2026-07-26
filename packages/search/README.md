# Search and Caching

`@eagleeye/search` projects globally readable canonical property intelligence from PostgreSQL into
OpenSearch and caches authenticated API results in Redis.

## Guarantees

- PostgreSQL is authoritative. Triggers coalesce changes into `property_search_outbox`.
- Claims are bounded, skip locked, database-clock leased, and fenced by generation.
- OpenSearch documents use a strict versioned mapping and external generations.
- Archival and physical deletion produce tombstones.
- Discovery uses bounded filters and signed `search_after` cursors, never deep offsets.
- Cluster reads return geotile aggregates, not unbounded raw points.
- Cache keys are tenant-scoped and query-hashed. Epoch invalidation avoids key scans.
- Redis failure is fail-open with short TTLs; OpenSearch failure is a sanitized `503`.

## Restricted Login

Migration `0050` creates the non-login `eagleeye_search_indexer` role. The deployment principal
control task creates or updates the separate login named in `SEARCH_DATABASE_URL`, grants only
`eagleeye_search_indexer`, verifies unsafe attributes and database ownership are absent, and
authenticates through the restricted URL before ECS service activation.

The worker refuses table owners, superusers, `BYPASSRLS` roles, non-inheriting roles, and logins
without membership.

Mapping upgrades and index-loss recovery use a separate login that inherits
`eagleeye_search_operator`. After building the replacement index, enqueue a bounded full replay:

```bash
REINDEX_DATABASE_URL=postgres://eagleeye_search_operator:secret@localhost:5432/eagleeye \
npm run reindex --workspace @eagleeye/search-worker
```

The command only enqueues projections; the normal indexer drains them with generation fencing.

## Live Verification

```bash
RUN_SEARCH_INTEGRATION=1 \
DATABASE_URL=postgres://eagleeye:eagleeye@localhost:5432/eagleeye \
OPENSEARCH_URL=http://localhost:9200 \
REDIS_URL=redis://localhost:6379 \
npm run test:live --workspace @eagleeye/search
```
