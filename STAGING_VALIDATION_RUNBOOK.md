# Staging Validation Runbook

## Purpose and Gate

This runbook produces the real-world evidence required by Task 191. It does not authorize
production and does not mark Task 191 complete by itself.

Use one immutable 40-character release SHA throughout. Store all command output, JSON reports,
screenshots, timestamps, approver identities, and artifact hashes in the release evidence
package.

## Roles and Approvals

| Gate                                        | Required human                                                      |
| ------------------------------------------- | ------------------------------------------------------------------- |
| Staging infrastructure cost and account use | Cloud owner                                                         |
| Terraform plan and first apply              | Cloud owner plus second infrastructure reviewer                     |
| Secret population and rotation ownership    | Security plus Operations                                            |
| Migration execution                         | Database owner                                                      |
| Active penetration test                     | Security and staging system owner                                   |
| Load profile and source traffic             | Operations, Product, and data-source owners                         |
| Recovery drill                              | Database owner and Incident Commander                               |
| Investor UAT                                | Product owner and designated investor representatives               |
| Task 191 acceptance                         | Security, Operations, Product, Legal/Data, Data/ML, Release Manager |

Stop immediately on data corruption, cross-tenant access, exposed secrets, uncontrolled cost,
unapproved source traffic, or a critical/high security finding without disposition.

## Release Variables

```bash
export RELEASE_SHA='<40-character-commit-sha>'
export AWS_REGION='<primary-region>'
export DR_REGION='<distinct-dr-region>'
export EVIDENCE_DIR="$PWD/evidence/staging-$RELEASE_SHA"
mkdir -p "$EVIDENCE_DIR"
test "$(printf %s "$RELEASE_SHA" | wc -c | tr -d ' ')" = 40
```

## 1. Preconditions

1. Confirm CI passed on `RELEASE_SHA`.
2. Confirm GitHub `staging` has required reviewers and all variables/secrets listed in
   `RELEASE_READINESS.md`.
3. Confirm certificates, DNS, OIDC redirects, SNS subscription, quotas, budget alarm, and evidence
   retention.
4. Record Security's disposition for every Trivy IaC finding.
5. Confirm the validation service account expires after the test window and cannot mutate,
   export, replay, reindex, administer users, or deploy.

Commands:

```bash
gh run list --workflow CI --commit "$RELEASE_SHA" \
  --json databaseId,headSha,status,conclusion,url
gh variable list --env staging
gh secret list --env staging
```

Pass: exact-SHA CI conclusion is `success`; every required name exists; no value is printed.

## 2. Staging Deployment

The first run creates infrastructure with services disabled. The second run occurs only after
endpoint-dependent secrets are populated. Its enforced order is migration, transactional runtime
principal provisioning, restricted credential verification, service plan/apply, then smoke tests.

```bash
gh workflow run deploy.yml --ref "$RELEASE_SHA" \
  -f environment=staging -f confirm=DEPLOY
gh run list --workflow Deploy --commit "$RELEASE_SHA" \
  --json databaseId,status,conclusion,displayTitle,url
gh run watch '<first-run-id>' --exit-status
```

**Human approval required:** protected staging approval and reviewed first-run Terraform plan.

After the first run, populate the complete TLS database URLs, AMQPS queue URL, Redis/MQ
credentials, cursor secret, and metrics token in their dedicated secret containers. Never paste a
secret into evidence.

```bash
gh workflow run deploy.yml --ref "$RELEASE_SHA" \
  -f environment=staging -f confirm=DEPLOY
gh run watch '<activation-run-id>' --exit-status
gh run download '<activation-run-id>' \
  -n "deployment-staging-$RELEASE_SHA" -D "$EVIDENCE_DIR/deployment"
jq -e --arg sha "$RELEASE_SHA" \
  '.environment=="staging" and .releaseSha==$sha and .servicesActivated==true' \
  "$EVIDENCE_DIR/deployment/deployment.json"
```

Pass: both workflows succeed; activation evidence matches the SHA/environment; all three ECS
services are stable with at least two tasks; API live/ready and web entry return 200. The activation
run must show successful `Run database migrations` and `Provision and verify runtime database
principals` steps before `Plan and apply production services`. Fail if either control task exits
nonzero or if service apply starts before the principal step succeeds.

## 3. Database Migration Validation

