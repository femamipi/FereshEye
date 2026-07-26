DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM properties property
    JOIN counties county ON county.county_id = property.county_id
    JOIN states state ON state.state_id = property.state_id
    WHERE county.state_id <> property.state_id
       OR state.state_code <> property.state_code
  ) THEN
    RAISE EXCEPTION
      'Cannot enforce property jurisdiction integrity: inconsistent state/county records exist';
  END IF;
END;
$$;

ALTER TABLE states
  ADD CONSTRAINT uq_states_id_code UNIQUE (state_id, state_code);

ALTER TABLE counties
  ADD CONSTRAINT uq_counties_id_state UNIQUE (county_id, state_id);

ALTER TABLE properties
  ADD CONSTRAINT fk_properties_state_code
    FOREIGN KEY (state_id, state_code)
    REFERENCES states(state_id, state_code),
  ADD CONSTRAINT fk_properties_county_state
    FOREIGN KEY (county_id, state_id)
    REFERENCES counties(county_id, state_id);
