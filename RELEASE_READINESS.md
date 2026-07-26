# Release Readiness

## Status

Assessment date: 2026-07-25

- Task 191: **Blocked**. Local validation is complete, but production-like staging, independent
  penetration testing, cross-region recovery, sustained load, UAT, and required approvals have not
  been executed.
- Task 192: **Blocked**. No production deployment was attempted. It requires a completed Task 191
  evidence package and an attended go/no-go decision.
- Staging entry decision: **Not yet approved**. The three repository-owned staging blockers found
  during prerequisite inspection are resolved and locally verified. Security must still
  disposition the six Trivy IaC findings listed below, and the staging account, credentials,
  domains, secrets, and reviewers must exist.

No result in this document is marked passed unless its command was executed during this
assessment.

## Local Results

| ID  | Validation                                                               | Actual result                                                                                           | Status               |
| --- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- | -------------------- |
| L01 | Clean dependency install with `npm ci`                                   | 582 packages installed from lockfile                                                                    | Passed               |
| L02 | Formatting, lint, type checking, unit/component tests, builds, npm audit | `npm run verify` completed; 505 tests passed and npm reported 0 vulnerabilities                         | Passed               |
| L03 | Live PostGIS, queue, search, cache, ML, agent, and API integration       | 306 live tests passed across nine workspaces                                                            | Passed               |
| L04 | Docker Compose rendering and service health                              | PostGIS, Redis, RabbitMQ, and OpenSearch healthy; Prometheus and Grafana running                        | Passed               |
| L05 | Clean migration rehearsal                                                | 58 migrations applied; migration 0058 rolled back and reapplied; PostGIS and core tables verified       | Passed               |
| L06 | Release migration image                                                  | Hardened ARM64 image applied 58 migrations to a disposable PostGIS database                             | Passed               |
| L07 | Logical backup and isolated restore                                      | Checksum verified; source/restore counts `58:3:1364`; local backup 2 s and restore 7 s                  | Passed               |
| L08 | Terraform format/init/validate                                           | Bootstrap and deployment modules validated with Terraform 1.9.8                                         | Passed               |
| L09 | GitHub Actions lint                                                      | `ci.yml`, `deploy.yml`, and `staging-validation.yml` passed Actionlint 1.7.7                            | Passed               |
| L10 | Prometheus configuration and alert rules                                 | Configuration valid; five rules loaded                                                                  | Passed               |
| L11 | Production image builds                                                  | API, worker, search-worker, migrations, and web built for Linux ARM64 with non-root runtime users       | Passed               |
| L12 | Hardened container smoke                                                 | API and web served under read-only roots, all capabilities dropped, `no-new-privileges`, and PID limits | Passed               |
| L13 | Local k6 smoke                                                           | 9 checks passed; 0 interrupted iterations                                                               | Passed               |
| L14 | CycloneDX SBOM                                                           | Valid SBOM generated with 497 components                                                                | Passed               |
| L15 | Trivy repository dependency and secret scan                              | No high/critical dependency vulnerabilities or detected secrets                                         | Passed               |
| L16 | Trivy image vulnerability scan after remediation                         | 0 high/critical findings in all five release images                                                     | Passed               |
| L17 | Trivy IaC misconfiguration scan                                          | Six high/critical findings require Security disposition                                                 | **Failed**           |
| L18 | Pinned ZAP passive baseline                                              | 0 failures, 4 warnings, 63 passive checks passed                                                        | Passed with warnings |
| L19 | Independent penetration test                                             | Not executed                                                                                            | Blocked              |
| L20 | Production-like staging load/recovery/UAT                                | Not executed                                                                                            | Blocked              |

Temporary command evidence was written under `/tmp/eagleeye-*`. It is not durable release
evidence. Staging and production decisions must use immutable CI artifacts and completed copies
of `RELEASE_EVIDENCE_TEMPLATE.md`.

## Corrections Made

1. The API production image omitted workspace-local OpenTelemetry modules. The runtime stage now
   copies `apps/api/node_modules`, and CI imports the compiled tracing module from the final image.
2. Nginx location-level cache headers suppressed inherited security headers. CSP, referrer,
   content-type, and permissions headers are now applied to both SPA and asset responses.
3. Runtime images contained fixable Alpine vulnerabilities, and Node images retained npm's
   vulnerable CLI tree. Runtime packages are upgraded during image construction and npm/npx are
   removed from the four Node runtime images.
