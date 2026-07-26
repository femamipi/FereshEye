DROP FUNCTION finish_agent_cycle(uuid, bigint, text);
DROP FUNCTION get_agent_cycle_result(uuid);
DROP FUNCTION fail_agent_cycle(uuid, bigint, text, text);
DROP FUNCTION renew_agent_cycle(uuid, bigint, text, integer);
DROP FUNCTION IF EXISTS fail_agent_property_work(uuid, bigint, text, text, text, boolean);
DROP FUNCTION IF EXISTS fail_agent_property_work(uuid, bigint, text, text, boolean);
DROP FUNCTION IF EXISTS resolve_agent_intelligence_stage(uuid, bigint, text, text, timestamptz);
DROP FUNCTION IF EXISTS resolve_agent_intelligence_stage(uuid, text, text, timestamptz);
DROP FUNCTION complete_agent_property_work(uuid, bigint, text, text, boolean);
DROP FUNCTION record_agent_stage(uuid, bigint, text, text, text, jsonb);
DROP FUNCTION IF EXISTS renew_agent_property_work(uuid, bigint, text, integer);
DROP FUNCTION claim_agent_property_work(uuid, text, bigint, integer, integer);
DROP FUNCTION start_agent_cycle(uuid, uuid, text, integer);
DROP TABLE acquisition_agent_alert_outbox;
DROP TABLE acquisition_agent_stage_runs;
DROP TABLE acquisition_agent_property_work;
DROP TABLE acquisition_agent_cycles;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eagleeye_agent') THEN
    DROP ROLE eagleeye_agent;
  END IF;
END
$$;
