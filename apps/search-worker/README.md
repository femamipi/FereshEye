# Search Indexer

The search indexer drains the durable property projection outbox into OpenSearch and advances the
Redis cache epoch after acknowledged writes. It is independent of acquisition delivery, so search
outages do not delay source ingestion or canonical persistence.

Required configuration is documented in `.env.example`. Production requires TLS for PostgreSQL,
OpenSearch, and Redis.

- `GET /health/live`: process liveness.
- `GET /health/ready`: dependency readiness.

Run locally after migrations and restricted-login provisioning:

```bash
DATABASE_URL="$SEARCH_DATABASE_URL" \
OPENSEARCH_URL=http://localhost:9200 \
REDIS_URL=redis://localhost:6379 \
SEARCH_WORKER_ID=local-search-worker-1 \
node apps/search-worker/dist/index.js
```

Or use `docker compose --profile search-runtime up --build`.
