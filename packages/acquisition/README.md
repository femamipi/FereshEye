# Acquisition Package

`@eagleeye/acquisition` implements Epic 5 source acquisition. It discovers records only from
enabled, compliance-approved sources and writes immutable raw records with provenance,
cross-run deduplication, and versioned checkpoints.

Supported connector protocols:

- ArcGIS Feature Service JSON for assessor, parcel, GIS, and other public records
- Socrata JSON for approved government open-data datasets
- Licensed cursor-based JSON feeds using injected secret-manager credentials

The package intentionally does not schedule runs, consume queues, retry failed jobs, or normalize
raw records. Those responsibilities belong to Epics 6 and 7.

## Security Contract

- Source base URLs must use HTTPS and remain on the approved origin.
- Base URLs cannot contain credentials, query parameters, or fragments. Licensed cursor parameters
  are redacted from persisted source URIs.
- ArcGIS Feature Service base URLs must identify the layer directory and end with `/`; requests
  resolve its `query` child endpoint without discarding the layer path.
- Redirects, oversized responses, invalid UTF-8/JSON, and inline secrets are rejected.
- Licensed credentials are resolved at request time and are never persisted in configuration,
  source records, metrics, or error summaries.
- Connector registries require `PostgresSourceRateLimitCoordinator`; its security-definer database
  reservation enforces the approved source rate across processes and worker instances.
- Runtime connections must inherit `eagleeye_ingestion` and pass
  `assertSafeIngestionDatabaseRole`.
- The ingestion role can insert raw records but cannot update or delete evidence. Downstream
  processing metadata may change without changing payload, identity, provenance, or license terms.
- Job counters distinguish records fetched from records atomically persisted; a failed page is
  counted as failed without advancing its checkpoint.
- Page persistence uses one set-based deduplication/raw-insert statement plus one optimistic
  checkpoint statement, independent of page record count.

## Persistence Contract

Each new raw record preserves provider observation time, source URI, connector metadata, and the
license snapshot that applied when the record was collected. Content identity uses locale-neutral
canonical JSON and scalar provider keys. Repeated content increments `records_duplicate`; it is not
misreported as a canonical record update.

Rate-limit admission happens before the per-request network timeout begins. Queue wait, scheduling,
retry, dead-letter handling, and abandoned-job recovery remain Epic 6 responsibilities.

## Verification

```bash
npm run test --workspace @eagleeye/acquisition
npm run lint --workspace @eagleeye/acquisition
npm run typecheck --workspace @eagleeye/acquisition
npm run build --workspace @eagleeye/acquisition
RUN_DB_INTEGRATION=1 DATABASE_URL=postgres://eagleeye:eagleeye@localhost:5432/eagleeye \
  npm run test:live --workspace @eagleeye/acquisition
```
