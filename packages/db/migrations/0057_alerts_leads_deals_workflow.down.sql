DROP FUNCTION IF EXISTS materialize_agent_alerts(uuid, integer);
DROP FUNCTION IF EXISTS materialize_agent_alerts(integer);
REVOKE EXECUTE ON FUNCTION transition_deal_stage(uuid, bigint, text, text, uuid)
  FROM eagleeye_runtime;
DROP FUNCTION transition_deal_stage(uuid, bigint, text, text, uuid);
DROP TRIGGER trg_investment_review_cases_tenant_links ON investment_review_cases;
DROP TRIGGER trg_workflow_tasks_tenant_links ON workflow_tasks;
DROP TRIGGER trg_deals_tenant_links ON deals;
DROP TRIGGER trg_leads_tenant_links ON leads;
DROP TRIGGER trg_alert_subscriptions_tenant_links ON alert_subscriptions;
DROP FUNCTION validate_workflow_tenant_links();
DROP TRIGGER trg_workflow_task_events_immutable ON workflow_task_events;
DROP TRIGGER trg_deal_stage_events_immutable ON deal_stage_events;
DROP TRIGGER trg_lead_events_immutable ON lead_events;
DROP FUNCTION workflow_history_immutable();
DROP TABLE investment_review_cases;
DROP TABLE workflow_task_events;
DROP TABLE deal_stage_events;
DROP TABLE lead_events;
DROP INDEX idx_workflow_tasks_tenant_status_due;
ALTER TABLE workflow_tasks
  DROP CONSTRAINT workflow_tasks_completion_check,
  DROP CONSTRAINT workflow_tasks_parent_check,
  DROP CONSTRAINT workflow_tasks_priority_check,
  DROP CONSTRAINT workflow_tasks_status_check,
  DROP COLUMN version;
DROP INDEX uq_deals_active_lead;
ALTER TABLE deals
  DROP CONSTRAINT deals_price_check,
  DROP CONSTRAINT deals_acquisition_status_check,
  DROP CONSTRAINT deals_stage_check,
  DROP COLUMN version;
ALTER TABLE alerts DROP CONSTRAINT alerts_lead_fk;
DROP INDEX uq_leads_source_agent_work;
ALTER TABLE leads
  DROP CONSTRAINT leads_score_check,
  DROP CONSTRAINT leads_priority_check,
  DROP CONSTRAINT leads_status_check,
  DROP COLUMN version,
  DROP COLUMN confidence_score,
  DROP COLUMN score_profile_version_id,
  DROP COLUMN source_agent_work_id;
DROP TABLE alert_delivery_outbox;
DROP TABLE alert_subscriptions;
DROP TABLE alerts;
