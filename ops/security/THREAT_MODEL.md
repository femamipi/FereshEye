# Threat Model

## Protected assets

Tenant investment workflows, owner/contact and legal-event data, licensed source records,
credentials, model artifacts, acquisition decisions, audit evidence, and backup media are
protected assets. PostgreSQL is authoritative; Redis and OpenSearch contain rebuildable
projections and must never expand source visibility.

## Trust boundaries

- Internet to managed gateway/WAF, then private API.
- Browser to OIDC provider and API; the browser is a public PKCE client.
- API and workers to private managed data services using TLS and workload identities.
- Acquisition workers to approved public/licensed sources through bounded egress.
- Build system to artifact registry and production deployment identity.
- Operators to compliance, backup, and recovery controls through audited privileged access.

## Material threats and controls

| Threat                  | Required controls                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------ |
| Cross-tenant access     | Forced RLS, tenant transaction context, database reference checks, RBAC tests              |
| Credential theft        | Secret manager, short-lived workload identity, redacted logs, rotation, no browser secrets |
| SSRF/provider abuse     | Approved origins, HTTPS, redirect and size bounds, source rate limits, egress allowlist    |
| Injection               | Parameterized SQL, strict schemas, formula-safe CSV, no executable model formats           |
| Replay/race             | Idempotency keys, optimistic versions, database leases and generation fencing              |
| Data exfiltration       | Explicit projections, source entitlements, export permission/audits, DLP alerts            |
| Model poisoning         | Immutable lineage, artifact hashes, evaluation gates, feedback review                      |
| Supply-chain compromise | Lockfile install, SBOM, dependency audit, pinned images, signed registry policy            |
| Availability attack     | Gateway quotas, bounded in-process limiter, request/body bounds, autoscaling and queues    |
| Backup compromise       | Encryption, object lock, cross-region copies, checksums, isolated restore drills           |

Residual risks requiring launch approval include source-license interpretation, model bias and
calibration, provider outages, identity-provider compromise, and privileged cloud-administrator
actions. Each has an owner in the production readiness record.
