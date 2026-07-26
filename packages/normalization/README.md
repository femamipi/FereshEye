# Normalization and Entity Resolution

`@eagleeye/normalization` converts immutable provider records into canonical property and owner
entities after acquisition succeeds.

## Flow

1. Claim one `normalization_runs` row using a database-clock lease.
2. Read one ingestion job through the bounded `list_raw_records_for_normalization` function.
3. Select the active, versioned profile for the source and record type.
4. Map provider fields into strict address, parcel, owner, and physical-property contracts.
5. Retrieve at most 25 county-blocked property candidates per record in one bounded page query.
6. Prefer exact county/APN and county/address matches, then apply weighted similarity.
7. Persist the page atomically through role-checked security-definer functions.
8. Quarantine ambiguous matches in `entity_resolution_reviews`; mark malformed records failed with
   a safe error classification.

Profiles are explicit database configuration. Missing, inactive, or structurally invalid profiles
fail the normalization run and enter durable orchestration recovery. Activate only one profile per
source and record type. Mappings are canonical-field keys whose values are ordered, safe dotted
JSON paths. Built-in aliases support
common assessor fields, but production onboarding must validate mappings against licensed sample
records.

## Resolution Policy

- Exact parcel identity is scoped by county FIPS. APNs never match across counties.
- Exact normalized addresses auto-match only when one candidate exists.
- Weighted matching uses address, APN, street number, and postal code.
- Auto-match defaults to `0.92`; review defaults to `0.75`.
- Candidate ties within `0.05` are reviewable rather than auto-merged.
- Below-review candidates create a new canonical property.

Every accepted source record has a stable source link, append-only field observations, and
raw-record-linked physical history. Owner transitions are appended to `ownership_history`.
Canonical owner, address, and physical values use the latest source observation timestamp; older
evidence remains historical and cannot roll state backward.

The persistence function derives source, job, hash, key, record type, and observation time from the
locked immutable raw row and verifies the active profile and candidate jurisdiction. County/APN and
county/address advisory locks close the candidate-lookup/create race across workers. Raw payloads
remain immutable. The ingestion role has no direct canonical-property insert grant and no general
raw-payload select grant; bounded role-checked functions expose only the operations needed by the
worker.

Candidate lookup, persistence, and malformed-record marking each use one database call per page
(maximum 1,000 records). A continuous heartbeat renews the run lease every one-third of its
duration, including while page queries are in flight.

## Verification

```bash
npm run test --workspace @eagleeye/normalization
RUN_DB_INTEGRATION=1 \
DATABASE_URL=postgres://eagleeye:eagleeye@localhost:5432/eagleeye \
npm run test:live --workspace @eagleeye/normalization
```
