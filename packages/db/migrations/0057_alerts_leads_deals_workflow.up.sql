CREATE TABLE alerts (
  alert_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  agent_alert_outbox_id uuid NOT NULL UNIQUE
    REFERENCES acquisition_agent_alert_outbox(agent_alert_outbox_id) ON DELETE RESTRICT,
  agent_property_work_id uuid NOT NULL
    REFERENCES acquisition_agent_property_work(agent_property_work_id) ON DELETE RESTRICT,
  score_profile_version_id uuid NOT NULL
    REFERENCES score_profile_versions(score_profile_version_id) ON DELETE RESTRICT,
  lead_id uuid,
  alert_type text NOT NULL DEFAULT 'investment_opportunity'
    CHECK (alert_type IN ('investment_opportunity', 'material_change', 'review_required')),
  status text NOT NULL DEFAULT 'unread' CHECK (status IN ('unread', 'read', 'dismissed')),
  severity text NOT NULL CHECK (severity IN ('medium', 'high', 'critical')),
  score numeric(6,3) NOT NULL CHECK (score BETWEEN 0 AND 100),
  confidence_score numeric(5,4) NOT NULL CHECK (confidence_score BETWEEN 0 AND 1),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  reason jsonb NOT NULL CHECK (jsonb_typeof(reason) = 'object'),
  read_at timestamptz,
  dismissed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
  CHECK ((status = 'read') = (read_at IS NOT NULL)),
  CHECK ((status = 'dismissed') = (dismissed_at IS NOT NULL))
);

CREATE TABLE alert_subscriptions (
  alert_subscription_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  user_id uuid NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('in_app', 'email', 'webhook')),
  destination_ref text CHECK (
    destination_ref IS NULL OR
    (length(destination_ref) BETWEEN 1 AND 255 AND destination_ref !~ '[[:space:]]')
  ),
  minimum_severity text NOT NULL DEFAULT 'high'
    CHECK (minimum_severity IN ('medium', 'high', 'critical')),
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (tenant_id, user_id, channel),
  CHECK (channel = 'in_app' OR destination_ref IS NOT NULL)
);

CREATE TABLE alert_delivery_outbox (
  alert_delivery_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  alert_id uuid NOT NULL REFERENCES alerts(alert_id) ON DELETE CASCADE,
  alert_subscription_id uuid NOT NULL
    REFERENCES alert_subscriptions(alert_subscription_id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('email', 'webhook')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'delivering', 'delivered', 'retryable', 'failed')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 10),
  available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_generation bigint NOT NULL DEFAULT 0 CHECK (lease_generation >= 0),
  lease_expires_at timestamptz,
  delivered_at timestamptz,
  last_error_code text CHECK (last_error_code IS NULL OR last_error_code ~ '^[a-z0-9_]{1,64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (alert_id, alert_subscription_id)
);

ALTER TABLE leads
  ADD COLUMN source_agent_work_id uuid
    REFERENCES acquisition_agent_property_work(agent_property_work_id) ON DELETE RESTRICT,
  ADD COLUMN score_profile_version_id uuid
    REFERENCES score_profile_versions(score_profile_version_id) ON DELETE RESTRICT,
  ADD COLUMN confidence_score numeric(5,4)
    CHECK (confidence_score IS NULL OR confidence_score BETWEEN 0 AND 1),
  ADD COLUMN version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
  ADD CONSTRAINT leads_status_check
    CHECK (lead_status IN ('new', 'qualified', 'under_review', 'converted', 'dismissed')),
  ADD CONSTRAINT leads_priority_check
    CHECK (priority IS NULL OR priority IN ('low', 'medium', 'high', 'critical')),
  ADD CONSTRAINT leads_score_check
    CHECK (current_score IS NULL OR current_score BETWEEN 0 AND 100);

CREATE UNIQUE INDEX uq_leads_source_agent_work
  ON leads(source_agent_work_id) WHERE source_agent_work_id IS NOT NULL;

ALTER TABLE alerts
  ADD CONSTRAINT alerts_lead_fk FOREIGN KEY (lead_id) REFERENCES leads(lead_id) ON DELETE SET NULL;

