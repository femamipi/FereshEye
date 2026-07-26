-- Production operations and database-boundary security for the Epic 2 schema.

CREATE TABLE property_snapshot_refreshes (
  property_snapshot_refresh_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  refresh_started_at timestamptz NOT NULL,
  refresh_completed_at timestamptz,
  refresh_mode text NOT NULL CHECK (refresh_mode IN ('initial', 'concurrent')),
  status text NOT NULL CHECK (status IN ('started', 'succeeded', 'failed')),
  error_detail text,
  refreshed_row_count bigint CHECK (refreshed_row_count IS NULL OR refreshed_row_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_property_snapshot_refreshes_latest
  ON property_snapshot_refreshes(refresh_started_at DESC);

-- Populate the view during migration so an upgraded deployment cannot serve an empty read model.
REFRESH MATERIALIZED VIEW current_property_snapshot;

INSERT INTO property_snapshot_refreshes (
  refresh_started_at,
  refresh_completed_at,
  refresh_mode,
  status,
  refreshed_row_count
)
SELECT now(), now(), 'initial', 'succeeded', count(*)
FROM current_property_snapshot;

-- Keep a bounded number of calendar partitions ahead of ingestion. Existing default-partition
-- rows are moved while the parent is locked, preventing inserts from racing an attach operation.
CREATE OR REPLACE FUNCTION ensure_raw_source_record_partitions(months_ahead integer DEFAULT 3)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  partition_start timestamptz;
  partition_end timestamptz;
  partition_name text;
BEGIN
  IF months_ahead < 0 OR months_ahead > 24 THEN
    RAISE EXCEPTION 'months_ahead must be between 0 and 24';
  END IF;

  LOCK TABLE raw_source_records IN ACCESS EXCLUSIVE MODE;

  FOR partition_start IN
    SELECT generate_series(
      date_trunc('month', now()),
      date_trunc('month', now()) + make_interval(months => months_ahead),
      interval '1 month'
    )
  LOOP
    partition_end := partition_start + interval '1 month';
    partition_name := format('raw_source_records_%s', to_char(partition_start, 'YYYY_MM'));

    IF to_regclass(partition_name) IS NULL THEN
      EXECUTE format(
        'CREATE TABLE %I (LIKE raw_source_records INCLUDING ALL)',
        partition_name
      );
      EXECUTE format(
        'INSERT INTO %I SELECT * FROM raw_source_records_default WHERE ingested_at >= $1 AND ingested_at < $2',
        partition_name
      ) USING partition_start, partition_end;
      DELETE FROM raw_source_records_default
      WHERE ingested_at >= partition_start AND ingested_at < partition_end;
      EXECUTE format(
        'ALTER TABLE raw_source_records ATTACH PARTITION %I FOR VALUES FROM (%L) TO (%L)',
        partition_name,
        partition_start,
        partition_end
      );
    END IF;
  END LOOP;
END;
$$;

SELECT ensure_raw_source_record_partitions(3);

CREATE TABLE data_retention_policies (
  data_retention_policy_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  data_category text NOT NULL UNIQUE,
  retention_period interval NOT NULL CHECK (retention_period > interval '0'),
  access_classification text NOT NULL CHECK (access_classification IN ('public_record', 'licensed', 'sensitive', 'restricted')),
  export_requires_approval boolean NOT NULL DEFAULT false,
  policy_notes text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO data_retention_policies (
  data_category,
  retention_period,
  access_classification,
  export_requires_approval,
  policy_notes
) VALUES
  ('owner_contact_and_address', interval '7 years', 'sensitive', true, 'Access is restricted to authorized acquisition workflows and exports require approval.'),
  ('probate_bankruptcy_and_legal', interval '7 years', 'sensitive', true, 'Public-record legal signals are retained only for documented investment, compliance, and audit purposes.'),
  ('licensed_listing_and_insurance', interval '3 years', 'licensed', true, 'Use, retention, and redistribution remain subject to the applicable source agreement.'),
  ('audit_and_data_access', interval '7 years', 'restricted', false, 'Audit records are append-only and retained for security and compliance investigations.')
ON CONFLICT (data_category) DO NOTHING;

CREATE OR REPLACE FUNCTION app_current_tenant_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION reject_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit records are append-only';
END;
$$;

CREATE TRIGGER audit_logs_append_only
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();

CREATE TRIGGER data_access_logs_append_only
  BEFORE UPDATE OR DELETE ON data_access_logs
  FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();

-- RLS requires the runtime role to set app.tenant_id once per transaction from authenticated context.
-- Canonical public property intelligence remains globally readable; investor-owned workflow data is isolated.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE property_lifecycle_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE rental_performance_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE underwriting_scenarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE renovation_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE renovation_line_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE score_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE property_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE deals ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE data_access_logs ENABLE ROW LEVEL SECURITY;

ALTER TABLE users FORCE ROW LEVEL SECURITY;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE user_roles FORCE ROW LEVEL SECURITY;
ALTER TABLE property_lifecycle_events FORCE ROW LEVEL SECURITY;
ALTER TABLE rental_performance_history FORCE ROW LEVEL SECURITY;
ALTER TABLE underwriting_scenarios FORCE ROW LEVEL SECURITY;
ALTER TABLE renovation_projects FORCE ROW LEVEL SECURITY;
ALTER TABLE renovation_line_items FORCE ROW LEVEL SECURITY;
ALTER TABLE score_profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE property_scores FORCE ROW LEVEL SECURITY;
ALTER TABLE leads FORCE ROW LEVEL SECURITY;
ALTER TABLE deals FORCE ROW LEVEL SECURITY;
ALTER TABLE workflow_tasks FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE data_access_logs FORCE ROW LEVEL SECURITY;

CREATE POLICY users_tenant_isolation ON users
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY roles_tenant_isolation ON roles
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY user_roles_tenant_isolation ON user_roles
  USING (EXISTS (SELECT 1 FROM users u WHERE u.user_id = user_roles.user_id AND u.tenant_id = app_current_tenant_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM users u WHERE u.user_id = user_roles.user_id AND u.tenant_id = app_current_tenant_id()));
CREATE POLICY property_lifecycle_events_tenant_isolation ON property_lifecycle_events
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY rental_performance_history_tenant_isolation ON rental_performance_history
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY underwriting_scenarios_tenant_isolation ON underwriting_scenarios
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY renovation_projects_tenant_isolation ON renovation_projects
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY renovation_line_items_tenant_isolation ON renovation_line_items
  USING (EXISTS (SELECT 1 FROM renovation_projects rp WHERE rp.renovation_project_id = renovation_line_items.renovation_project_id AND rp.tenant_id = app_current_tenant_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM renovation_projects rp WHERE rp.renovation_project_id = renovation_line_items.renovation_project_id AND rp.tenant_id = app_current_tenant_id()));
CREATE POLICY score_profiles_tenant_isolation ON score_profiles
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY property_scores_tenant_isolation ON property_scores
  USING (tenant_id IS NULL OR tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id IS NULL OR tenant_id = app_current_tenant_id());
CREATE POLICY leads_tenant_isolation ON leads
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY deals_tenant_isolation ON deals
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY workflow_tasks_tenant_isolation ON workflow_tasks
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY audit_logs_tenant_isolation ON audit_logs
  USING (tenant_id IS NULL OR tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id IS NULL OR tenant_id = app_current_tenant_id());
CREATE POLICY data_access_logs_tenant_isolation ON data_access_logs
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