The activation workflow runs the digest-pinned migration task and the principal control task before
service activation. Capture both task ARNs, exit codes, and redacted logs. Principal logs may
contain only the fixed success count; they must not contain usernames, URLs, or passwords.

```bash
cd infra/terraform
terraform init \
  -backend-config="bucket=$TERRAFORM_STATE_BUCKET" \
  -backend-config="key=eagleeye/staging/terraform.tfstate" \
  -backend-config="region=$AWS_REGION" \
  -backend-config="dynamodb_table=$TERRAFORM_LOCK_TABLE" \
  -backend-config="encrypt=true"

export CLUSTER="$(terraform output -raw ecs_cluster_name)"
export TASK_DEFINITION="$(terraform output -raw migration_task_definition_arn)"
export SUBNETS="$(terraform output -json private_subnet_ids | jq -r 'join(",")')"
export SECURITY_GROUP="$(terraform output -raw runtime_security_group_id)"
export MIGRATION_TASK="$(
  aws ecs run-task --region "$AWS_REGION" \
    --cluster "$CLUSTER" --task-definition "$TASK_DEFINITION" \
    --launch-type FARGATE \
    --network-configuration \
      "awsvpcConfiguration={subnets=[$SUBNETS],securityGroups=[$SECURITY_GROUP],assignPublicIp=DISABLED}" \
    --query 'tasks[0].taskArn' --output text
)"
aws ecs wait tasks-stopped --region "$AWS_REGION" \
  --cluster "$CLUSTER" --tasks "$MIGRATION_TASK"
aws ecs describe-tasks --region "$AWS_REGION" \
  --cluster "$CLUSTER" --tasks "$MIGRATION_TASK" \
  > "$EVIDENCE_DIR/migration-task.json"
aws logs tail /eagleeye/staging/migrations --region "$AWS_REGION" \
  --since 30m > "$EVIDENCE_DIR/migration.log"
jq -e '.tasks[0].containers[0].exitCode == 0' \
  "$EVIDENCE_DIR/migration-task.json"
grep -F 'Applied 0 migration(s).' "$EVIDENCE_DIR/migration.log"
```

Pass: idempotent task exits 0, reports zero new migrations, schema ledger contains IDs 0001-0058
when queried by the approved read-only verifier, PostGIS is installed, and API readiness remains
healthy. Fail on checksum mismatch, missing ID, lock timeout, nonzero exit, or service degradation.
The principal task must also exit 0 and report that three restricted principals were verified.

## 4. Managed-Service Posture

```bash
bash ops/production/verify-cloud-posture.sh \
  "$EVIDENCE_DIR/deployment/deployment.json" \
  "$EVIDENCE_DIR/cloud-posture.json"
jq -e 'all(.checks[]; . == "passed")' "$EVIDENCE_DIR/cloud-posture.json"
```

Pass: all posture checks pass exactly as encoded: stable replicas, private encrypted Multi-AZ data
services, retention/deletion protection, encrypted DR vault, and WAF on API and web edges.

## 5. Backup and Recovery

**Human approval required:** Database owner and Incident Commander approve the isolated target,
test window, and destruction after evidence retention.

List DR recovery points and obtain restore metadata:

```bash
export DR_VAULT="$(jq -r '.drBackupVaultName' \
  "$EVIDENCE_DIR/deployment/deployment.json")"
aws backup list-recovery-points-by-backup-vault \
  --region "$DR_REGION" --backup-vault-name "$DR_VAULT" \
  --by-resource-type RDS > "$EVIDENCE_DIR/recovery-points.json"
export RECOVERY_POINT_ARN="$(jq -r \
  '.RecoveryPoints | sort_by(.CreationDate) | last | .RecoveryPointArn' \
  "$EVIDENCE_DIR/recovery-points.json")"
test "$RECOVERY_POINT_ARN" != "null"
aws backup get-recovery-point-restore-metadata \
  --region "$DR_REGION" \
  --backup-vault-name "$DR_VAULT" \
  --recovery-point-arn "$RECOVERY_POINT_ARN" \
  > "$EVIDENCE_DIR/restore-metadata-source.json"
```

Create `restore-metadata.json` from `RestoreMetadata`, changing only the isolated DB identifier,
DR subnet group, and isolated security groups. Have a second operator review it.

