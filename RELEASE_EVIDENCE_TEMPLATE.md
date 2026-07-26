# Release Evidence Template

Copy this template into the protected evidence store for each release. Do not place credentials,
tokens, private records, raw source payloads, or customer data in evidence.

## Release Identity

- Environment:
- Release SHA:
- Release tag:
- Prior/rollback SHA:
- API image digest:
- Worker image digest:
- Search-worker image digest:
- Migration image digest:
- Web asset manifest/hash:
- Terraform plan hash:
- Evidence package URI:
- Evidence retention expiry:
- Release Manager:
- UTC validation start/end:

## Validation Record

Use one copy per validation.

| Field                                   | Value |
| --------------------------------------- | ----- |
| Validation ID/name                      |       |
| Owner                                   |       |
| Approver                                |       |
| Environment/account/region              |       |
| Exact release SHA/digest                |       |
| UTC start/end                           |       |
| Objective pass criteria                 |       |
| Exact command/tool/version              |       |
| Actual result and metrics               |       |
| Status: passed/failed/blocked/exception |       |
| Artifact URI and SHA-256                |       |
| Sanitized log URI                       |       |
| Defects/tickets                         |       |
| Exception authority/expiry/control      |       |
| Reviewer signature/date                 |       |

Never mark `passed` when the command or human scenario was not executed.

## Required Evidence Index

| ID  | Evidence                     | Objective pass criteria                               | Actual status |
| --- | ---------------------------- | ----------------------------------------------------- | ------------- |
| E01 | Exact-SHA CI                 | All required jobs succeed                             |               |
| E02 | Deployment evidence          | SHA/environment match; services activated             |               |
| E03 | Terraform plan/posture       | Expected-only plan; every posture check passes        |               |
| E04 | Migration task               | Exit 0; IDs 0001-0058; checksums match; idempotent    |               |
| E05 | Image/SBOM scans             | Valid SBOM; zero high/critical without disposition    |               |
| E06 | IaC/secret scan              | No secret; no undispositioned high/critical IaC issue |               |
| E07 | Passive ZAP                  | Zero failing finding; warnings reviewed               |               |
| E08 | Independent penetration test | No exploitable critical/high; medium disposition      |               |
| E09 | Authenticated k6             | Availability >=99.9%; p95 <1 s                        |               |
| E10 | Sustained load/capacity      | Agreed peak; >=30% reserve; no integrity errors       |               |
| E11 | Backup freshness             | Recovery point satisfies 15-minute RPO                |               |
| E12 | Isolated recovery            | Restore/integrity/cutover simulation <=60-minute RTO  |               |
| E13 | Search/queue/scoring         | Reindex/replay controls/lag/freshness meet SLOs       |               |
| E14 | Security/IAM/WAF             | Least privilege and edge controls verified            |               |
| E15 | Monitoring/paging            | Dashboards current; primary/backup pages acknowledged |               |
| E16 | UAT                          | All critical scenarios signed; no severity-1/2 defect |               |
| E17 | Accessibility/browser/mobile | Approved target and browser matrix pass               |               |
| E18 | Legal/source approval        | Every enabled source and use approved                 |               |
| E19 | Data/ML approval             | Models, calibration, thresholds, rollback approved    |               |
| E20 | Go/no-go                     | All required approvers sign exact SHA                 |               |

## Performance Results

- Workload profile:
- Duration/VUs/request count:
- Availability:
- Overall p50/p95/p99:
- Authenticated read p50/p95/p99:
- Search p95:
- Queue throughput and maximum lag:
- Scoring freshness:
- API/worker/search CPU and memory peak/reserve:
- RDS CPU/connections/storage/IO reserve:
- Redis memory/evictions:
- OpenSearch CPU/JVM/storage/cluster state:
- Errors/timeouts/retries:
- k6 report URI/hash:
- Dashboard snapshot URI/hash:
- Result:

## Recovery Results

- Incident/recovery timestamp:
- Selected recovery point timestamp and ARN:
- Calculated RPO:
- Restore job ID:
- Restore start/completion:
- Validation completion:
- Calculated RTO:
- Checksum:
- Migration IDs/checksums:
- PostGIS:
- Foreign-key validation:
- Row/control totals:
- Tenant-isolation result:
- Audit/workflow/search result:
- Isolated target deletion evidence:
- Result:

## Security Findings

| Finding ID/severity | Component | Status | Remediation or rationale | Owner | Authority | Expiry | Ticket |
| ------------------- | --------- | ------ | ------------------------ | ----- | --------- | ------ | ------ |
|                     |           |        |                          |       |           |        |        |

## UAT Results

| Scenario                       | Persona | Expected | Actual | Evidence | Defect | Sign-off |
| ------------------------------ | ------- | -------- | ------ | -------- | ------ | -------- |
| Authentication/session         |         |          |        |          |        |          |
| LA/CA discovery                |         |          |        |          |        |          |
| Map and property intelligence  |         |          |        |          |        |          |
| Score/explainability/review    |         |          |        |          |        |          |
| Alerts/leads/deals             |         |          |        |          |        |          |
| Underwriting/write concurrency |         |          |        |          |        |          |
| Export authorization/safety    |         |          |        |          |        |          |
| Accessibility/browser/mobile   |         |          |        |          |        |          |
| Prohibited data absence        |         |          |        |          |        |          |

## Approval Signatures

| Domain                      | Name | Decision | UTC timestamp | Evidence/comment |
| --------------------------- | ---- | -------- | ------------- | ---------------- |
| Product                     |      |          |               |                  |
| Security                    |      |          |               |                  |
| Legal/Data Licensing        |      |          |               |                  |
| Data/ML                     |      |          |               |                  |
| Database                    |      |          |               |                  |
| Operations                  |      |          |               |                  |
| Investor UAT representative |      |          |               |                  |
| Release Manager             |      |          |               |                  |
| Incident Commander          |      |          |               |                  |

Final decision:

- [ ] NO-GO: requirements incomplete or failed.
- [ ] GO: every mandatory gate passed or has an authorized unexpired exception.

Decision rationale:
