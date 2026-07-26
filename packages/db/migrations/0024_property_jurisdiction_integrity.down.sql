ALTER TABLE properties
  DROP CONSTRAINT fk_properties_county_state,
  DROP CONSTRAINT fk_properties_state_code;

ALTER TABLE counties DROP CONSTRAINT uq_counties_id_state;
ALTER TABLE states DROP CONSTRAINT uq_states_id_code;