```bash
jq '.RestoreMetadata
  + {"DBInstanceIdentifier":env.RESTORE_DB_ID}
  + {"DBSubnetGroupName":env.DR_DB_SUBNET_GROUP}
  + {"VpcSecurityGroupIds":env.DR_ISOLATED_SECURITY_GROUP_IDS}' \
  "$EVIDENCE_DIR/restore-metadata-source.json" \
  > "$EVIDENCE_DIR/restore-metadata.json"

export RESTORE_STARTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
export RESTORE_JOB_ID="$(
  aws backup start-restore-job \
    --region "$DR_REGION" \
    --recovery-point-arn "$RECOVERY_POINT_ARN" \
    --iam-role-arn "$AWS_BACKUP_RESTORE_ROLE_ARN" \
    --metadata "file://$EVIDENCE_DIR/restore-metadata.json" \
    --query RestoreJobId --output text
)"
until aws backup describe-restore-job --region "$DR_REGION" \
  --restore-job-id "$RESTORE_JOB_ID" \
  > "$EVIDENCE_DIR/restore-job.json" &&
  jq -e '.Status=="COMPLETED" or .Status=="ABORTED" or .Status=="FAILED"' \
    "$EVIDENCE_DIR/restore-job.json" >/dev/null; do sleep 30; done
jq -e '.Status=="COMPLETED"' "$EVIDENCE_DIR/restore-job.json"
```

From an approved ephemeral validator inside the isolated DR VPC:

```bash
BACKUP_FILE='<approved-logical-backup.dump>' \
RESTORE_DATABASE_URL='<isolated-tls-postgres-url>' \
./ops/backup/verify-restore.sh \
  | tee "$EVIDENCE_DIR/restore-verification.log"
```

Also verify row-count/control totals, foreign keys, PostGIS, migrations 0001-0058, tenant isolation,
representative property/history/search rebuild, queue replay controls, and audit records.

Pass: selected recovery point is no more than 15 minutes older than the declared recovery point,
restore and validation finish within 60 minutes, all integrity checks pass, and no production
endpoint or secret is changed. Delete the isolated restore only after evidence acceptance.

## 6. Security Scanning

```bash
npm ci
npm audit --audit-level=high
npm sbom --sbom-format cyclonedx > "$EVIDENCE_DIR/eagleeye-sbom.cdx.json"

docker run --rm -v "$PWD:/repo:ro" -v "$HOME/.cache/trivy:/root/.cache/" \
  aquasec/trivy:0.69.3 fs \
  --scanners vuln,misconfig,secret --severity HIGH,CRITICAL \
  --ignore-unfixed --exit-code 1 \
  --skip-dirs /repo/node_modules --skip-dirs /repo/infra/bootstrap/.terraform \
  --skip-dirs /repo/infra/terraform/.terraform /repo

for repository in api worker search-worker migrations; do
  aws ecr wait image-scan-complete --region "$AWS_REGION" \
    --repository-name "eagleeye-$repository" \
    --image-id imageTag="$RELEASE_SHA"
  aws ecr describe-image-scan-findings --region "$AWS_REGION" \
    --repository-name "eagleeye-$repository" \
    --image-id imageTag="$RELEASE_SHA" \
    > "$EVIDENCE_DIR/ecr-$repository.json"
done
```

Pass: npm and ECR have zero high/critical findings; SBOM is valid; Trivy has no high/critical
dependency, secret, image, or undispositioned IaC finding. Every exception must be signed and
time-bounded.

## 7. Passive and Active Penetration Testing

Passive baseline:

```bash
export WEB_BASE_URL="$(jq -r '.webUrl' \
  "$EVIDENCE_DIR/deployment/deployment.json")"
mkdir -p "$EVIDENCE_DIR/zap"
docker run --rm -v "$EVIDENCE_DIR/zap:/zap/wrk/:rw" \
  'ghcr.io/zaproxy/zaproxy:stable@sha256:8d387b1a63e3425beef4846e39719f5af2a787753af2d8b6558c6257d7a577a2' \
  zap-baseline.py -t "$WEB_BASE_URL" -m 5 -I \
  -J zap-baseline.json -r zap-baseline.html
```

Active web scan, only in the approved window:

```bash
docker run --rm -v "$EVIDENCE_DIR/zap:/zap/wrk/:rw" \
  'ghcr.io/zaproxy/zaproxy:stable@sha256:8d387b1a63e3425beef4846e39719f5af2a787753af2d8b6558c6257d7a577a2' \
  zap-full-scan.py -t "$WEB_BASE_URL" -m 30 \
  -J zap-full.json -r zap-full.html
```

