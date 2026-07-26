REVOKE ALL PRIVILEGES ON TABLE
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
FROM eagleeye_runtime;

REVOKE USAGE ON SCHEMA public FROM eagleeye_runtime;
DROP ROLE IF EXISTS eagleeye_runtime;
