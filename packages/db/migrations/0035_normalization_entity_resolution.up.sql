BEGIN;

CREATE TABLE normalization_profiles (
  normalization_profile_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  data_source_id uuid NOT NULL REFERENCES data_sources(data_source_id) ON DELETE CASCADE,
  record_type text NOT NULL CHECK (record_type ~ '^[a-z][a-z0-9_.-]{0,99}$'),
  profile_version integer NOT NULL CHECK (profile_version > 0),
  field_mappings jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(field_mappings) = 'object'),
  auto_match_threshold numeric(5,4) NOT NULL DEFAULT 0.9200
    CHECK (auto_match_threshold BETWEEN 0.5 AND 1),
  review_threshold numeric(5,4) NOT NULL DEFAULT 0.7500
    CHECK (review_threshold BETWEEN 0.25 AND auto_match_threshold),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'retired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (data_source_id, record_type, profile_version)
);

CREATE UNIQUE INDEX uq_normalization_profiles_active
  ON normalization_profiles(data_source_id, record_type)
  WHERE status = 'active';

CREATE TABLE normalization_runs (
  normalization_run_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ingestion_job_id uuid NOT NULL UNIQUE REFERENCES ingestion_jobs(ingestion_job_id) ON DELETE RESTRICT,
  data_source_id uuid NOT NULL REFERENCES data_sources(data_source_id) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status IN ('running', 'succeeded', 'partial', 'failed')),
  records_read bigint NOT NULL DEFAULT 0 CHECK (records_read >= 0),
  records_matched bigint NOT NULL DEFAULT 0 CHECK (records_matched >= 0),
  records_created bigint NOT NULL DEFAULT 0 CHECK (records_created >= 0),
  records_review bigint NOT NULL DEFAULT 0 CHECK (records_review >= 0),
  records_failed bigint NOT NULL DEFAULT 0 CHECK (records_failed >= 0),
  worker_id text NOT NULL CHECK (worker_id ~ '^[A-Za-z0-9._:-]{1,200}$'),
  lease_expires_at timestamptz NOT NULL,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  completed_at timestamptz,
  error_summary jsonb,
  CHECK (
    (status = 'running' AND completed_at IS NULL)
    OR (status <> 'running' AND completed_at IS NOT NULL)
  )
);

CREATE INDEX idx_normalization_runs_status_started
  ON normalization_runs(status, started_at DESC);
CREATE INDEX idx_normalization_runs_expired
  ON normalization_runs(lease_expires_at)
  WHERE status = 'running';

CREATE TABLE canonical_property_source_links (
  canonical_property_source_link_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid REFERENCES properties(property_id) ON DELETE RESTRICT,
  data_source_id uuid NOT NULL REFERENCES data_sources(data_source_id) ON DELETE RESTRICT,
  source_record_hash char(64) NOT NULL CHECK (source_record_hash ~ '^[0-9a-f]{64}$'),
  source_record_key text,
  raw_record_id uuid NOT NULL,
  raw_record_ingested_at timestamptz NOT NULL,
  normalization_profile_id uuid NOT NULL
    REFERENCES normalization_profiles(normalization_profile_id) ON DELETE RESTRICT,
  match_decision text NOT NULL CHECK (match_decision IN ('matched', 'new', 'review')),
  match_method text NOT NULL CHECK (match_method IN ('parcel_exact', 'address_exact', 'weighted', 'none')),
  match_score numeric(5,4) NOT NULL CHECK (match_score BETWEEN 0 AND 1),
  match_reasons jsonb NOT NULL CHECK (jsonb_typeof(match_reasons) = 'array'),
  first_observed_at timestamptz NOT NULL,
  last_observed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (data_source_id, source_record_hash),
  FOREIGN KEY (raw_record_id, raw_record_ingested_at)
    REFERENCES raw_source_records(raw_record_id, ingested_at) ON DELETE RESTRICT,
  CHECK (
    (match_decision IN ('matched', 'new') AND property_id IS NOT NULL)
    OR (match_decision = 'review')
  ),
  CHECK (last_observed_at >= first_observed_at)
);