Authenticated API testing requires the assessor-provided ZAP context at
`$EVIDENCE_DIR/zap/staging.context` and a dedicated test user:

```bash
docker run --rm -v "$EVIDENCE_DIR/zap:/zap/wrk/:rw" \
  'ghcr.io/zaproxy/zaproxy:stable@sha256:8d387b1a63e3425beef4846e39719f5af2a787753af2d8b6558c6257d7a577a2' \
  zap-full-scan.py -t "$WEB_BASE_URL" -m 30 \
  -n /zap/wrk/staging.context -U staging-penetration-user \
  -J zap-authenticated.json -r zap-authenticated.html
```

Pass: no exploitable critical/high issue; authorization tests show no cross-tenant access,
privilege escalation, IDOR, export bypass, replay/reindex access, credential leakage, injection,
SSRF, or unsafe upload. Medium findings require disposition before launch.

## 8. Load and Performance

Run the protected workflow:

```bash
gh workflow run staging-validation.yml --ref "$RELEASE_SHA" \
  -f release_sha="$RELEASE_SHA" -f confirm=VALIDATE
gh run list --workflow 'Staging Validation' --commit "$RELEASE_SHA" \
  --json databaseId,status,conclusion,url
gh run watch '<staging-validation-run-id>' --exit-status
gh run download '<staging-validation-run-id>' \
  -n "staging-validation-$RELEASE_SHA" -D "$EVIDENCE_DIR/automated"
```

Direct k6 reproduction:

```bash
export API_BASE_URL="$(jq -r '.apiUrl' \
  "$EVIDENCE_DIR/deployment/deployment.json")"
docker run --rm \
  -v "$PWD/ops/production:/scripts:ro" \
  -v "$EVIDENCE_DIR:/evidence:rw" \
  -e API_BASE_URL -e WEB_BASE_URL \
  -e ACCESS_TOKEN="$STAGING_VALIDATION_CREDENTIAL" \
  -e K6_VUS=25 -e K6_DURATION=2m \
  -e MIN_AVAILABILITY=0.999 -e MAX_P95_MS=1000 \
  'grafana/k6:1.3.0@sha256:3ddc8b1a33a2c3d8edc6e99b6a762ae36cba08788463458f5e6a7703e14eb77d' \
  run /scripts/staging-load.js
```

Pass: authenticated availability at least 99.9%, authenticated read p95 below 1 second, no failed
preflight, no integrity/security errors, queue and scoring freshness within agreed SLOs, and at
least 30% CPU/memory/database/search capacity reserve at expected peak. Repeat a representative
sustained test for the Product-approved peak duration; the two-minute gate alone is insufficient.

## 9. User Acceptance Testing

**Human approval required:** Product owner approves participants and representative non-sensitive
test data.

Automated preflight:

```bash
curl --fail --silent --show-error "$WEB_BASE_URL/" > /dev/null
curl --fail --silent --show-error "$API_BASE_URL/health/live"
curl --fail --silent --show-error "$API_BASE_URL/health/ready"
npm test --workspace @eagleeye/web
```

Human scenarios:

1. Sign in/out, session expiry, and denied access for an unprovisioned identity.
2. Search Louisiana and California properties with bounded filters.
3. Use map clusters and inspect property, owner, listing, tax, legal, risk, valuation, and score
   histories.
4. Review explainability/confidence and route low-confidence results for human review.
5. Acknowledge alerts; convert a qualified opportunity to lead/deal; enforce role restrictions.
6. Create permitted notes/underwriting artifacts and verify optimistic concurrency behavior.
7. Export as an authorized exporter; verify formula-safe CSV and deny a non-exporter.
8. Validate keyboard navigation, focus, contrast, screen-reader landmarks, mobile layout, and
   current supported browsers.
9. Confirm prohibited raw/private data is never displayed.

Pass: every scenario has signed expected/actual evidence; no severity-1/2 defect; accessibility
meets the approved target; all role denials are correct; Product and investor representatives
sign acceptance.

## 10. Final Task 191 Decision

Create a completed evidence package from `RELEASE_EVIDENCE_TEMPLATE.md`.

Task 191 remains blocked unless every mandatory row passes or has an authorized, unexpired
exception and all required signatories approve the exact release SHA.
