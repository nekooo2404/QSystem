-- Tenant boundary foundation.
-- QSystem currently ships as a single-company deployment, so the default tenant
-- is provisioned now while every write receives an explicit tenant context.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'TenantStatus') THEN
    CREATE TYPE "TenantStatus" AS ENUM ('ACTIVE', 'SUSPENDED');
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "tenants" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "status" "TenantStatus" NOT NULL DEFAULT 'ACTIVE',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "tenants_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "tenants_slug_key" ON "tenants"("slug");

INSERT INTO "tenants" ("id", "slug", "name", "status", "updated_at")
VALUES ('qsystem-default', 'qsystem-default', 'QSystem mặc định', 'ACTIVE', CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO NOTHING;

ALTER TABLE "hrm_payroll_periods" ADD COLUMN IF NOT EXISTS "tenant_id" TEXT;
ALTER TABLE "hrm_payroll_audits" ADD COLUMN IF NOT EXISTS "tenant_id" TEXT;
ALTER TABLE "hrm_payslips" ADD COLUMN IF NOT EXISTS "tenant_id" TEXT;

UPDATE "hrm_payroll_periods" SET "tenant_id" = 'qsystem-default' WHERE "tenant_id" IS NULL;
UPDATE "hrm_payroll_audits" SET "tenant_id" = 'qsystem-default' WHERE "tenant_id" IS NULL;
UPDATE "hrm_payslips" SET "tenant_id" = 'qsystem-default' WHERE "tenant_id" IS NULL;

-- Backfill and constrain existing tenant-aware tables. The trigger below keeps
-- legacy callers safe while all writes move to explicit tenant context.
DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'departments', 'users', 'projects', 'work_packages', 'approval_delegations',
    'audit_logs', 'notifications', 'tasks', 'tags', 'crm_customers', 'crm_deals',
    'files', 'refresh_tokens', 'social_posts', 'social_comments',
    'hrm_payroll_periods', 'hrm_payroll_audits', 'hrm_payslips'
  ] LOOP
    EXECUTE format('UPDATE %I SET tenant_id = COALESCE(tenant_id, %L)', table_name, 'qsystem-default');
    EXECUTE format('ALTER TABLE %I ALTER COLUMN tenant_id SET DEFAULT %L', table_name, 'qsystem-default');
    EXECUTE format('ALTER TABLE %I ALTER COLUMN tenant_id SET NOT NULL', table_name);
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT', table_name, table_name || '_tenant_id_fkey');
  END LOOP;
END
$$;

CREATE OR REPLACE FUNCTION app_assign_default_tenant()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.tenant_id IS NULL THEN
    NEW.tenant_id := COALESCE(NULLIF(current_setting('app.current_tenant_id', true), ''), 'qsystem-default');
  END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'departments', 'users', 'projects', 'work_packages', 'approval_delegations',
    'audit_logs', 'notifications', 'tasks', 'tags', 'crm_customers', 'crm_deals',
    'files', 'refresh_tokens', 'social_posts', 'social_comments',
    'hrm_payroll_periods', 'hrm_payroll_audits', 'hrm_payslips'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', table_name || '_tenant_default', table_name);
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION app_assign_default_tenant()', table_name || '_tenant_default', table_name);
  END LOOP;
END
$$;

GRANT SELECT, INSERT, UPDATE, DELETE ON "tenants" TO qsystem_app;
