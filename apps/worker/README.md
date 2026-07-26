# Acquisition Worker

The worker is the durable Epic 6 runtime for approved-source polling. Every replica can run the
scheduler, transactional outbox relay, RabbitMQ consumer, and recovery loops. PostgreSQL
`FOR UPDATE SKIP LOCKED` claims, leases, unique schedule occurrences, immutable attempt history,
and idempotent raw-record persistence make this safe to scale horizontally.

After raw acquisition succeeds, the same leased orchestration attempt runs Epic 7 normalization.
Versioned source profiles map provider payloads into strict property records. Candidate searches
are county-blocked and page-batched; exact parcel/address matches are preferred, weighted ambiguity
is quarantined for review, and every accepted field retains its raw-record lineage. Normalization
uses a continuously renewed database-clock lease. Concurrent workers serialize canonical identity
creation, and missing or invalid source profiles fail the delivery into durable retry handling.
Malformed provider records remain isolated as partial source-data outcomes.

After spatial enrichment, migration `0056` discovers tenant/property/default-profile work and
runs the autonomous intelligence sequence. Every available ARV, renovation, rental, return,
competition, trend, risk, and exact-profile score artifact is recorded in order; unavailable
evidence is explicit rather than synthesized. Qualified ranks enter a durable alert outbox for
Epic 15. Agent batches, concurrency, and database-clock leases are bounded by
`AGENT_BATCH_SIZE`, `AGENT_CONCURRENCY`, and `AGENT_LEASE_SECONDS`.

## Runtime

```bash
npm run build --workspace @eagleeye/worker
DATABASE_URL="$WORKER_DATABASE_URL" \
QUEUE_URL="amqp://eagleeye:eagleeye@localhost:5672" \
node apps/worker/dist/index.js
```

The database login must inherit `eagleeye_ingestion` and `eagleeye_agent`, have no destructive protected-table
privileges, and must not directly or indirectly own protected tables, create roles/databases, be a
superuser, or bypass RLS. Startup fails closed when this invariant is not met. Production requires
PostgreSQL TLS (`sslmode=require`, `verify-ca`, or `verify-full`) and AMQPS.

Health endpoints:

- `GET /health/live`: process liveness.
- `GET /health/ready`: ready only while the database and RabbitMQ dependencies are usable. An
  unexpected pool, connection, or channel failure makes the process unready and exits nonzero
  after bounded draining so the deployment orchestrator can restart it.

## Source Credentials

Database source configuration stores references only:

- `env:EAGLEEYE_SOURCE_MLS` resolves a bearer token.
- `env-header:EAGLEEYE_SOURCE_VENDOR:x-api-key` resolves an approved `x-*` header.

Inject matching environment values from the deployment secret manager. Arbitrary environment
names, newline-bearing values, inline credentials, and credential-bearing source URLs are
rejected.

## Scheduling And Recovery

Only enabled schedules joined to approved, enabled source configurations emit work. Polling
windows are half-open (`[start, end)`), use the configured overlap, skip streams with active work,
and advance their watermark only after successful completion.

Schedule windows and lease expiration use PostgreSQL time, avoiding host-clock skew across
replicas. Retryable failures use per-schedule bounded exponential backoff with jitter. Retry and dead-letter
events commit through `orchestration_outbox` before broker acknowledgement. Expired worker leases
finalize orphan ingestion rows, preserve the abandoned attempt, and create a retry or dead-letter
event. Stale outbox leases return to pending. Missing deliveries are retried only after the
configured visibility timeout and dead-letter after three broker-delivery recoveries instead of
creating an event every recovery cycle. Published outbox rows are deleted in bounded batches after
`OUTBOX_RETENTION_DAYS`.

Replay a reviewed dead letter:

```bash
REPLAY_DATABASE_URL="$REPLAY_DATABASE_URL" \
npm run replay --workspace @eagleeye/worker -- \
  <job-uuid> <additional-attempts> <reason-at-least-10-characters>
```

Replay requires a dedicated login that inherits only `eagleeye_orchestration_operator`. The
security-definer database function derives the audit actor from the authenticated database session;
the command cannot assert an arbitrary identity. Replay accepts only a terminal dead letter,
preserves all attempts, records actor and reason in `orchestration_job_replays`, prevents the audit
row from being deleted with its job, and caps the lifetime attempt budget at 20.

## Operations

Scale replicas according to provider quotas and database capacity. Scheduler and expired-lease
recovery batches use set-based SQL with `SKIP LOCKED`; outbox publishing uses bounded concurrency.
Keep aggregate worker pool
limits below the PostgreSQL connection budget. Prefetch bounds concurrent deliveries per replica;
provider requests are independently rate-limited through PostgreSQL across all replicas.

On `SIGTERM` or `SIGINT`, the worker marks readiness false, stops control loops, cancels new queue
deliveries, drains active deliveries, and then closes RabbitMQ, PostgreSQL, and health listeners.
Set the platform termination grace period longer than the maximum approved source run; Compose
uses ten minutes.

RabbitMQ publisher confirms are accepted only when the mandatory message was routable. Confirms
have a bounded timeout. Broker connection or channel closure causes fail-fast shutdown rather than
leaving a falsely ready process without a consumer.
