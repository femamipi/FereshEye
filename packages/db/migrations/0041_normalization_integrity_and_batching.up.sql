BEGIN;

CREATE OR REPLACE FUNCTION normalization_field_mappings_valid(value jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
  SELECT jsonb_typeof(value) = 'object'
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_each(value) mapping
      WHERE mapping.key !~ '^[A-Za-z][A-Za-z0-9]{0,99}$'
         OR jsonb_typeof(mapping.value) <> 'array'
         OR jsonb_array_length(mapping.value) = 0
         OR EXISTS (
           SELECT 1
           FROM jsonb_array_elements_text(mapping.value) path(value)
           WHERE path.value !~ '^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$'
              OR length(path.value) > 500
         )
    );
$$;

ALTER TABLE normalization_profiles
  ADD CONSTRAINT chk_normalization_profiles_field_mappings
  CHECK (normalization_field_mappings_valid(field_mappings)) NOT VALID;
ALTER TABLE normalization_profiles
  VALIDATE CONSTRAINT chk_normalization_profiles_field_mappings;

CREATE UNIQUE INDEX uq_ingestion_jobs_id_source
  ON ingestion_jobs(ingestion_job_id, data_source_id);

ALTER TABLE normalization_runs
  ADD CONSTRAINT fk_normalization_runs_job_source
  FOREIGN KEY (ingestion_job_id, data_source_id)
  REFERENCES ingestion_jobs(ingestion_job_id, data_source_id)
  ON DELETE RESTRICT;

ALTER TABLE properties
  ADD COLUMN canonical_owner_observed_at timestamptz,
  ADD COLUMN canonical_address_observed_at timestamptz,
  ADD COLUMN canonical_physical_observed_at timestamptz;

ALTER TABLE property_physical_history
  ADD COLUMN raw_record_id uuid,
  ADD COLUMN raw_record_ingested_at timestamptz,
  ADD CONSTRAINT fk_property_physical_history_raw
    FOREIGN KEY (raw_record_id, raw_record_ingested_at)
    REFERENCES raw_source_records(raw_record_id, ingested_at) ON DELETE RESTRICT,
  ADD CONSTRAINT chk_property_physical_history_raw_lineage
    CHECK (
      (raw_record_id IS NULL AND raw_record_ingested_at IS NULL)
      OR (raw_record_id IS NOT NULL AND raw_record_ingested_at IS NOT NULL)
    );

CREATE UNIQUE INDEX uq_property_physical_history_raw
  ON property_physical_history(raw_record_id, raw_record_ingested_at)
  WHERE raw_record_id IS NOT NULL;

CREATE UNIQUE INDEX uq_ownership_history_observation
  ON ownership_history(property_id, new_owner_id, recording_date, data_source_id)
  NULLS NOT DISTINCT;

