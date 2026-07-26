-- Runtime database access must not use the migration owner or a superuser, because those roles
-- bypass RLS. Deployment automation grants this NOLOGIN role to the application login role.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eagleeye_runtime') THEN
    CREATE ROLE eagleeye_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END;
$$;

GRANT USAGE ON SCHEMA public TO eagleeye_runtime;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  users,
  roles,
  user_roles,
  property_lifecycle_events,
  rental_performance_history,
  underwriting_scenarios,
  renovation_projects,
  renovation_line_items,
  score_profiles,
  property_scores,
  leads,
  deals,
  workflow_tasks,
  audit_logs,
  data_access_logs
TO eagleeye_runtime;
