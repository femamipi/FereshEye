
DROP MATERIALIZED VIEW IF EXISTS current_property_snapshot;
DROP TABLE IF EXISTS raw_source_records_default;
DROP INDEX IF EXISTS idx_properties_active_pipeline;
DROP INDEX IF EXISTS idx_leads_active_priority;
DROP INDEX IF EXISTS idx_property_scores_explanation;
DROP INDEX IF EXISTS idx_risk_assessments_explanation;
DROP INDEX IF EXISTS idx_ml_predictions_explanation;