CREATE INDEX idx_canonical_source_links_property
  ON canonical_property_source_links(property_id, last_observed_at DESC)
  WHERE property_id IS NOT NULL;
CREATE INDEX idx_canonical_source_links_review
  ON canonical_property_source_links(match_decision, created_at)
  WHERE match_decision = 'review';

CREATE TABLE canonical_field_observations (
  canonical_field_observation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE RESTRICT,
  data_source_id uuid NOT NULL REFERENCES data_sources(data_source_id) ON DELETE RESTRICT,
  raw_record_id uuid NOT NULL,
  raw_record_ingested_at timestamptz NOT NULL,
  field_name text NOT NULL CHECK (field_name ~ '^[a-z][a-z0-9_.-]{0,99}$'),
  observed_value jsonb NOT NULL,
  confidence_score numeric(5,4) NOT NULL CHECK (confidence_score BETWEEN 0 AND 1),
  observed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (raw_record_id, raw_record_ingested_at, field_name),
  FOREIGN KEY (raw_record_id, raw_record_ingested_at)
    REFERENCES raw_source_records(raw_record_id, ingested_at) ON DELETE RESTRICT
);

CREATE INDEX idx_canonical_field_observations_property_field
  ON canonical_field_observations(property_id, field_name, observed_at DESC);

CREATE TABLE entity_resolution_reviews (
  entity_resolution_review_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  canonical_property_source_link_id uuid NOT NULL UNIQUE
    REFERENCES canonical_property_source_links(canonical_property_source_link_id) ON DELETE RESTRICT,
  candidate_property_id uuid REFERENCES properties(property_id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'superseded')),
  candidate_score numeric(5,4) NOT NULL CHECK (candidate_score BETWEEN 0 AND 1),
  evidence jsonb NOT NULL CHECK (jsonb_typeof(evidence) = 'object'),
  reviewed_by text,
  reviewed_at timestamptz,
  resolution_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL)
    OR (status <> 'pending' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
  )
);

CREATE INDEX idx_entity_resolution_reviews_pending
  ON entity_resolution_reviews(created_at, entity_resolution_review_id)
  WHERE status = 'pending';

CREATE TABLE canonical_owner_source_links (
  canonical_owner_source_link_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES owners(owner_id) ON DELETE RESTRICT,
  data_source_id uuid NOT NULL REFERENCES data_sources(data_source_id) ON DELETE RESTRICT,
  source_owner_key text NOT NULL,
  normalized_name text NOT NULL,
  normalized_mailing_address text,
  first_observed_at timestamptz NOT NULL,
  last_observed_at timestamptz NOT NULL,
  UNIQUE (data_source_id, source_owner_key),
  CHECK (last_observed_at >= first_observed_at)
);

CREATE INDEX idx_owner_source_links_owner
  ON canonical_owner_source_links(owner_id, last_observed_at DESC);

