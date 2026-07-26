DROP FUNCTION IF EXISTS record_vision_review(uuid, text, numeric, jsonb, text, uuid);
DROP FUNCTION IF EXISTS activate_vision_cost_catalog(uuid);
DROP FUNCTION IF EXISTS persist_vision_renovation_estimate(uuid, uuid, uuid, date, numeric, numeric, numeric, numeric, text, boolean, jsonb, numeric, jsonb, jsonb, jsonb, text);
DROP FUNCTION IF EXISTS persist_vision_renovation_estimate(uuid, uuid, uuid, numeric, numeric, numeric, numeric, text, boolean, jsonb, numeric, jsonb, jsonb, jsonb, text);
DROP FUNCTION IF EXISTS persist_vision_analysis(uuid, uuid, integer, text, numeric, jsonb, text);
DROP FUNCTION IF EXISTS register_vision_cost_catalog(text, text, date, text, jsonb);
DROP TABLE IF EXISTS vision_review_decisions;
DROP TABLE IF EXISTS vision_estimate_images;
DROP TABLE IF EXISTS vision_renovation_estimates;
DROP POLICY IF EXISTS vision_findings_tenant ON vision_findings;
ALTER TABLE vision_findings DISABLE ROW LEVEL SECURITY;
ALTER TABLE vision_findings
  DROP CONSTRAINT IF EXISTS ck_vision_findings_quantity,
  DROP CONSTRAINT IF EXISTS ck_vision_findings_severity_score,
  DROP CONSTRAINT IF EXISTS ck_vision_findings_scope,
  DROP CONSTRAINT IF EXISTS ck_vision_findings_category,
  DROP COLUMN IF EXISTS quantity,
  DROP COLUMN IF EXISTS severity_score,
  DROP COLUMN IF EXISTS scope_key,
  DROP COLUMN IF EXISTS renovation_category,
  DROP COLUMN IF EXISTS vision_analysis_id,
  DROP COLUMN IF EXISTS tenant_id;
DROP TABLE IF EXISTS vision_analyses;
DROP TABLE IF EXISTS vision_cost_catalog_items;
DROP TABLE IF EXISTS vision_cost_catalogs;
DROP ROLE IF EXISTS eagleeye_vision_operator;
DROP ROLE IF EXISTS eagleeye_vision_worker;
DROP ROLE IF EXISTS eagleeye_vision_reviewer;
