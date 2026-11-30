-- Enforce tenant isolation as a restrictive policy. PostgreSQL permissive
-- policies are OR-ed, so AS RESTRICTIVE is required to AND tenant scope with
-- every existing role/ownership policy.

ALTER TABLE "domain_events" ADD COLUMN IF NOT EXISTS "tenant_id" TEXT;
UPDATE "domain_events" SET "tenant_id" = 'qsystem-default' WHERE "tenant_id" IS NULL;
ALTER TABLE "domain_events" ALTER COLUMN "tenant_id" SET DEFAULT 'qsystem-default';
ALTER TABLE "domain_events" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "domain_events"
  ADD CONSTRAINT "domain_events_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT;

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'departments', 'users', 'projects', 'work_packages', 'approval_delegations',
    'audit_logs', 'notifications', 'tasks', 'tags', 'crm_customers', 'crm_deals',
    'files', 'refresh_tokens', 'social_posts', 'social_comments',
    'hrm_payroll_periods', 'hrm_payroll_audits', 'hrm_payslips', 'domain_events'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', 'tenant_boundary_' || table_name, table_name);
    EXECUTE format(
      'CREATE POLICY %I ON %I AS RESTRICTIVE FOR ALL USING (tenant_id = COALESCE(NULLIF(current_setting(''app.current_tenant_id'', true), ''''), ''qsystem-default'')) WITH CHECK (tenant_id = COALESCE(NULLIF(current_setting(''app.current_tenant_id'', true), ''''), ''qsystem-default''))',
      'tenant_boundary_' || table_name,
      table_name
    );
  END LOOP;
END
$$;
