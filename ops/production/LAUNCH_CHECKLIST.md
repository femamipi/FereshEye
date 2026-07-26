# Production Launch Checklist

## Required approvals

- Product owner approves scope, operating budget, and supported investor workflows.
- Security approves threat model, penetration-test disposition, IAM review, WAF, secrets, and
  incident contacts.
- Counsel approves every enabled source, licensing/redistribution terms, privacy procedure,
  outreach rules, and prohibited-use controls.
- Data/ML owners approve freshness, model cards, calibration, confidence thresholds, review
  escalation, and rollback versions.
- Operations approves RPO/RTO drill evidence, on-call coverage, dashboards, alarms, and runbooks.

## Technical gates

- CI and all live suites pass on the exact release commit; SBOM and image scan evidence are kept.
- Terraform plan is reviewed by a second operator and contains only expected resources.
- The first infrastructure-only deployment completed, endpoint-dependent secrets were populated
  and tested, and a separately approved activation deployment is scheduled.
- DNS, certificates, OIDC redirect/logout URIs, PKCE client, CORS, and gateway quotas are verified.
- Restricted database roles and forced RLS are tested in production-like staging.
- Source credentials, service accounts, cursor/metrics keys, Redis/MQ tokens, and rotation owners
  are confirmed without exposing values.
- PostGIS migrations and a full search reindex pass in staging; queue replay is disabled by
  default and requires operator authorization.
- Cross-region backup copy and isolated restore meet 15-minute RPO and 60-minute RTO targets.
- Prometheus/CloudWatch dashboards, SNS paging, audit completeness, log redaction, and retention
  are verified.
- Load tests meet agreed API p95, acquisition throughput, queue lag, search latency, and database
  headroom with at least 30% capacity reserve.
- The protected staging validation workflow passed for the exact release SHA, and its deployment,
  cloud-posture, k6, and ZAP evidence is retained.
- Accessibility, mobile workflows, browser CSP, export formula safety, and investor acceptance
  tests pass.

## Launch and rollback

Deploy during an attended window, run migrations before service activation, release internal
investors first, and watch authentication, 5xx, latency, RDS, queue, search, scoring freshness,
exports, and alerts. Stop expansion on any critical security, integrity, or compliance signal.

Rollback uses the prior digest-pinned release. Never reverse a data migration without its reviewed
down procedure and verified backup. Record the release SHA, image digests, Terraform plan,
migration task, smoke results, approvers, start/end time, and any exceptions.
