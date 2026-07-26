# Security Incident Response

1. Declare severity and incident commander; move coordination to the restricted incident channel.
2. Preserve request IDs, trace IDs, audit rows, cloud logs, deployment digests, and relevant
   snapshots. Never place credentials or unnecessary personal data in incident notes.
3. Contain with the narrowest reversible control: revoke sessions/service credentials, disable a
   source, pause exports/workers, isolate a workload, or block an indicator at the gateway.
4. Determine affected tenants, records, sources, time range, and whether integrity or availability
   changed. Use immutable audits and backup comparisons.
5. Eradicate the cause, rotate affected secrets, patch through CI, and restore from a verified
   point when integrity is uncertain.
6. Validate RLS, authentication, source entitlements, search projections, model artifacts,
   workflows, exports, and monitoring before recovery.
7. Obtain security and service-owner approval for traffic restoration. Monitor elevated signals
   for at least 24 hours.
8. Have counsel determine contractual and statutory notification obligations and deadlines.
9. Complete a blameless review with owners and dates; add regression tests for every preventable
   failure.

Emergency access is time-limited, MFA-protected, separately approved when practical, and audited.
No incident responder may disable audit collection or permanently delete evidence.
