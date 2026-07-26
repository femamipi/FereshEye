# Rollback Plan

## Authority and Principles

The Incident Commander authorizes rollback. The Database Owner separately authorizes any database
recovery. Application rollback uses the prior immutable SHA/digests. Routine rollback never runs a
down migration and never restores over a live database.

## Rollback Triggers

Rollback immediately for:

- cross-tenant access, privilege escalation, secret disclosure, or prohibited data exposure;
- data corruption, duplicate acquisition actions, audit loss, or unsafe financial recommendations;
- sustained availability below 99.9% or authenticated p95 above 1 second after the agreed
  stabilization period;
- failed migration, non-idempotent migration behavior, or schema incompatibility;
- inability to authenticate, search, score, process queues, or complete critical investor flows;
- critical alarm, exhausted capacity, uncontrolled cost, or failed rollback health checks.

Pause cohort expansion and investigate for lesser signals. Do not wait for a second symptom when
security or integrity is at risk.

## Preparation

```bash
export FAILED_SHA='<failed-40-character-sha>'
export ROLLBACK_SHA='<previous-approved-40-character-sha>'
export AWS_REGION='<production-region>'
export EVIDENCE_DIR="$PWD/evidence/rollback-$FAILED_SHA"
mkdir -p "$EVIDENCE_DIR"

gh run list --workflow CI --commit "$ROLLBACK_SHA" \
  --json databaseId,conclusion,headSha,url
```

Pass before use: rollback SHA previously passed CI and production/staging acceptance, its image
digests still exist in ECR, and it is compatible with the current schema.

## Application Rollback

**Human approval required:** Incident Commander declares rollback; Release Manager confirms the
rollback SHA; Database Owner confirms schema compatibility.

```bash
gh workflow run deploy.yml --ref "$ROLLBACK_SHA" \
  -f environment=production -f confirm=DEPLOY
gh run list --workflow Deploy --commit "$ROLLBACK_SHA" \
  --json databaseId,status,conclusion,displayTitle,url
gh run watch '<rollback-run-id>' --exit-status
```

The workflow redeploys prior immutable service images and republishes prior web assets. ECS circuit
breakers may automatically reject an unhealthy task rollout, but that does not replace incident
command.

After deployment:

```bash
curl --fail --silent --show-error "$API_BASE_URL/health/live"
curl --fail --silent --show-error "$API_BASE_URL/health/ready"
curl --fail --silent --show-error "$WEB_BASE_URL/" > /dev/null
aws ecs describe-services --region "$AWS_REGION" \
  --cluster "$ECS_CLUSTER" --services api worker search-worker \
  > "$EVIDENCE_DIR/ecs-after-rollback.json"
```

Pass: all services are stable at desired count, smoke/UAT critical paths work, no rollback-trigger
signal remains, and logs/audits identify the rollback.

## Migration or Principal Failure Before Activation

1. Keep service activation disabled.
2. Capture migration/principal task ARNs, exit codes, redacted logs, migration ledger, and database
   events.
3. Do not rerun blindly.
4. If the migration or principal transaction rolled back cleanly, correct forward and rehearse in
   staging. The previous ECS services remain on their prior task definitions because service apply
   has not started.
5. If partial external effects or corruption exist, escalate to the data-recovery procedure.

Runtime credential rotation must use a new login name. Do not replace an existing login password
inside a deployment: prior tasks need that identity if activation fails. Retire the previous login
only after the new services pass health checks and the rollback window closes.

**Human approval required:** Database Owner approves every corrective migration or reviewed down
procedure.

## Data Recovery

Use only for confirmed corruption/loss when application rollback cannot restore integrity.

1. Incident Commander declares a data incident and freezes writes, workers, replay, reindex, and
   exports.
2. Record the last known-good timestamp and required RPO.
3. Select the latest valid point before corruption from PITR or the DR vault.
4. Restore to a new isolated database; never overwrite the current instance.
5. Run checksum, PostGIS, migration, foreign-key, row-control, tenant-isolation, audit, workflow,
   search-rebuild, and application smoke checks.
6. Produce a reviewed cutover plan for secrets/endpoints and DNS.
7. Obtain Security, Database Owner, Incident Commander, Operations, and Product approval.
8. Cut over, retain the old database read-only for forensics, and monitor through the recovery
   window.

Restore commands and objective RPO/RTO checks are in `STAGING_VALIDATION_RUNBOOK.md`.

## Rollback Failure

If prior application images fail with the current schema:

- hold traffic at WAF/edge as directed by the Incident Commander;
- keep data services intact;
- deploy a reviewed forward compatibility fix through CI;
- use data recovery only for confirmed data damage;
- communicate status at the incident cadence and preserve all evidence.

## Evidence and Closeout

Record trigger, detection time, decision time, approvers, failed/rollback SHAs and digests,
Terraform plans, migration state, commands, logs, smoke results, customer impact, RPO/RTO,
timeline, root cause, and follow-up owners. Reopen launch only after Security, Operations,
Database, Product, and Release approve.
