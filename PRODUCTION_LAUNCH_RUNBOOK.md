# Production Launch Runbook

## Status and Rules

Task 192 is **blocked** and this runbook does not authorize production. Do not execute production
commands until Task 191 is accepted for the exact release SHA and every approval below is recorded.

The Release Manager owns the timeline. The Incident Commander alone can order rollback or data
recovery. Two operators must attend all deployment and migration steps.

## Required Human Approvals

- **Product:** scope, supported workflows, UAT, business timing, and operating budget.
- **Security:** threat model, IaC dispositions, SBOM/image findings, penetration report, IAM, WAF,
  secret rotation, and incident contacts.
- **Legal/Data Licensing:** every enabled source, redistribution terms, privacy, outreach, and
  prohibited-use controls.
- **Data/ML:** model versions, model cards, calibration, confidence/escalation thresholds, drift
  baselines, and rollback versions.
- **Database Owner:** backup freshness, migration plan, compatibility, and recovery drill.
- **Operations:** RPO/RTO, on-call coverage, dashboards, alarms, paging, capacity, and rollback.
- **Release Manager:** exact SHA/digests, change window, evidence completeness, and final go/no-go.

Any missing approval is an automatic no-go.

## Pre-Launch Checklist

- [ ] Task 191 evidence is accepted for the exact 40-character release SHA.
- [ ] CI and staging deployment/validation workflows succeeded for that SHA.
- [ ] All high/critical findings are fixed or covered by signed, unexpired exceptions.
- [ ] No unresolved severity-1/2 defect; lower defects have owners and accepted impact.
- [ ] UAT, accessibility, browser/mobile, legal/source, and model approvals are signed.
- [ ] Production environment requires independent reviewers and disallows self-approval.
- [ ] Release and rollback SHAs plus image digests are recorded.
- [ ] Change freeze, launch bridge, incident channel, on-call roster, and vendor contacts are live.
- [ ] Service quotas, budgets, certificates, DNS TTLs, and maintenance conflicts are checked.
- [ ] Prior release remains available by immutable digest.
- [ ] No unrelated Terraform change appears in the reviewed plan.

## Secrets and Configuration Checklist

- [ ] `AWS_DEPLOY_ROLE_ARN` trusts only the intended repository, workflow, ref, and production
      environment through GitHub OIDC.
- [ ] `AWS_VALIDATION_ROLE_ARN` is read-only and cannot deploy or read secret values.
- [ ] API, worker, search-worker, and migration database URLs use distinct restricted roles,
      `sslmode=verify-full`, and production hostnames.
- [ ] Queue URL uses AMQPS and dedicated worker credentials.
- [ ] Redis uses TLS and a random token of at least 32 characters.
- [ ] Search cursor and metrics tokens are random, at least 32 characters, and independently
      rotatable.
- [ ] OIDC issuer, JWKS, audience, authorization/token URLs, client ID, PKCE, redirect, and logout
      URIs match production exactly.
- [ ] CORS contains only the explicit HTTPS production web origin.
- [ ] API/web certificates are valid through the launch horizon and certificate alarms exist.
- [ ] Source/API credentials have least privilege, licensing approval, quota owners, and rotation
      dates.
- [ ] Secret values never appear in Terraform state, GitHub variables, logs, evidence, or shell
      history.
- [ ] Break-glass credentials are sealed, tested, monitored, and require incident authorization.

## Database Backup and Migration Checklist

- [ ] RDS is private, encrypted, Multi-AZ, deletion-protected, and has 35-day PITR.
- [ ] Latest primary backup and cross-region copy are `COMPLETED`.
- [ ] Backup age satisfies the 15-minute RPO at the migration start.
- [ ] The isolated restore drill for this release met 60-minute RTO and integrity checks.
- [ ] Migration image digest equals the staged and approved digest.
- [ ] Migrations 0001-0058 are present; checksums match source.
- [ ] Migration 0058 idempotency and rollback/reapply were validated in staging.
- [ ] Current and prior application versions are compatible with the post-migration schema.
- [ ] Destructive down migration is prohibited during routine rollback.
- [ ] Database owner explicitly approves migration start.

## Monitoring and Alert Verification

- [ ] API availability, p95, 4xx/5xx, authentication denial, and rate-limit dashboards have data.
- [ ] ECS API, worker, and search-worker desired/running counts and deployment state are visible.
- [ ] RDS CPU, connections, storage, replica/Multi-AZ events, and backup age are visible.
- [ ] Redis memory/evictions, MQ queue depth/consumer count, OpenSearch cluster/index health, worker
      lag, scoring freshness, and failed/dead-letter jobs are visible.