CREATE OR REPLACE FUNCTION persist_normalized_property_record(
  normalized_record jsonb,
  match_result jsonb
)
RETURNS TABLE (property_id uuid, outcome text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
SET plpgsql.variable_conflict = 'use_variable'
AS $$
DECLARE
  requested_source_id uuid;
  requested_raw_id uuid;
  requested_raw_ingested_at timestamptz;
  requested_profile_id uuid;
  actual_source_id uuid;
  actual_job_id uuid;
  actual_source_hash text;
  actual_source_key text;
  actual_record_type text;
  actual_observed_at timestamptz;
  county_fips text;
  state_code text;
  canonical_address text;
  requested_apn text;
  confidence numeric;
  decision text;
  method text;
  score numeric;
  candidate_id uuid;
  selected_property_id uuid;
  selected_owner_id uuid;
  previous_owner_id uuid;
  selected_parcel_id uuid;
  selected_state_id uuid;
  selected_county_id uuid;
  selected_link_id uuid;
  selected_address_id uuid;
  owner_key text;
  owner_address text;
BEGIN
  IF NOT pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER') THEN
    RAISE EXCEPTION 'ingestion role membership is required';
  END IF;
  IF jsonb_typeof(normalized_record) <> 'object'
     OR jsonb_typeof(match_result) <> 'object'
     OR jsonb_typeof(match_result->'reasons') <> 'array' THEN
    RAISE EXCEPTION 'invalid normalized persistence payload';
  END IF;

  requested_source_id := (normalized_record->>'dataSourceId')::uuid;
  requested_raw_id := (normalized_record->>'rawRecordId')::uuid;
  requested_raw_ingested_at := (normalized_record->>'rawRecordIngestedAt')::timestamptz;
  requested_profile_id := (normalized_record->>'profileId')::uuid;
  county_fips := normalized_record->>'countyFips';
  state_code := normalized_record#>>'{address,stateCode}';
  canonical_address := normalized_record#>>'{address,normalized}';
  requested_apn := NULLIF(normalized_record->>'apn', '');
  confidence := (normalized_record->>'confidence')::numeric;
  decision := match_result->>'decision';
  method := match_result->>'method';
  score := (match_result->>'score')::numeric;
  candidate_id := NULLIF(match_result->>'propertyId', '')::uuid;

  IF decision NOT IN ('matched', 'new', 'review')
     OR method NOT IN ('parcel_exact', 'address_exact', 'weighted', 'none')
     OR score NOT BETWEEN 0 AND 1
     OR confidence NOT BETWEEN 0 AND 1 THEN
    RAISE EXCEPTION 'invalid entity-resolution decision';
  END IF;
  IF (decision = 'matched' AND candidate_id IS NULL)
     OR (decision = 'new' AND candidate_id IS NOT NULL)
     OR (decision = 'review' AND method = 'none' AND candidate_id IS NOT NULL) THEN
    RAISE EXCEPTION 'incoherent entity-resolution decision';
  END IF;

  SELECT raw.data_source_id, raw.ingestion_job_id, raw.source_record_hash,
         raw.source_record_key, raw.record_type,
         COALESCE(raw.source_observed_at, raw.ingested_at)
  INTO actual_source_id, actual_job_id, actual_source_hash, actual_source_key,
       actual_record_type, actual_observed_at
  FROM raw_source_records raw
  WHERE raw.raw_record_id = requested_raw_id
    AND raw.ingested_at = requested_raw_ingested_at
  FOR UPDATE;
  IF actual_source_id IS NULL THEN
    RAISE EXCEPTION 'raw normalization lineage is absent';
  END IF;
  IF requested_source_id <> actual_source_id
     OR normalized_record->>'ingestionJobId' <> actual_job_id::text
     OR normalized_record->>'sourceRecordHash' <> actual_source_hash
     OR normalized_record->>'recordType' <> actual_record_type
     OR normalized_record->>'sourceRecordKey' IS DISTINCT FROM actual_source_key THEN
    RAISE EXCEPTION 'normalized record lineage does not match immutable raw data';
  END IF;

  PERFORM 1
  FROM normalization_profiles profile
  WHERE profile.normalization_profile_id = requested_profile_id
    AND profile.data_source_id = actual_source_id
    AND profile.record_type = actual_record_type
    AND profile.profile_version = (normalized_record->>'profileVersion')::integer
    AND profile.status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'normalization profile lineage is invalid or inactive';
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

  IF candidate_id IS NOT NULL THEN
    PERFORM 1
    FROM properties property
    WHERE property.property_id = candidate_id
      AND property.county_id = selected_county_id
      AND property.record_status = 'active';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'candidate property is absent or outside the normalized county';
    END IF;
  END IF;

  IF decision = 'review' THEN
    INSERT INTO canonical_property_source_links (
      property_id, data_source_id, source_record_hash, source_record_key,
      raw_record_id, raw_record_ingested_at, normalization_profile_id,
      match_decision, match_method, match_score, match_reasons,
      first_observed_at, last_observed_at
    )
    VALUES (
      NULL, actual_source_id, actual_source_hash, actual_source_key,
      requested_raw_id, requested_raw_ingested_at, requested_profile_id,
      decision, method, score, match_result->'reasons',
      actual_observed_at, actual_observed_at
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
      jsonb_build_object('decision', match_result, 'rawRecordId', requested_raw_id)
    )
    ON CONFLICT (canonical_property_source_link_id) DO NOTHING;

    UPDATE raw_source_records
    SET processing_status = 'quarantined',
        processed_at = clock_timestamp(),
        error_detail = jsonb_build_object('type', 'EntityResolutionReviewRequired')
    WHERE raw_record_id = requested_raw_id
      AND ingested_at = requested_raw_ingested_at;
    RETURN QUERY SELECT candidate_id, 'review'::text;
    RETURN;
  END IF;

  -- The identity locks make candidate discovery and creation one serializable operation.
  IF requested_apn IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(
      hashtextextended('property:apn:' || selected_county_id || ':' || requested_apn, 0)
    );
  END IF;
  PERFORM pg_advisory_xact_lock(
    hashtextextended('property:address:' || selected_county_id || ':' || canonical_address, 0)
  );

  IF decision = 'matched' THEN
    selected_property_id := candidate_id;
  ELSE
    SELECT property.property_id
    INTO selected_property_id
    FROM properties property
    LEFT JOIN parcels parcel ON parcel.parcel_id = property.parcel_id
    WHERE property.county_id = selected_county_id
      AND property.record_status = 'active'
      AND (
        (requested_apn IS NOT NULL AND parcel.apn = requested_apn AND parcel.is_current)
        OR property.normalized_address = canonical_address
      )
    ORDER BY (parcel.apn = requested_apn) DESC NULLS LAST, property.property_id
    LIMIT 1
    FOR UPDATE OF property;

    IF selected_property_id IS NOT NULL THEN
      decision := 'matched';
      method := CASE WHEN requested_apn IS NOT NULL THEN 'parcel_exact' ELSE 'address_exact' END;
      score := 1;
    ELSE
      IF requested_apn IS NOT NULL THEN
        INSERT INTO parcels (
          state_id, county_id, apn, fips_code, data_source_id,
          source_confidence_score, is_current
        )
        VALUES (
          selected_state_id, selected_county_id, requested_apn, county_fips,
          actual_source_id, confidence, true
        )
        ON CONFLICT (county_id, apn, is_current) DO UPDATE
          SET updated_at = clock_timestamp()
        RETURNING parcel_id INTO selected_parcel_id;
      END IF;

      INSERT INTO properties (
        state_id, county_id, parcel_id, normalized_address, street_number, street_name,
        unit_number, city, state_code, postal_code, property_type, year_built,
        bedrooms, bathrooms, building_sqft, lot_sqft, data_confidence_score,
        canonical_address_observed_at, canonical_physical_observed_at,
        first_seen_at, last_seen_at
      )
      VALUES (
        selected_state_id, selected_county_id, selected_parcel_id, canonical_address,
        normalized_record#>>'{address,streetNumber}', normalized_record#>>'{address,streetName}',
        normalized_record#>>'{address,unitNumber}', normalized_record#>>'{address,city}',
        state_code, normalized_record#>>'{address,postalCode}',
        normalized_record->>'propertyType', NULLIF(normalized_record->>'yearBuilt', '')::integer,
        NULLIF(normalized_record->>'bedrooms', '')::numeric,
        NULLIF(normalized_record->>'bathrooms', '')::numeric,
        NULLIF(normalized_record->>'buildingSqft', '')::integer,
        NULLIF(normalized_record->>'lotSqft', '')::integer,
        confidence, actual_observed_at, actual_observed_at,
        actual_observed_at, actual_observed_at
      )
      RETURNING properties.property_id INTO selected_property_id;
    END IF;
  END IF;

  PERFORM 1 FROM properties WHERE properties.property_id = selected_property_id FOR UPDATE;

  IF normalized_record->'owner' IS NOT NULL
     AND normalized_record->'owner' <> 'null'::jsonb THEN
    owner_address := normalized_record#>>'{owner,mailingAddress,normalized}';
    owner_key := encode(
      digest(
        normalized_record#>>'{owner,normalizedName}' || E'\n' || COALESCE(owner_address, ''),
        'sha256'
      ),
      'hex'
    );
    PERFORM pg_advisory_xact_lock(hashtextextended('owner:' || owner_key, 0));

    SELECT link.owner_id INTO selected_owner_id
    FROM canonical_owner_source_links link
    WHERE link.data_source_id = actual_source_id
      AND link.source_owner_key = owner_key;
    IF selected_owner_id IS NULL THEN
      SELECT owner.owner_id INTO selected_owner_id
      FROM owners owner
      LEFT JOIN owner_addresses address ON address.owner_address_id = owner.mailing_address_id
      WHERE owner.normalized_name = normalized_record#>>'{owner,normalizedName}'
        AND address.normalized_address IS NOT DISTINCT FROM owner_address
      ORDER BY owner.owner_id
      LIMIT 1;
    END IF;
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
        confidence
      )
      RETURNING owners.owner_id INTO selected_owner_id;

      IF owner_address IS NOT NULL THEN
        INSERT INTO owner_addresses (
          owner_id, raw_address, normalized_address, city, state_code,
          postal_code, data_source_id
        )
        VALUES (
          selected_owner_id,
          normalized_record#>>'{owner,mailingAddress,raw}',
          owner_address,
          normalized_record#>>'{owner,mailingAddress,city}',
          normalized_record#>>'{owner,mailingAddress,stateCode}',
          normalized_record#>>'{owner,mailingAddress,postalCode}',
          actual_source_id
        )
        RETURNING owner_address_id INTO selected_address_id;
        UPDATE owners SET mailing_address_id = selected_address_id
        WHERE owners.owner_id = selected_owner_id;
      END IF;
    END IF;

    INSERT INTO canonical_owner_source_links (
      owner_id, data_source_id, source_owner_key, normalized_name,
      normalized_mailing_address, first_observed_at, last_observed_at
    )
    VALUES (
      selected_owner_id, actual_source_id, owner_key,
      normalized_record#>>'{owner,normalizedName}', owner_address,
      actual_observed_at, actual_observed_at
    )
    ON CONFLICT (data_source_id, source_owner_key) DO UPDATE
      SET last_observed_at = GREATEST(
            canonical_owner_source_links.last_observed_at,
            EXCLUDED.last_observed_at
          );

    SELECT current_owner_id INTO previous_owner_id
    FROM properties WHERE properties.property_id = selected_property_id;
    IF (
      SELECT canonical_owner_observed_at IS NULL
          OR actual_observed_at >= canonical_owner_observed_at
      FROM properties WHERE properties.property_id = selected_property_id
    ) AND previous_owner_id IS DISTINCT FROM selected_owner_id THEN
      INSERT INTO ownership_history (
        property_id, previous_owner_id, new_owner_id, recording_date,
        data_source_id, confidence_score
      )
      VALUES (
        selected_property_id, previous_owner_id, selected_owner_id,
        actual_observed_at::date, actual_source_id, confidence
      )
      ON CONFLICT DO NOTHING;
      UPDATE properties
      SET current_owner_id = selected_owner_id,
          canonical_owner_observed_at = actual_observed_at
      WHERE properties.property_id = selected_property_id;
    END IF;
  END IF;

  IF (
    SELECT canonical_address_observed_at IS NULL
        OR actual_observed_at >= canonical_address_observed_at
    FROM properties WHERE properties.property_id = selected_property_id
  ) THEN
    SELECT address_id INTO selected_address_id
    FROM property_addresses address
    WHERE address.property_id = selected_property_id
      AND address.address_type = 'site'
      AND address.is_current
      AND address.normalized_address = canonical_address;

    IF selected_address_id IS NULL THEN
      UPDATE property_addresses
      SET is_current = false,
          effective_to = actual_observed_at::date
      WHERE property_addresses.property_id = selected_property_id
        AND address_type = 'site'
        AND is_current;

      INSERT INTO property_addresses (
        property_id, address_type, raw_address, normalized_address, street_number,
        street_direction, street_name, street_suffix, unit_number, city,
        state_code, postal_code, plus4, data_source_id, effective_from, is_current
      )
      VALUES (
        selected_property_id, 'site', normalized_record#>>'{address,raw}',
        canonical_address, normalized_record#>>'{address,streetNumber}',
        normalized_record#>>'{address,streetDirection}',
        normalized_record#>>'{address,streetName}',
        normalized_record#>>'{address,streetSuffix}',
        normalized_record#>>'{address,unitNumber}',
        normalized_record#>>'{address,city}', state_code,
        normalized_record#>>'{address,postalCode}',
        normalized_record#>>'{address,plus4}', actual_source_id,
        actual_observed_at::date, true
      )
      RETURNING address_id INTO selected_address_id;
    END IF;

    UPDATE properties
    SET canonical_address_id = selected_address_id,
        normalized_address = canonical_address,
        street_number = normalized_record#>>'{address,streetNumber}',
        street_name = normalized_record#>>'{address,streetName}',
        unit_number = normalized_record#>>'{address,unitNumber}',
        city = normalized_record#>>'{address,city}',
        postal_code = normalized_record#>>'{address,postalCode}',
        canonical_address_observed_at = actual_observed_at
    WHERE properties.property_id = selected_property_id;
  END IF;

  INSERT INTO property_physical_history (
    property_id, data_source_id, effective_date, recorded_at, property_type,
    bedrooms, bathrooms, building_sqft, lot_sqft, year_built, raw_attributes,
    confidence_score, raw_record_id, raw_record_ingested_at
  )
  VALUES (
    selected_property_id, actual_source_id, actual_observed_at::date, actual_observed_at,
    normalized_record->>'propertyType', NULLIF(normalized_record->>'bedrooms', '')::numeric,
    NULLIF(normalized_record->>'bathrooms', '')::numeric,
    NULLIF(normalized_record->>'buildingSqft', '')::integer,
    NULLIF(normalized_record->>'lotSqft', '')::integer,
    NULLIF(normalized_record->>'yearBuilt', '')::integer,
    normalized_record - ARRAY[
      'rawRecordId', 'rawRecordIngestedAt', 'dataSourceId', 'ingestionJobId',
      'sourceRecordHash', 'profileId'
    ],
    confidence, requested_raw_id, requested_raw_ingested_at
  )
  ON CONFLICT (raw_record_id, raw_record_ingested_at) WHERE raw_record_id IS NOT NULL
  DO NOTHING;

  UPDATE properties
  SET property_type = normalized_record->>'propertyType',
      year_built = NULLIF(normalized_record->>'yearBuilt', '')::integer,
      bedrooms = NULLIF(normalized_record->>'bedrooms', '')::numeric,
      bathrooms = NULLIF(normalized_record->>'bathrooms', '')::numeric,
      building_sqft = NULLIF(normalized_record->>'buildingSqft', '')::integer,
      lot_sqft = NULLIF(normalized_record->>'lotSqft', '')::integer,
      canonical_physical_observed_at = actual_observed_at
  WHERE properties.property_id = selected_property_id
    AND (
      canonical_physical_observed_at IS NULL
      OR actual_observed_at >= canonical_physical_observed_at
    );

  UPDATE properties
  SET last_seen_at = GREATEST(last_seen_at, actual_observed_at),
      data_confidence_score = GREATEST(data_confidence_score, confidence),
      updated_at = clock_timestamp()
  WHERE properties.property_id = selected_property_id;

  INSERT INTO canonical_property_source_links (
    property_id, data_source_id, source_record_hash, source_record_key,
    raw_record_id, raw_record_ingested_at, normalization_profile_id,
    match_decision, match_method, match_score, match_reasons,
    first_observed_at, last_observed_at
  )
  VALUES (
    selected_property_id, actual_source_id, actual_source_hash, actual_source_key,
    requested_raw_id, requested_raw_ingested_at, requested_profile_id,
    decision, method, score, match_result->'reasons',
    actual_observed_at, actual_observed_at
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
  SELECT selected_property_id, actual_source_id, requested_raw_id,
         requested_raw_ingested_at, field.key, field.value, confidence, actual_observed_at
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
  WHERE raw_record_id = requested_raw_id
    AND ingested_at = requested_raw_ingested_at;

  RETURN QUERY SELECT selected_property_id, decision;
END;
$$;

CREATE OR REPLACE FUNCTION find_property_resolution_candidates_batch(
  requested_records jsonb,
  requested_limit integer DEFAULT 25
)
RETURNS TABLE (
  record_index integer,
  property_id uuid,
  county_fips text,
  apn text,
  normalized_address text,
  street_number text,
  postal_code text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
BEGIN
  IF NOT pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER') THEN
    RAISE EXCEPTION 'ingestion role membership is required';
  END IF;
  IF jsonb_typeof(requested_records) <> 'array'
     OR jsonb_array_length(requested_records) > 1000 THEN
    RAISE EXCEPTION 'candidate batch must be an array of at most 1000 records';
  END IF;
  RETURN QUERY
  SELECT (item.ordinality - 1)::integer, candidate.*
  FROM jsonb_array_elements(requested_records) WITH ORDINALITY item(record, ordinality)
  CROSS JOIN LATERAL find_property_resolution_candidates(
    item.record->>'countyFips',
    NULLIF(item.record->>'apn', ''),
    item.record#>>'{address,normalized}',
    item.record#>>'{address,postalCode}',
    item.record#>>'{address,streetNumber}',
    requested_limit
  ) candidate;
END;
$$;

CREATE OR REPLACE FUNCTION persist_normalized_property_records(requested_items jsonb)
RETURNS TABLE (record_index integer, property_id uuid, outcome text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
BEGIN
  IF NOT pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER') THEN
    RAISE EXCEPTION 'ingestion role membership is required';
  END IF;
  IF jsonb_typeof(requested_items) <> 'array'
     OR jsonb_array_length(requested_items) > 1000 THEN
    RAISE EXCEPTION 'persistence batch must be an array of at most 1000 items';
  END IF;
  RETURN QUERY
  SELECT (item.ordinality - 1)::integer, persisted.property_id, persisted.outcome
  FROM jsonb_array_elements(requested_items) WITH ORDINALITY item(value, ordinality)
  CROSS JOIN LATERAL persist_normalized_property_record(
    item.value->'record', item.value->'decision'
  ) persisted;
END;
$$;

CREATE OR REPLACE FUNCTION mark_raw_records_normalization_failed(requested_failures jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
DECLARE
  affected integer;
BEGIN
  IF NOT pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER') THEN
    RAISE EXCEPTION 'ingestion role membership is required';
  END IF;
  IF jsonb_typeof(requested_failures) <> 'array'
     OR jsonb_array_length(requested_failures) > 1000
     OR EXISTS (
       SELECT 1
       FROM jsonb_array_elements(requested_failures) failure
       WHERE failure->>'errorType' !~ '^[A-Za-z][A-Za-z0-9_.:-]{0,99}$'
     ) THEN
    RAISE EXCEPTION 'failure batch is invalid or exceeds 1000 items';
  END IF;

  UPDATE raw_source_records raw
  SET processing_status = 'failed',
      processed_at = clock_timestamp(),
      error_detail = jsonb_build_object('type', failure.value->>'errorType')
  FROM jsonb_array_elements(requested_failures) failure(value)
  WHERE raw.raw_record_id = (failure.value->>'rawRecordId')::uuid
    AND raw.ingested_at = (failure.value->>'rawRecordIngestedAt')::timestamptz;
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$$;

REVOKE ALL ON FUNCTION
  normalization_field_mappings_valid(jsonb),
  find_property_resolution_candidates_batch(jsonb, integer),
  persist_normalized_property_records(jsonb),
  mark_raw_records_normalization_failed(jsonb)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  find_property_resolution_candidates_batch(jsonb, integer),
  persist_normalized_property_records(jsonb),
  mark_raw_records_normalization_failed(jsonb)
TO eagleeye_ingestion;

COMMIT;