ALTER TABLE deals
  ADD COLUMN version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
  ADD CONSTRAINT deals_stage_check CHECK (
    deal_stage IN (
      'underwriting', 'due_diligence', 'offer_preparation', 'offer_submitted',
      'under_contract', 'closing', 'acquired', 'lost', 'withdrawn'
    )
  ),
  ADD CONSTRAINT deals_acquisition_status_check CHECK (
    acquisition_status IS NULL OR
    acquisition_status IN ('active', 'on_hold', 'won', 'lost', 'withdrawn')
  ),
  ADD CONSTRAINT deals_price_check CHECK (
    (target_offer_price IS NULL OR target_offer_price >= 0) AND
    (approved_offer_price IS NULL OR approved_offer_price >= 0) AND
    (submitted_offer_price IS NULL OR submitted_offer_price >= 0) AND
    (accepted_price IS NULL OR accepted_price >= 0)
  );

CREATE UNIQUE INDEX uq_deals_active_lead
  ON deals(lead_id)
  WHERE deal_stage NOT IN ('acquired', 'lost', 'withdrawn');

ALTER TABLE workflow_tasks
  ADD COLUMN version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
  ADD CONSTRAINT workflow_tasks_status_check
    CHECK (status IN ('open', 'in_progress', 'blocked', 'completed', 'cancelled')),
  ADD CONSTRAINT workflow_tasks_priority_check
    CHECK (priority IS NULL OR priority IN ('low', 'medium', 'high', 'critical')),
  ADD CONSTRAINT workflow_tasks_parent_check
    CHECK (deal_id IS NOT NULL OR property_id IS NOT NULL),
  ADD CONSTRAINT workflow_tasks_completion_check
    CHECK ((status = 'completed') = (completed_at IS NOT NULL));