- [ ] WAF blocks/counts, CloudFront errors, DNS, certificates, and synthetic probes are visible.
- [ ] Audit completeness, log redaction, trace correlation, and retention are verified.
- [ ] Test alarms page the primary and backup on-call; acknowledgements are recorded.
- [ ] Alert tests are closed without suppressing production alarms.

Commands:

```bash
aws cloudwatch describe-alarms --region "$AWS_REGION" \
  --alarm-name-prefix eagleeye-production
aws sns list-subscriptions-by-topic --region "$AWS_REGION" \
  --topic-arn "$OPERATIONS_TOPIC_ARN"
aws ecs describe-services --region "$AWS_REGION" \
  --cluster "$ECS_CLUSTER" --services api worker search-worker
```

## Launch Procedure

1. Open the launch bridge and record UTC start, operators, approvers, release SHA, rollback SHA,
   and all image digests.
2. Freeze unrelated deployments, migrations, reindex, replay, exports, and source changes.
3. Confirm CI and Task 191 evidence one final time.
4. Review the production Terraform plan with a second operator.
5. Obtain final go/no-go from every required approver.

**Human approval required: final production GO from Release Manager after all domain approvals.**

Production deployment command, documented but not executed during Task 192 preparation:

```bash
export RELEASE_SHA='<approved-40-character-sha>'
gh workflow run deploy.yml --ref "$RELEASE_SHA" \
  -f environment=production -f confirm=DEPLOY
gh run list --workflow Deploy --commit "$RELEASE_SHA" \
  --json databaseId,status,conclusion,displayTitle,url
gh run watch '<production-run-id>' --exit-status
```

If this is the first production run, it creates infrastructure with services disabled. Stop,
populate endpoint-dependent secrets under dual control, verify them without disclosure, obtain a
second GO, and run the same command again for migration and activation.

6. Database owner watches the migration task and logs.
7. Operations watches ECS stabilization, API/web smoke, alarms, database, queues, search, and
   scoring freshness.
8. Enable only the internal investor cohort. Hold expansion for the agreed observation period.
9. Product approves each cohort expansion; stop on any rollback trigger.

## Post-Launch Smoke Checklist

Run with dedicated smoke identities and non-sensitive test records:

- [ ] `GET /health/live` returns 200 and `Cache-Control: no-store`.
- [ ] `GET /health/ready` returns 200 and all critical dependencies are ready.
- [ ] Web entry returns 200 with CSP, HSTS, content-type, and frame protections.
- [ ] OIDC login, refresh/session expiry, and logout work.
- [ ] Unprovisioned identity is denied; viewer cannot mutate/export/administer.
- [ ] Authorized property search works for Louisiana and California.
- [ ] Property detail/history, map clusters, alerts, acquisition summary, and explainability load.
- [ ] Authorized write creates an audit record; unauthorized write does not mutate data.
- [ ] Worker consumes an approved synthetic job exactly once; retries/dead-letter controls work.
- [ ] Search projection and cache refresh without stale cross-tenant data.
- [ ] Export is authorized and formula-safe; non-exporter is denied.
- [ ] Logs contain request/trace IDs and no tokens, credentials, raw payloads, or private remarks.
- [ ] All dashboards receive current data and no critical alarm is active.

Commands:

```bash
export API_BASE_URL='<production-api-origin>'
export WEB_BASE_URL='<production-web-origin>'
curl --fail --silent --show-error -D "$EVIDENCE_DIR/api-live.headers" \
  "$API_BASE_URL/health/live"
curl --fail --silent --show-error -D "$EVIDENCE_DIR/api-ready.headers" \
  "$API_BASE_URL/health/ready"
curl --fail --silent --show-error -D "$EVIDENCE_DIR/web.headers" \
  "$WEB_BASE_URL/" > /dev/null
```

Pass: all checks complete inside the approved smoke window, no critical/high security or integrity
signal, error/latency/capacity remain within staging-approved thresholds, and Product and
Operations sign the observation period.

## Closeout

Record deployment artifact, Terraform plan, migration task, smoke evidence, dashboards, alarm
tests, approvals, exceptions, UTC start/end, and incidents. Task 192 is complete only after the
attended launch and closeout are real; preparing this runbook does not complete it.
