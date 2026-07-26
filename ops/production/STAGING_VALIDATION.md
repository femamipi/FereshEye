# Staging Validation

## Preconditions

- Complete both approved staging deployment runs: infrastructure initialization, then migration,
  runtime-principal provisioning/verification, and service activation.
- Confirm the deployment workflow retained `deployment-staging-<sha>` evidence.
- Configure the staging environment with `AWS_VALIDATION_ROLE_ARN` from the bootstrap output and a
  dedicated, expiring `STAGING_VALIDATION_CREDENTIAL`.
- Provision the validation identity with only `properties:read` and `deals:read`. It must not have
  mutation, export, user-administration, replay, reindex, or deployment permissions.
- Confirm the source owners approve the 25-virtual-user, two-minute authenticated read workload.

## Automated evidence

Run the `Staging Validation` workflow with the full deployed SHA and literal confirmation
`VALIDATE`. The workflow refuses evidence from another environment, commit, or infrastructure-only
deployment.

The AWS posture check requires:

- three stable ECS services with at least two running replicas;
- private, encrypted, Multi-AZ RDS with deletion protection and 35-day retention;
- encrypted Multi-AZ Redis and private clustered RabbitMQ;
- VPC OpenSearch with HTTPS, node encryption, and storage encryption;
- encrypted cross-region backup-vault retention controls;
- WAF association on both API and web edges.

The activated deployment is valid only when the principal control task ran after migrations and
before service apply. It must authenticate the API login with `eagleeye_runtime`, the worker login
with `eagleeye_ingestion` and `eagleeye_agent`, and the search login with
`eagleeye_search_indexer`, while rejecting owners and privileged roles.

The k6 gate requires all preflight checks, at least 99.9% authenticated request availability, and
authenticated-read p95 below one second. It exercises identity context, bounded property search,
and acquisition summary. The passive ZAP baseline fails on findings classified as failures and
retains warnings for security disposition. Deployment, posture, k6, and ZAP reports are retained
for 90 days.

## Required manual evidence

Automation does not constitute a penetration test, disaster-recovery drill, accessibility audit,
or investor acceptance. Before production approval, attach:

- independent penetration-test disposition and remediation evidence;
- isolated cross-region database restore results meeting the documented RPO/RTO;
- full search reindex, queue replay control, worker throughput/lag, and scoring-freshness results;
- database and service headroom showing at least 30% reserve at expected peak load;
- accessibility/mobile browser results and signed investor acceptance;
- legal/source-license, security, data/ML, product, and operations approvals.

Any exception must identify an owner, risk acceptance authority, expiration date, compensating
control, and tracked remediation item. A failed or incomplete evidence set blocks production
launch.