CREATE OR REPLACE FUNCTION find_property_resolution_candidates(
  requested_county_fips text,
  requested_apn text,
  requested_normalized_address text,
  requested_postal_code text,
  requested_street_number text,
  requested_limit integer DEFAULT 25
)
RETURNS TABLE (
  property_id uuid,
  county_fips text,
  apn text,
  normalized_address text,
  street_number text,
  postal_code text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
  SELECT property.property_id,
         county.fips_code::text,
         parcel.apn,
         property.normalized_address,
         property.street_number,
         property.postal_code::text
  FROM properties property
  JOIN counties county ON county.county_id = property.county_id
  LEFT JOIN parcels parcel ON parcel.parcel_id = property.parcel_id
  WHERE property.record_status = 'active'
    AND county.fips_code = requested_county_fips
    AND (
      (requested_apn IS NOT NULL AND parcel.apn = requested_apn)
      OR property.normalized_address = requested_normalized_address
      OR (
        requested_postal_code IS NOT NULL
        AND property.postal_code = requested_postal_code
        AND requested_street_number IS NOT NULL
        AND property.street_number = requested_street_number
        AND property.normalized_address % requested_normalized_address
      )
    )
  ORDER BY
    (parcel.apn = requested_apn) DESC NULLS LAST,
    (property.normalized_address = requested_normalized_address) DESC,
    similarity(property.normalized_address, requested_normalized_address) DESC,
    property.property_id
  LIMIT LEAST(GREATEST(requested_limit, 1), 100);
$$;

CREATE OR REPLACE FUNCTION persist_normalized_property_record(
  normalized_record jsonb,
  match_result jsonb
)
RETURNS TABLE (property_id uuid, outcome text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
DECLARE
  source_id uuid := (normalized_record->>'dataSourceId')::uuid;
  raw_id uuid := (normalized_record->>'rawRecordId')::uuid;
  raw_ingested_at timestamptz := (normalized_record->>'rawRecordIngestedAt')::timestamptz;
  source_hash text := normalized_record->>'sourceRecordHash';
  profile_id uuid := (normalized_record->>'profileId')::uuid;
  county_fips text := normalized_record->>'countyFips';
  state_code text := normalized_record#>>'{address,stateCode}';
  normalized_address text := normalized_record#>>'{address,normalized}';
  observed_at timestamptz := (normalized_record->>'observedAt')::timestamptz;
  decision text := match_result->>'decision';
  method text := match_result->>'method';
  score numeric := (match_result->>'score')::numeric;
  candidate_id uuid := NULLIF(match_result->>'propertyId', '')::uuid;
  selected_property_id uuid;
  selected_owner_id uuid;
  selected_parcel_id uuid;
  selected_state_id uuid;
  selected_county_id uuid;
  selected_link_id uuid;
  owner_key text;
BEGIN
  IF NOT pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER') THEN
    RAISE EXCEPTION 'ingestion role membership is required';
  END IF;
  IF decision NOT IN ('matched', 'new', 'review')
     OR method NOT IN ('parcel_exact', 'address_exact', 'weighted', 'none')
     OR score NOT BETWEEN 0 AND 1 THEN
    RAISE EXCEPTION 'invalid entity-resolution decision';
  END IF;

  SELECT state.state_id, county.county_id
  INTO selected_state_id, selected_county_id
  FROM states state
  JOIN counties county ON county.state_id = state.state_id
  WHERE state.state_code = state_code
    AND county.fips_code = county_fips;
  IF selected_county_id IS NULL THEN
    RAISE EXCEPTION 'normalized jurisdiction is not configured';
  END IF;

  IF decision = 'review' THEN
    INSERT INTO canonical_property_source_links (
      property_id, data_source_id, source_record_hash, source_record_key,
      raw_record_id, raw_record_ingested_at, normalization_profile_id,
      match_decision, match_method, match_score, match_reasons,
      first_observed_at, last_observed_at
    )
    VALUES (
      NULL, source_id, source_hash, normalized_record->>'sourceRecordKey',
      raw_id, raw_ingested_at, profile_id, decision, method, score,
      match_result->'reasons', observed_at, observed_at
    )
    ON CONFLICT (data_source_id, source_record_hash) DO UPDATE
      SET last_observed_at = GREATEST(
            canonical_property_source_links.last_observed_at,
            EXCLUDED.last_observed_at
          ),
          updated_at = clock_timestamp()
    RETURNING canonical_property_source_link_id INTO selected_link_id;

    INSERT INTO entity_resolution_reviews (
      canonical_property_source_link_id, candidate_property_id, candidate_score, evidence
    )
    VALUES (
      selected_link_id, candidate_id, score,
      jsonb_build_object('decision', match_result, 'record', normalized_record)
    )
    ON CONFLICT (canonical_property_source_link_id) DO NOTHING;

    UPDATE raw_source_records
    SET processing_status = 'quarantined',
        processed_at = clock_timestamp(),
        error_detail = jsonb_build_object('type', 'EntityResolutionReviewRequired')
    WHERE raw_record_id = raw_id AND ingested_at = raw_ingested_at;
    RETURN QUERY SELECT candidate_id, 'review'::text;
    RETURN;
  END IF;

  IF decision = 'matched' THEN
    SELECT property.property_id INTO selected_property_id
    FROM properties property
    WHERE property.property_id = candidate_id
      AND property.county_id = selected_county_id
      AND property.record_status = 'active';
    IF selected_property_id IS NULL THEN
      RAISE EXCEPTION 'matched property is absent or outside the normalized county';
    END IF;
  ELSE
    IF normalized_record->>'apn' IS NOT NULL THEN
      INSERT INTO parcels (
        state_id, county_id, apn, fips_code, data_source_id,
        source_confidence_score, is_current
      )
      VALUES (
        selected_state_id, selected_county_id, normalized_record->>'apn', county_fips,
        source_id, (normalized_record->>'confidence')::numeric, true
      )
      ON CONFLICT (county_id, apn, is_current) DO UPDATE
        SET updated_at = clock_timestamp()
      RETURNING parcel_id INTO selected_parcel_id;
    END IF;

    INSERT INTO properties (
      state_id, county_id, parcel_id, normalized_address, street_number, street_name,
      unit_number, city, state_code, postal_code, property_type, year_built,
      bedrooms, bathrooms, building_sqft, lot_sqft, data_confidence_score,
      first_seen_at, last_seen_at
    )
    VALUES (
      selected_state_id, selected_county_id, selected_parcel_id, normalized_address,
      normalized_record#>>'{address,streetNumber}', normalized_record#>>'{address,streetName}',
      normalized_record#>>'{address,unitNumber}', normalized_record#>>'{address,city}',
      state_code, normalized_record#>>'{address,postalCode}',
      normalized_record->>'propertyType', NULLIF(normalized_record->>'yearBuilt', '')::integer,
      NULLIF(normalized_record->>'bedrooms', '')::numeric,
      NULLIF(normalized_record->>'bathrooms', '')::numeric,
      NULLIF(normalized_record->>'buildingSqft', '')::integer,
      NULLIF(normalized_record->>'lotSqft', '')::integer,
      (normalized_record->>'confidence')::numeric, observed_at, observed_at
    )
    RETURNING properties.property_id INTO selected_property_id;
  END IF;

  IF normalized_record->'owner' IS NOT NULL
     AND normalized_record->'owner' <> 'null'::jsonb THEN
    owner_key := COALESCE(
      normalized_record->>'sourceRecordKey',
      source_hash
    ) || ':owner';
    SELECT link.owner_id INTO selected_owner_id
    FROM canonical_owner_source_links link
    WHERE link.data_source_id = source_id AND link.source_owner_key = owner_key;
    IF selected_owner_id IS NULL THEN
      INSERT INTO owners (
        normalized_name, display_name, owner_type, is_corporate_owner,
        is_trust, is_estate, confidence_score
      )
      VALUES (
        normalized_record#>>'{owner,normalizedName}',
        normalized_record#>>'{owner,displayName}',
        normalized_record#>>'{owner,ownerType}',
        (normalized_record#>>'{owner,isCorporate}')::boolean,
        (normalized_record#>>'{owner,isTrust}')::boolean,
        (normalized_record#>>'{owner,isEstate}')::boolean,
        (normalized_record->>'confidence')::numeric
      )
      RETURNING owners.owner_id INTO selected_owner_id;
      INSERT INTO canonical_owner_source_links (
        owner_id, data_source_id, source_owner_key, normalized_name,
        normalized_mailing_address, first_observed_at, last_observed_at
      )
      VALUES (
        selected_owner_id, source_id, owner_key,
        normalized_record#>>'{owner,normalizedName}',
        normalized_record#>>'{owner,mailingAddress,normalized}',
        observed_at, observed_at
      );
    ELSE
      UPDATE canonical_owner_source_links
      SET last_observed_at = GREATEST(last_observed_at, observed_at)
      WHERE data_source_id = source_id AND source_owner_key = owner_key;
    END IF;
    UPDATE properties
    SET current_owner_id = COALESCE(current_owner_id, selected_owner_id)
    WHERE properties.property_id = selected_property_id;
  END IF;

  INSERT INTO property_addresses (
    property_id, address_type, raw_address, normalized_address, street_number,
    street_direction, street_name, street_suffix, unit_number, city,
    state_code, postal_code, plus4, data_source_id, is_current
  )
  SELECT selected_property_id, 'site', normalized_record#>>'{address,raw}',
         normalized_address, normalized_record#>>'{address,streetNumber}',
         normalized_record#>>'{address,streetDirection}',
         normalized_record#>>'{address,streetName}',
         normalized_record#>>'{address,streetSuffix}',
         normalized_record#>>'{address,unitNumber}',
         normalized_record#>>'{address,city}', state_code,
         normalized_record#>>'{address,postalCode}',
         normalized_record#>>'{address,plus4}', source_id, true
  WHERE NOT EXISTS (
    SELECT 1 FROM property_addresses address
    WHERE address.property_id = selected_property_id
      AND address.address_type = 'site'
      AND address.is_current
  );

  UPDATE properties
  SET last_seen_at = GREATEST(last_seen_at, observed_at),
      data_confidence_score = GREATEST(
        data_confidence_score,
        (normalized_record->>'confidence')::numeric
      ),
      updated_at = clock_timestamp()
  WHERE properties.property_id = selected_property_id;

  INSERT INTO canonical_property_source_links (
    property_id, data_source_id, source_record_hash, source_record_key,
    raw_record_id, raw_record_ingested_at, normalization_profile_id,
    match_decision, match_method, match_score, match_reasons,
    first_observed_at, last_observed_at
  )
  VALUES (
    selected_property_id, source_id, source_hash, normalized_record->>'sourceRecordKey',
    raw_id, raw_ingested_at, profile_id, decision, method, score,
    match_result->'reasons', observed_at, observed_at
  )
  ON CONFLICT (data_source_id, source_record_hash) DO UPDATE
    SET last_observed_at = GREATEST(
          canonical_property_source_links.last_observed_at,
          EXCLUDED.last_observed_at
        ),
        updated_at = clock_timestamp()
  RETURNING canonical_property_source_link_id INTO selected_link_id;

  INSERT INTO canonical_field_observations (
    property_id, data_source_id, raw_record_id, raw_record_ingested_at,
    field_name, observed_value, confidence_score, observed_at
  )
  SELECT selected_property_id, source_id, raw_id, raw_ingested_at, field.key,
         field.value, (normalized_record->>'confidence')::numeric, observed_at
  FROM jsonb_each(
    jsonb_build_object(
      'address', normalized_record->'address',
      'apn', normalized_record->'apn',
      'owner', normalized_record->'owner',
      'physical', jsonb_build_object(
        'propertyType', normalized_record->'propertyType',
        'yearBuilt', normalized_record->'yearBuilt',
        'bedrooms', normalized_record->'bedrooms',
        'bathrooms', normalized_record->'bathrooms',
        'buildingSqft', normalized_record->'buildingSqft',
        'lotSqft', normalized_record->'lotSqft'
      )
    )
  ) field
  ON CONFLICT (raw_record_id, raw_record_ingested_at, field_name) DO NOTHING;

  UPDATE raw_source_records
  SET processing_status = 'processed', processed_at = clock_timestamp(), error_detail = NULL
  WHERE raw_record_id = raw_id AND ingested_at = raw_ingested_at;

  RETURN QUERY SELECT selected_property_id, decision;
END;
$$;

REVOKE ALL ON TABLE
  normalization_profiles,
  normalization_runs,
  canonical_property_source_links,
  canonical_field_observations,
  entity_resolution_reviews,
  canonical_owner_source_links
FROM PUBLIC;

GRANT SELECT ON normalization_profiles TO eagleeye_ingestion;
GRANT SELECT, INSERT, UPDATE ON normalization_runs TO eagleeye_ingestion;
GRANT SELECT ON canonical_property_source_links, entity_resolution_reviews TO eagleeye_ingestion;
GRANT UPDATE (processing_status, processed_at, error_detail)
  ON raw_source_records TO eagleeye_ingestion;

REVOKE ALL ON FUNCTION
  find_property_resolution_candidates(text, text, text, text, text, integer),
  persist_normalized_property_record(jsonb, jsonb)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  find_property_resolution_candidates(text, text, text, text, text, integer),
  persist_normalized_property_record(jsonb, jsonb)
TO eagleeye_ingestion;

COMMIT;
