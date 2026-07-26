DROP POLICY IF EXISTS property_scores_tenant_isolation ON property_scores;

CREATE POLICY property_scores_select ON property_scores
  FOR SELECT
  USING (tenant_id IS NULL OR tenant_id = app_current_tenant_id());

CREATE POLICY property_scores_insert ON property_scores
  FOR INSERT
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY property_scores_update ON property_scores
  FOR UPDATE
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY property_scores_delete ON property_scores
  FOR DELETE
  USING (tenant_id = app_current_tenant_id());
