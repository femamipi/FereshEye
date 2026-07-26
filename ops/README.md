# Production Operations

## Service objectives

- Core API availability: 99.9% per rolling 30 days.
- Core API latency: 95% of requests below one second, excluding streaming exports.
- Durable worker readiness: 99.5%; queued work must remain replayable during outages.
- PostgreSQL recovery point objective: 15 minutes with managed continuous WAL archiving.
- PostgreSQL recovery time objective: 60 minutes for a regional restore and application cutover.

Prometheus rules in `monitoring/alert-rules.yml` consume only bounded labels. `/metrics` is protected
by `METRICS_BEARER_TOKEN` in production and must be reachable only from the monitoring network.
Grafana provisioning contains no credentials; inject its admin secret and Prometheus bearer token
through the deployment secret manager.
Publish `BACKUP_METRICS_FILE` through a node-exporter textfile collector. The stale-backup alert
also fires when that metric is absent, so a failed exporter cannot make backups appear healthy.

## Backup policy

Production uses encrypted managed PostgreSQL snapshots every 24 hours, continuous point-in-time
recovery with at least 35 days retention, cross-region copies, and object-lock retention. The
portable scripts are for independently verifiable logical backups and recovery drills:

```bash
DATABASE_URL=... BACKUP_DIRECTORY=/secure/backups ./ops/backup/backup-postgres.sh
BACKUP_FILE=/secure/backups/eagleeye-...dump \
RESTORE_DATABASE_URL=postgres://.../isolated_restore ./ops/backup/verify-restore.sh
```

Store backup files only in encrypted, access-logged storage. Never restore over a running
production database. A scheduled isolated restore drill must run monthly and retain its checksum,
duration, migration version, row-count reconciliation, and operator approval.

## Disaster recovery

1. Declare the incident, freeze migrations and write traffic, and record the recovery timestamp.
2. Select the latest cross-region recovery point before the corruption or outage.
3. Restore into an isolated database and run checksum, PostGIS, migration, tenant/RLS, and sampled
   row-count checks.
4. Deploy the pinned application release against the isolated database with outbound delivery
   disabled. Rebuild OpenSearch from PostgreSQL and advance Redis epochs.
5. Run authentication, acquisition, search, scoring, workflow, and export smoke tests.
6. Obtain incident-commander and data-owner approval, switch traffic, then re-enable workers.
7. Monitor error rate, queue depth, replication, and data freshness for at least one hour.
8. Preserve evidence and complete a blameless review. Never overwrite the failed region until the
   recovery is accepted.
