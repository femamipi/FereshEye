BEGIN;

CREATE INDEX idx_orchestration_outbox_job_active
  ON orchestration_outbox(orchestration_job_id, message_type)
  WHERE status IN ('pending', 'publishing');

COMMIT;
