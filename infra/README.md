# AWS Production Deployment

## Architecture

The production stack uses two availability zones with public ALB subnets, private Fargate
subnets, isolated data subnets, and one NAT gateway per zone. RDS PostgreSQL, ElastiCache Redis,
Amazon MQ RabbitMQ, and OpenSearch are encrypted and private. OpenSearch accepts only IAM-signed
requests from the ECS task role. CloudFront serves a private versioned S3 origin; the API is behind
TLS ALB, WAF managed rules, and a distributed IP quota.

RDS is Multi-AZ with 35-day point-in-time recovery. AWS Backup copies daily database recovery
points to a locked vault in a second region. ECS deployment circuit breakers roll back unhealthy
services. Images are ARM64, non-root, read-only, immutable digest references.

## Bootstrap

1. Use a protected administrator workstation to apply `infra/bootstrap` once. Keep its local state
   in the approved administrative evidence store.
2. Bootstrap creates the encrypted/versioned Terraform state bucket, DynamoDB lock table,
   immutable scan-on-push ECR repositories, GitHub OIDC provider, and deployment role.
3. Configure `backend.hcl` from the outputs. Create `staging` and `production` GitHub environments
   with independent required reviewers.
4. Add the GitHub variables and secret ARNs named in `.github/workflows/deploy.yml`. Never store a
   secret value in repository variables or a `.tfvars` file.
5. Store `staging_validation_role_arn` as the staging environment secret
   `AWS_VALIDATION_ROLE_ARN`. This read-only role is separate from the deployment role.

The bootstrap deployment policy scopes SNS topic and subscription management to
`arn:aws:sns:*:<account>:eagleeye-*`. AWS Backup vault operations are scoped to
`eagleeye-*` vaults, and plan/selection operations are scoped to backup-plan ARNs. The
`backup-storage:MountCapsule` supporting action cannot be resource-scoped by AWS and is therefore
the only new Backup storage action with `Resource = "*"`. Existing KMS permissions create grants
for encrypted vaults, and the existing `iam:PassRole` scope permits only `eagleeye-*` roles,
including the repository-managed Backup service role.

## Data-service initialization

This is deliberately a two-run process. The first approved workflow run creates infrastructure at
zero service count and reports managed endpoints; it does not run migrations. Populate the
endpoint-dependent secrets with complete TLS URLs containing distinct API, worker, search-worker,
and migration-owner credentials, then start the second approved run.

The second run applies migrations through the migration owner, then runs the same short-lived
control image with the `principals` command. Under an advisory lock and one transaction, that
command creates or updates the three login roles, removes cross-service application memberships,
grants the API login `eagleeye_runtime`, grants the worker login `eagleeye_ingestion` and
`eagleeye_agent`, and grants the search login `eagleeye_search_indexer`. It rejects database
owners, superusers, `CREATEDB`, `CREATEROLE`, replication, `BYPASSRLS`, and inherited privileged
roles. It then authenticates through each restricted URL and repeats the least-privilege checks.
Only a zero exit code permits Terraform to activate or update ECS services.

RDS's managed master secret is used only to initialize PostGIS and the migration owner. Runtime
URLs, usernames, and passwords are never written to workflow output or task logs. Replay and
reindex operators remain separately provisioned human/operator identities. Existing runtime
logins must authenticate before in-place attribute/membership repair, and their passwords are not
rewritten. Password rotation uses a new login name so prior ECS tasks remain viable until the new
deployment is healthy and its rollback window closes.

After Amazon MQ exists, store its AMQPS endpoint and dedicated worker credentials in the queue URL
secret. Confirm Redis, MQ, and database secret rotation procedures before launch. Runtime task
roles may read only their declared secrets; applications never receive the RDS master secret.

## Release

The manual deployment workflow requires the literal confirmation `DEPLOY`, GitHub environment
approval, and AWS OIDC. It builds ARM64 images, pushes immutable SHA tags, resolves digests,
blocks high or critical image findings, generates Terraform plans, prepares the migration task,
runs and verifies migrations on non-initial releases, provisions and authenticates restricted
database principals, applies services, publishes cache-controlled web assets, waits for ECS
stability, and smoke-tests API and web endpoints.

For rollback, redeploy a previously approved commit. Database migrations must be backward
compatible; destructive schema removal requires a later release after old tasks are gone. The ECS
circuit breaker handles failed task rollout, while the incident commander decides data recovery.
Migration or principal-control failure occurs before service apply, leaving the currently deployed
task definitions and service counts unchanged.

## Staging acceptance

After an activated staging deployment, run the protected `Staging Validation` workflow with its
exact 40-character release SHA and confirmation `VALIDATE`. Configure a dedicated, short-lived
staging service credential as `STAGING_VALIDATION_CREDENTIAL`. The workflow downloads deployment
evidence from the matching successful deployment, derives endpoints from that immutable evidence,
assumes the read-only validation role, checks AWS service posture, applies authenticated 99.9%
availability and one-second p95 gates, runs a passive ZAP baseline, and retains evidence for 90
days.

See `ops/production/STAGING_VALIDATION.md` for credential scope, evidence interpretation, and the
manual gates this automation does not replace.

## Validation

```bash
docker run --rm -v "$PWD/infra/terraform:/work" -w /work \
  hashicorp/terraform:1.9.8 init -backend=false
docker run --rm -v "$PWD/infra/terraform:/work" -w /work \
  hashicorp/terraform:1.9.8 validate
```

`terraform plan` requires the approved AWS account, certificates, domains, IdP configuration,
secret containers, protected Terraform inputs, and confirmed SNS subscription.
