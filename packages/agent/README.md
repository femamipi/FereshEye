# Autonomous Acquisition Agent

`@eagleeye/agent` is the durable post-enrichment coordinator for each approved acquisition cycle.
The existing scheduler runs continuously; this package discovers only canonical properties
affected by the completed ingestion job and creates tenant/profile-specific work for active
default scoring profiles.

Each work item executes in this fixed order: ARV, renovation, rental, returns, competition, market
trend, risk, score, and rank. The production adapter resolves the immutable outputs written by the
corresponding engines. Missing legally usable evidence is recorded as `skipped` with a stable
reason code; the agent never invents a repair estimate, model prediction, or valuation. Only an
exact-profile `pursue` score meeting its confidence and review thresholds becomes an alert
candidate.

Cycle and property leases use database time and monotonically increasing generations. Claims are
bounded and use `SKIP LOCKED`; cycle and property heartbeats prevent long model workflows from
being reclaimed. Retryable stage failures propagate to the existing orchestration backoff and
dead-letter policy. Successful stage results are idempotent and hash-checked, terminal failures
retain the failed stage and sanitized code, and a lifetime 20-attempt ceiling prevents poison work
from remaining pending forever.

Migration `0056` owns cycle, tenant/property/profile work, stage audit, ranking, and alert-candidate
state. Migration `0057` materializes those candidates into idempotent tenant alerts and leads using
the exact immutable `propertyScoreId` recorded by the rank stage. Enabled external subscriptions
produce durable delivery-outbox rows. A replay returns stable persisted counts rather than creating
duplicate workflow records. Runtime access is function-only through `eagleeye_agent`; the worker
login must also retain its existing `eagleeye_ingestion` capability.

```bash
npm test --workspace @eagleeye/agent
RUN_AGENT_INTEGRATION=1 \
DATABASE_URL=postgres://eagleeye:eagleeye@localhost:5432/eagleeye \
npm run test:live --workspace @eagleeye/agent
```
