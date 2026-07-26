# Security Policy

## Reporting

Report suspected vulnerabilities through the repository's private security-advisory channel. Do
not open a public issue or include production data, credentials, access tokens, or exploit details
in ordinary logs or tickets. Include the affected component, reproducible impact, and the minimum
evidence needed to validate the report.

The response team acknowledges critical reports within one business day, begins containment
immediately, and coordinates disclosure only after affected environments are remediated.

## Supported Version

Until the first production release, only the current `main` release candidate is supported.
Production releases will receive critical security fixes while deployed; superseded releases are
removed after a verified rollout.

## Baseline

Production requires OIDC, TLS to PostgreSQL, TLS to Redis/OpenSearch and OTLP when enabled,
explicit HTTPS CORS origins, non-placeholder secrets, restricted database roles, private metrics,
non-root containers, append-only audits, encrypted managed backups, and gateway rate limiting.
See `ops/security/THREAT_MODEL.md`, `ops/security/COMPLIANCE.md`, and
`ops/security/INCIDENT_RESPONSE.md`.