CREATE TABLE lead_events (
  lead_event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  lead_id uuid NOT NULL REFERENCES leads(lead_id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (
    event_type IN ('created', 'score_updated', 'assigned', 'status_changed', 'priority_changed')
  ),
  previous_value jsonb,
  new_value jsonb NOT NULL CHECK (jsonb_typeof(new_value) = 'object'),
  actor_user_id uuid REFERENCES users(user_id),
  automated boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE deal_stage_events (
  deal_stage_event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  deal_id uuid NOT NULL REFERENCES deals(deal_id) ON DELETE CASCADE,
  previous_stage text,
  new_stage text NOT NULL,
  reason text CHECK (reason IS NULL OR length(reason) <= 1000),
  actor_user_id uuid NOT NULL REFERENCES users(user_id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE workflow_task_events (
  workflow_task_event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  task_id uuid NOT NULL REFERENCES workflow_tasks(task_id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('created', 'updated', 'completed', 'cancelled')),
  changes jsonb NOT NULL CHECK (jsonb_typeof(changes) = 'object'),
  actor_user_id uuid NOT NULL REFERENCES users(user_id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE investment_review_cases (
  investment_review_case_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  lead_id uuid REFERENCES leads(lead_id) ON DELETE CASCADE,
  review_type text NOT NULL CHECK (
    review_type IN ('investment_score', 'renovation', 'identity', 'risk', 'offer')
  ),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_review', 'approved', 'rejected', 'inspection_required', 'cancelled')),
  priority text NOT NULL DEFAULT 'medium'
    CHECK (priority IN ('low', 'medium', 'high', 'critical')),
  assigned_to_user_id uuid REFERENCES users(user_id),
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(evidence) = 'object'),
  decision_notes text CHECK (decision_notes IS NULL OR length(decision_notes) <= 4000),
  decided_by_user_id uuid REFERENCES users(user_id),
  decided_at timestamptz,
  due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
  CHECK (
    (status IN ('approved', 'rejected', 'inspection_required')) =
    (decided_by_user_id IS NOT NULL AND decided_at IS NOT NULL)
  )
);

CREATE INDEX idx_alerts_tenant_status_created
  ON alerts(tenant_id, status, created_at DESC, alert_id DESC);
CREATE INDEX idx_alert_deliveries_claim
  ON alert_delivery_outbox(status, available_at, alert_delivery_id)
  WHERE status IN ('pending', 'retryable');
CREATE INDEX idx_lead_events_lead_created
  ON lead_events(lead_id, created_at, lead_event_id);
CREATE INDEX idx_deal_events_deal_created
  ON deal_stage_events(deal_id, created_at, deal_stage_event_id);
CREATE INDEX idx_workflow_tasks_tenant_status_due
  ON workflow_tasks(tenant_id, status, due_at, task_id);
CREATE INDEX idx_review_cases_tenant_status_priority
  ON investment_review_cases(tenant_id, status, priority, due_at, investment_review_case_id);

ALTER TABLE alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE alert_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE alert_delivery_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE deal_stage_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE investment_review_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE alerts FORCE ROW LEVEL SECURITY;
ALTER TABLE alert_subscriptions FORCE ROW LEVEL SECURITY;
ALTER TABLE alert_delivery_outbox FORCE ROW LEVEL SECURITY;
ALTER TABLE lead_events FORCE ROW LEVEL SECURITY;
ALTER TABLE deal_stage_events FORCE ROW LEVEL SECURITY;
ALTER TABLE workflow_task_events FORCE ROW LEVEL SECURITY;
ALTER TABLE investment_review_cases FORCE ROW LEVEL SECURITY;

CREATE POLICY alerts_tenant ON alerts
  USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY alert_subscriptions_tenant ON alert_subscriptions
  USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY alert_delivery_outbox_tenant ON alert_delivery_outbox
  USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY lead_events_tenant ON lead_events
  USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY deal_stage_events_tenant ON deal_stage_events
  USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY workflow_task_events_tenant ON workflow_task_events
  USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY investment_review_cases_tenant ON investment_review_cases
  USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id());

CREATE OR REPLACE FUNCTION materialize_agent_alerts(
  requested_cycle_id uuid,
  requested_limit integer
)
RETURNS TABLE(alerts_created integer, leads_created integer, deliveries_created integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  candidate record;
  selected_score property_scores%ROWTYPE;
  selected_lead_id uuid;
  selected_alert_id uuid;
  created_lead boolean;
  alert_total integer := 0;
  lead_total integer := 0;
  delivery_total integer := 0;
  inserted_count integer;
BEGIN
  IF requested_limit NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'alert materialization limit must be between 1 and 1000';
  END IF;
  FOR candidate IN
    SELECT outbox.*
    FROM acquisition_agent_alert_outbox outbox
    JOIN acquisition_agent_property_work work
      ON work.agent_property_work_id = outbox.agent_property_work_id
    WHERE outbox.status = 'pending' AND outbox.available_at <= clock_timestamp()
      AND work.agent_cycle_id = requested_cycle_id
    ORDER BY outbox.available_at, outbox.agent_alert_outbox_id
    FOR UPDATE SKIP LOCKED
    LIMIT requested_limit
  LOOP
    selected_alert_id := NULL;
    SELECT score.* INTO selected_score
    FROM property_scores score
    WHERE score.property_score_id = (
        SELECT (stage.output ->> 'propertyScoreId')::uuid
        FROM acquisition_agent_stage_runs stage
        WHERE stage.agent_property_work_id = candidate.agent_property_work_id
          AND stage.stage_name = 'rank'
      )
      AND score.tenant_id = candidate.tenant_id
      AND score.property_id = candidate.property_id
      AND score.score_profile_version_id = candidate.score_profile_version_id
      AND score.decision = 'pursue'
    ORDER BY score.scored_at DESC, score.property_score_id DESC
    LIMIT 1;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ranked score evidence is unavailable for alert materialization';
    END IF;

    created_lead := false;
    INSERT INTO leads (
      tenant_id, property_id, lead_status, priority, current_score, confidence_score,
      source_reason, source_agent_work_id, score_profile_version_id
    ) VALUES (
      candidate.tenant_id, candidate.property_id, 'new',
      CASE WHEN selected_score.unified_score >= 90 THEN 'critical' ELSE 'high' END,
      selected_score.unified_score, selected_score.confidence_score,
      'Autonomous investment opportunity', candidate.agent_property_work_id,
      candidate.score_profile_version_id
    )
    ON CONFLICT (tenant_id, property_id) DO UPDATE
      SET current_score = EXCLUDED.current_score,
          confidence_score = EXCLUDED.confidence_score,
          score_profile_version_id = EXCLUDED.score_profile_version_id,
          source_agent_work_id = COALESCE(leads.source_agent_work_id, EXCLUDED.source_agent_work_id),
          priority = CASE
            WHEN leads.priority = 'critical' THEN leads.priority ELSE EXCLUDED.priority END,
          lead_status = CASE
            WHEN leads.lead_status = 'dismissed' THEN 'under_review' ELSE leads.lead_status END,
          updated_at = clock_timestamp(),
          version = leads.version + 1
    RETURNING lead_id, (xmax = 0) INTO selected_lead_id, created_lead;

    INSERT INTO alerts (
      tenant_id, property_id, agent_alert_outbox_id, agent_property_work_id,
      score_profile_version_id, lead_id, severity, score, confidence_score, title, reason
    ) VALUES (
      candidate.tenant_id, candidate.property_id, candidate.agent_alert_outbox_id,
      candidate.agent_property_work_id, candidate.score_profile_version_id, selected_lead_id,
      CASE WHEN selected_score.unified_score >= 90 THEN 'critical' ELSE 'high' END,
      selected_score.unified_score, selected_score.confidence_score,
      'New investment opportunity',
      jsonb_build_object(
        'propertyScoreId', selected_score.property_score_id,
        'decision', selected_score.decision,
        'categoryScores', selected_score.category_scores,
        'explanation', selected_score.explanation
      )
    )
    ON CONFLICT (agent_alert_outbox_id) DO NOTHING
    RETURNING alert_id INTO selected_alert_id;

    IF selected_alert_id IS NOT NULL THEN
      alert_total := alert_total + 1;
      IF created_lead THEN lead_total := lead_total + 1; END IF;
      INSERT INTO lead_events (
        tenant_id, lead_id, event_type, new_value, automated
      ) VALUES (
        candidate.tenant_id, selected_lead_id,
        CASE WHEN created_lead THEN 'created' ELSE 'score_updated' END,
        jsonb_build_object(
          'score', selected_score.unified_score,
          'confidence', selected_score.confidence_score,
          'agentPropertyWorkId', candidate.agent_property_work_id
        ),
        true
      );
      INSERT INTO alert_delivery_outbox (
        tenant_id, alert_id, alert_subscription_id, channel
      )
      SELECT subscription.tenant_id, selected_alert_id,
        subscription.alert_subscription_id, subscription.channel
      FROM alert_subscriptions subscription
      WHERE subscription.tenant_id = candidate.tenant_id
        AND subscription.enabled
        AND subscription.channel IN ('email', 'webhook')
        AND CASE subscription.minimum_severity
          WHEN 'critical' THEN selected_score.unified_score >= 90
          WHEN 'high' THEN selected_score.unified_score >= 70
          ELSE true
        END
      ON CONFLICT (alert_id, alert_subscription_id) DO NOTHING;
      GET DIAGNOSTICS inserted_count = ROW_COUNT;
      delivery_total := delivery_total + inserted_count;
    END IF;
    UPDATE acquisition_agent_alert_outbox
    SET status = 'published', published_at = clock_timestamp()
    WHERE agent_alert_outbox_id = candidate.agent_alert_outbox_id;
  END LOOP;
  SELECT count(*)::integer, count(DISTINCT alert.lead_id)::integer
    INTO alert_total, lead_total
  FROM alerts alert
  JOIN acquisition_agent_property_work work
    ON work.agent_property_work_id = alert.agent_property_work_id
  WHERE work.agent_cycle_id = requested_cycle_id;
  SELECT count(*)::integer INTO delivery_total
  FROM alert_delivery_outbox delivery
  JOIN alerts alert ON alert.alert_id = delivery.alert_id
  JOIN acquisition_agent_property_work work
    ON work.agent_property_work_id = alert.agent_property_work_id
  WHERE work.agent_cycle_id = requested_cycle_id;
  RETURN QUERY SELECT alert_total, lead_total, delivery_total;
END;
$$;

CREATE OR REPLACE FUNCTION transition_deal_stage(
  requested_deal_id uuid,
  requested_expected_version bigint,
  requested_new_stage text,
  requested_reason text,
  requested_actor_user_id uuid
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected deals%ROWTYPE;
  allowed boolean;
BEGIN
  SELECT * INTO selected FROM deals WHERE deal_id = requested_deal_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'deal not found'; END IF;
  IF selected.tenant_id <> app_current_tenant_id() THEN RAISE EXCEPTION 'deal not found'; END IF;
  IF selected.version <> requested_expected_version THEN RAISE EXCEPTION 'deal version conflict'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM users user_account
    WHERE user_account.user_id = requested_actor_user_id
      AND user_account.tenant_id = selected.tenant_id
      AND user_account.status = 'active'
  ) THEN RAISE EXCEPTION 'invalid deal actor'; END IF;
  allowed := CASE selected.deal_stage
    WHEN 'underwriting' THEN requested_new_stage IN ('due_diligence', 'withdrawn')
    WHEN 'due_diligence' THEN requested_new_stage IN ('offer_preparation', 'withdrawn')
    WHEN 'offer_preparation' THEN requested_new_stage IN ('offer_submitted', 'withdrawn')
    WHEN 'offer_submitted' THEN requested_new_stage IN ('under_contract', 'lost', 'withdrawn')
    WHEN 'under_contract' THEN requested_new_stage IN ('closing', 'lost')
    WHEN 'closing' THEN requested_new_stage IN ('acquired', 'lost')
    ELSE false
  END;
  IF NOT allowed THEN RAISE EXCEPTION 'invalid deal stage transition'; END IF;
  UPDATE deals SET
    deal_stage = requested_new_stage,
    acquisition_status = CASE
      WHEN requested_new_stage = 'acquired' THEN 'won'
      WHEN requested_new_stage = 'lost' THEN 'lost'
      WHEN requested_new_stage = 'withdrawn' THEN 'withdrawn'
      ELSE 'active'
    END,
    version = version + 1,
    updated_at = clock_timestamp()
  WHERE deal_id = requested_deal_id;
  INSERT INTO deal_stage_events(
    tenant_id, deal_id, previous_stage, new_stage, reason, actor_user_id
  ) VALUES (
    selected.tenant_id, requested_deal_id, selected.deal_stage, requested_new_stage,
    requested_reason, requested_actor_user_id
  );
  RETURN selected.version + 1;
END;
$$;

CREATE OR REPLACE FUNCTION workflow_history_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'workflow history is immutable';
END;
$$;
CREATE TRIGGER trg_lead_events_immutable
  BEFORE UPDATE OR DELETE ON lead_events FOR EACH ROW EXECUTE FUNCTION workflow_history_immutable();
CREATE TRIGGER trg_deal_stage_events_immutable
  BEFORE UPDATE OR DELETE ON deal_stage_events FOR EACH ROW EXECUTE FUNCTION workflow_history_immutable();
CREATE TRIGGER trg_workflow_task_events_immutable
  BEFORE UPDATE OR DELETE ON workflow_task_events FOR EACH ROW EXECUTE FUNCTION workflow_history_immutable();

CREATE OR REPLACE FUNCTION validate_workflow_tenant_links()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  row_data jsonb := to_jsonb(NEW);
  row_tenant_id uuid := (row_data ->> 'tenant_id')::uuid;
BEGIN
  IF TG_TABLE_NAME = 'alert_subscriptions' AND NOT EXISTS (
    SELECT 1 FROM users item
    WHERE item.user_id = (row_data ->> 'user_id')::uuid
      AND item.tenant_id = row_tenant_id
  ) THEN
    RAISE EXCEPTION 'alert subscription user must belong to tenant';
  ELSIF TG_TABLE_NAME = 'leads'
    AND row_data ->> 'assigned_to_user_id' IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM users item
      WHERE item.user_id = (row_data ->> 'assigned_to_user_id')::uuid
        AND item.tenant_id = row_tenant_id
    ) THEN
    RAISE EXCEPTION 'lead assignee must belong to tenant';
  ELSIF TG_TABLE_NAME = 'deals' AND NOT EXISTS (
    SELECT 1 FROM leads item
    WHERE item.lead_id = (row_data ->> 'lead_id')::uuid
      AND item.tenant_id = row_tenant_id
      AND item.property_id = (row_data ->> 'property_id')::uuid
  ) THEN
    RAISE EXCEPTION 'deal lead and property must belong to tenant';
  ELSIF TG_TABLE_NAME = 'deals'
    AND row_data ->> 'owner_user_id' IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM users item
      WHERE item.user_id = (row_data ->> 'owner_user_id')::uuid
        AND item.tenant_id = row_tenant_id
    ) THEN
    RAISE EXCEPTION 'deal owner must belong to tenant';
  ELSIF TG_TABLE_NAME = 'workflow_tasks' AND (
    NOT EXISTS (
      SELECT 1 FROM users item
      WHERE item.user_id = (row_data ->> 'created_by_user_id')::uuid
        AND item.tenant_id = row_tenant_id
    )
    OR (
      row_data ->> 'assigned_to_user_id' IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM users item
        WHERE item.user_id = (row_data ->> 'assigned_to_user_id')::uuid
          AND item.tenant_id = row_tenant_id
      )
    )
    OR (
      row_data ->> 'deal_id' IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM deals item
        WHERE item.deal_id = (row_data ->> 'deal_id')::uuid
          AND item.tenant_id = row_tenant_id
      )
    )
  ) THEN
    RAISE EXCEPTION 'workflow task references must belong to tenant';
  ELSIF TG_TABLE_NAME = 'investment_review_cases' AND (
    (
      row_data ->> 'lead_id' IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM leads item
        WHERE item.lead_id = (row_data ->> 'lead_id')::uuid
          AND item.tenant_id = row_tenant_id
          AND item.property_id = (row_data ->> 'property_id')::uuid
      )
    )
    OR (
      row_data ->> 'assigned_to_user_id' IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM users item
        WHERE item.user_id = (row_data ->> 'assigned_to_user_id')::uuid
          AND item.tenant_id = row_tenant_id
      )
    )
    OR (
      row_data ->> 'decided_by_user_id' IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM users item
        WHERE item.user_id = (row_data ->> 'decided_by_user_id')::uuid
          AND item.tenant_id = row_tenant_id
      )
    )
  ) THEN
    RAISE EXCEPTION 'review references must belong to tenant';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_alert_subscriptions_tenant_links
  BEFORE INSERT OR UPDATE ON alert_subscriptions
  FOR EACH ROW EXECUTE FUNCTION validate_workflow_tenant_links();
