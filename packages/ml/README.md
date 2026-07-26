# ML Platform Foundation

`@eagleeye/ml` provides reproducible feature snapshots, verified model loading, bounded inference,
and durable prediction persistence for EagleEye's later valuation, renovation, risk, market, and
investment engines.

## Valuation Engines

Epic 11 adds deterministic, versioned domain engines under `src/valuation`:

- Comparable sales are property-type matched, radius/age bounded, and scored by distance,
  recency, living area, bedrooms, bathrooms, and year built. Time, area, bedroom, and bathroom
  adjustments are explicit; comps above the gross-adjustment ceiling are excluded.
- ARV and monthly rent are similarity-and-recency weighted estimates requiring at least three
  eligible observations. Confidence combines evidence count, similarity, dispersion, and subject
  completeness, with low/high uncertainty bounds retained.
- Flip returns distinguish cost basis from net sale proceeds. Rental returns expose effective
  income, NOI, cap rate, cash-on-cash return, DSCR, and break-even occupancy.
- Offer ceilings satisfy the stricter target-profit or target-ROI constraint, then subtract an
  uncertainty and confidence-aware risk buffer. Downside, base, and upside cases remain visible.

Migration `0053` exposes bounded PostGIS candidate functions and atomic persistence functions.
Every estimate retains its selected source rows and adjustments. The
`eagleeye_valuation_engine` capability cannot directly mutate the evidence tables. Investment
recommendations are tenant-scoped with forced RLS and reject cross-property evidence.

## Vision Renovation Analysis

Epic 12 defines a model-agnostic image analysis boundary. JPEG, PNG, and WebP assets are limited to
25 MiB and 20,000 pixels per dimension; SHA-256 and file signatures are verified before bytes reach
an inference adapter. Outputs use normalized bounding boxes, a controlled 14-category repair
taxonomy, scope identifiers, severity, confidence, quantity, view, and image quality. The cost
engine deduplicates the same scope across views, preserves separate rooms/components, applies an
effective-dated Louisiana or California catalog, and adds unseen-scope and confidence reserves.
Foundation, mold, water, structural, and electrical findings trigger elevated review rules.

Migration `0054` stores immutable image/model findings, effective-dated cost catalogs, estimate
lineage, source image/analysis links, and append-only review decisions. Worker, catalog operator,
and human reviewer capabilities are separate. Tenant lineage comes from the source images and all
tenant-derived output tables use forced RLS.

### Required Datasets

- Legally usable Louisiana and California property photos with property-level IDs, capture dates,
  room/exterior views, image quality, and license/usage metadata.
- Expert labels for all 14 categories, including negative/no-defect examples, severity,
  normalized boxes or masks where visible, scope identity across multiple views, and
  visible-versus-not-observable distinctions.
- Licensed inspection reports, contractor scopes, permits, invoices, and completed-project costs
  joined at property/scope level, normalized by geography, date, unit basis, labor, material,
  disposal, permit, and contingency components.
- Dedicated structural engineer, mold, water-intrusion, foundation, electrical, plumbing, HVAC,
  and roofing adjudication sets for high-risk recall and escalation testing.
- Broad coverage of property type, age, size, occupied/vacant state, lighting, weather, season,
  camera quality, renovation style, coastal/flood exposure, wildfire regions, and urban/rural
  markets. Synthetic augmentation may improve robustness but cannot replace real validation.

Splits must be property-disjoint, contractor/source-aware, geographically stratified, and
time-forward to prevent near-duplicate and future leakage. Acceptance requires per-category
precision/recall, high-risk recall, probability calibration, subgroup performance, cost MAE/MAPE,
prediction-interval coverage, and human-review capture rate. Production feedback remains separate
from training until license, quality, and adjudication checks pass.

## Professional Investment Scoring

Epic 13 defines 145 governed factors across location, valuation, condition, distress, ownership,
market, rental, returns, competition, hazards, property attributes, and data quality. Each
definition includes direction-aware normalization bounds, relative weight, conservative missing
value, freshness horizon, and optional critical-risk status. Flip and rental profiles adjust
category emphasis without changing factor meaning.

For factor `i`, the normalized value `n_i` is clamped to `[0,1]` using min-max, inverse min-max,
logistic, inverse-logistic, or binary normalization. The score and confidence are:

```text
score = 100 * sum(weight_i * n_i) / sum(weight_i)
freshness_i = clamp(1 - age_days / (2 * stale_after_days), 0, 1)
confidence = sum(weight_i * source_confidence_i * freshness_i) / sum(weight_i)
```

Missing evidence uses the factor's conservative normalized value and contributes zero confidence;
it is never silently removed and cannot inflate coverage. An observed critical factor below `0.2`
caps the score at `49`. Low-confidence outputs route to review regardless of nominal score.
Explanations retain raw values, normalized values, weights, contributions, freshness, source
confidence, missing/stale factors, category scores, and the strongest positive and negative
drivers.

Competition combines pending pressure, market velocity, sale-to-list pressure, investor share,
nearby flips, auction bidders, and cash-buyer share. Market trends require 6-60 monthly,
non-future observations and combine annual price/rent growth, liquidity, and volatility. Risk
uses probability, severity, exposure, and confidence, with noisy-or aggregation so multiple
material risks cannot be averaged away.

Migration `0055` stores immutable tenant profile versions and atomic, idempotent score,
competition, and trend evidence. Operator and scoring-engine capabilities are separate, direct
table writes are revoked, and all new tenant tables force RLS.

## Trust Boundary

- PostgreSQL is authoritative for feature-set versions, model versions, evaluation evidence,
  deployments, requests, predictions, feedback, and monitoring metrics.
- Feature vectors are validated against immutable manifests and hashed from canonical JSON.
- `safe_linear_v1` artifacts are bounded JSON documents. The runtime never deserializes executable
  pickle, joblib, or arbitrary code.
- Artifact byte size and SHA-256 are verified before schema parsing or inference.
- Production deployment requires immutable passed evaluation evidence.
- Prediction requests use idempotency keys, database-clock leases, `SKIP LOCKED`, retry budgets,
  and monotonically increasing generations.
- Stored errors are sanitized machine codes; exception details and artifact credentials are not
  persisted.

## Database Roles

Migration `0052` creates non-login capability roles:

- `eagleeye_ml_operator` registers immutable feature/model versions, evaluation evidence, and
  deployments.
- `eagleeye_ml_requester` persists validated feature snapshots and enqueues idempotent predictions.
- `eagleeye_ml_inference` claims, completes, and retries fenced inference work.
- `eagleeye_valuation_engine` retrieves bounded comparable candidates and persists valuation,
  rent, and recommendation evidence through migration `0053`.
- `eagleeye_scoring_operator` registers and activates immutable factor profiles.
- `eagleeye_scoring_engine` atomically persists score, competition, trend, confidence, and
  factor-level lineage through migration `0055`.

Provision separate login roles that inherit only the capability they need. Runtime roles receive
function execution only and cannot read or modify the control tables directly.

## Confidence

The baseline safe runtime multiplies model calibration by observed-feature completeness. Regression
intervals use the registered residual standard deviation and a 95% normal interval. Every
prediction includes up to 20 largest absolute feature contributions and the names of imputed
features. Later domain-model epics may supply stronger conformal or quantile calibration while
preserving this result contract.

## Verification

```bash
npm test --workspace @eagleeye/ml
RUN_ML_INTEGRATION=1 \
DATABASE_URL=postgres://eagleeye:eagleeye@localhost:5432/eagleeye \
npm run test:live --workspace @eagleeye/ml
```