4. CI now builds all five deployable images and verifies every final image has a non-root user.
5. The bootstrap deploy role now has resource-scoped SNS and AWS Backup control permissions plus
   the required Backup storage mount action. The deployment workflow now runs an idempotent,
   least-privilege PostgreSQL principal control task after migrations and before service apply.

## Unresolved Security Findings

The executed Trivy IaC scan failed on:

- `AWS-0104` critical: runtime security group permits internet egress. External OIDC, source, and
  telemetry endpoints require a documented egress design or approved exception.
- `AWS-0345` high: deployment role includes broad S3 actions. Security must approve or narrow the
  deployment action set.
- `AWS-0132` high, two occurrences: Terraform state and web buckets use SSE-S3 rather than
  customer-managed KMS keys.
- `AWS-0136` high: operations SNS uses the AWS-managed SNS key rather than a customer-managed key.
- `AWS-0053` high: the API ALB is internet-facing. This is intentional in the approved edge design
  but needs confirmation that direct-origin access and WAF controls meet policy.

Pass requires remediation or a written exception containing owner, risk authority, rationale,
compensating controls, expiry date, and remediation ticket. An undocumented suppression is not a
pass.

## External Prerequisites

### Access and credentials

- GitHub account with Actions read/dispatch permission and approval rights for the protected
  `staging` environment.
- `AWS_DEPLOY_ROLE_ARN`: GitHub OIDC-assumable staging deployment role.
- `AWS_VALIDATION_ROLE_ARN`: separate read-only staging validation role.
- AWS recovery operator role with `backup:ListRecoveryPointsByBackupVault`,
  `backup:GetRecoveryPointRestoreMetadata`, `backup:StartRestoreJob`,
  `backup:DescribeRestoreJob`, RDS describe/tag permissions, and `iam:PassRole` only for the AWS
  Backup restore role.
- AWS Backup restore service-role ARN authorized for isolated RDS restore.
- Short-lived `STAGING_VALIDATION_CREDENTIAL` with only `properties:read` and `deals:read`.
- Independent penetration tester credential and a dedicated non-production test identity.

### GitHub environment variables

`AWS_REGION`, `APP_DOMAIN`, `API_DOMAIN`, `HOSTED_ZONE_ID`, `OPERATIONS_ALERT_EMAIL`,
`API_CERTIFICATE_ARN`, `WEB_CERTIFICATE_ARN`, `OIDC_ISSUER_URL`, `OIDC_JWKS_URL`,
`OIDC_AUDIENCE`, `OIDC_AUTHORIZATION_URL`, `OIDC_TOKEN_URL`, and `OIDC_CLIENT_ID`.

Terraform backend variables are `TERRAFORM_STATE_BUCKET` and `TERRAFORM_LOCK_TABLE`.

### GitHub environment secrets

`AWS_DEPLOY_ROLE_ARN`, `AWS_VALIDATION_ROLE_ARN`, `API_DATABASE_URL_SECRET_ARN`,
`WORKER_DATABASE_URL_SECRET_ARN`, `SEARCH_DATABASE_URL_SECRET_ARN`,
`MIGRATION_DATABASE_URL_SECRET_ARN`, `QUEUE_URL_SECRET_ARN`, `SEARCH_CURSOR_SECRET_ARN`,
`METRICS_TOKEN_SECRET_ARN`, `REDIS_AUTH_TOKEN`, `MQ_USERNAME`, `MQ_PASSWORD`, and
`STAGING_VALIDATION_CREDENTIAL`.

### Infrastructure and people

- Approved AWS staging account, primary region, distinct DR region, Route53 hosted zone, API and
  web ACM certificates, confirmed SNS subscription, and sufficient service quotas.
- Configured OIDC provider/client with exact staging redirect and logout URIs and PKCE.
- Private staging network access for restore verification and approved evidence storage with
  90-day minimum retention.
- Named Product, Security, Legal/Data Licensing, Data/ML, Operations, and Release approvers.
- Independent penetration test provider and representative investor UAT participants.

## Next Human Action

The Security approver must review the six IaC findings and either approve concrete remediation or
sign time-bounded exceptions. In parallel, the cloud administrator must create the protected
GitHub `staging` environment and populate every variable and secret named above. After both are
recorded, a Release Manager may follow `STAGING_VALIDATION_RUNBOOK.md`; Task 191 remains blocked
until that runbook's evidence and approvals are complete.