CREATE TRIGGER trg_leads_tenant_links
  BEFORE INSERT OR UPDATE ON leads
  FOR EACH ROW EXECUTE FUNCTION validate_workflow_tenant_links();
CREATE TRIGGER trg_deals_tenant_links
  BEFORE INSERT OR UPDATE ON deals
  FOR EACH ROW EXECUTE FUNCTION validate_workflow_tenant_links();
CREATE TRIGGER trg_workflow_tasks_tenant_links
  BEFORE INSERT OR UPDATE ON workflow_tasks
  FOR EACH ROW EXECUTE FUNCTION validate_workflow_tenant_links();
CREATE TRIGGER trg_investment_review_cases_tenant_links
  BEFORE INSERT OR UPDATE ON investment_review_cases
  FOR EACH ROW EXECUTE FUNCTION validate_workflow_tenant_links();

REVOKE ALL ON TABLE alerts, alert_subscriptions, alert_delivery_outbox, lead_events,
  deal_stage_events, workflow_task_events, investment_review_cases FROM PUBLIC;
GRANT SELECT, UPDATE ON TABLE alerts TO eagleeye_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE alert_subscriptions, workflow_tasks,
  investment_review_cases TO eagleeye_runtime;
GRANT SELECT ON TABLE lead_events, deal_stage_events, workflow_task_events TO eagleeye_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE leads TO eagleeye_runtime;
GRANT SELECT, INSERT ON TABLE deals TO eagleeye_runtime;
GRANT INSERT ON TABLE lead_events, deal_stage_events, workflow_task_events TO eagleeye_runtime;
REVOKE DELETE ON TABLE alerts, leads, deals, workflow_tasks, investment_review_cases
  FROM eagleeye_runtime;
REVOKE UPDATE ON TABLE deals FROM eagleeye_runtime;
GRANT EXECUTE ON FUNCTION transition_deal_stage(uuid, bigint, text, text, uuid)
  TO eagleeye_runtime;

REVOKE ALL ON FUNCTION materialize_agent_alerts(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION materialize_agent_alerts(uuid, integer) TO eagleeye_agent;
