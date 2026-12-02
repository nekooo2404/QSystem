-- Phase 4: QAsset (Assets, Assignments, Maintenance, Straight-line Depreciation) & QFinance (Cashbook & Vouchers) + RLS

CREATE TYPE "AssetStatus" AS ENUM ('AVAILABLE', 'ASSIGNED', 'MAINTENANCE', 'RETIRED');
CREATE TYPE "AssetMaintenanceStatus" AS ENUM ('SCHEDULED', 'IN_PROGRESS', 'COMPLETED');
CREATE TYPE "CashAccountType" AS ENUM ('CASH', 'BANK');
CREATE TYPE "CashVoucherType" AS ENUM ('RECEIPT', 'PAYMENT');
CREATE TYPE "CashVoucherStatus" AS ENUM ('DRAFT', 'APPROVED', 'POSTED', 'CANCELLED');

CREATE TABLE "assets" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL DEFAULT 'qsystem-default',
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'Thiết bị CNTT',
  "serial_number" TEXT,
  "status" "AssetStatus" NOT NULL DEFAULT 'AVAILABLE',
  "purchase_date" DATE NOT NULL,
  "purchase_cost_vnd" BIGINT NOT NULL DEFAULT 0 CHECK ("purchase_cost_vnd" >= 0),
  "salvage_value_vnd" BIGINT NOT NULL DEFAULT 0 CHECK ("salvage_value_vnd" >= 0),
  "useful_life_months" INTEGER NOT NULL DEFAULT 36 CHECK ("useful_life_months" >= 1),
  "accumulated_depreciation_vnd" BIGINT NOT NULL DEFAULT 0 CHECK ("accumulated_depreciation_vnd" >= 0),
  "last_depreciation_month" TEXT,
  "assigned_user_id" TEXT,
  "assigned_user_name" TEXT,
  "assigned_department_name" TEXT,
  "location" TEXT,
  "flow_request_id" TEXT,
  "purchase_order_id" TEXT,
  "notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "assets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "asset_assignments" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL DEFAULT 'qsystem-default',
  "asset_id" TEXT NOT NULL,
  "assignee_user_id" TEXT,
  "assignee_name" TEXT NOT NULL,
  "department_name" TEXT,
  "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "returned_at" TIMESTAMPTZ(6),
  "condition_note" TEXT,
  "assigned_by_id" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "asset_assignments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "asset_maintenance_logs" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL DEFAULT 'qsystem-default',
  "asset_id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "vendor_name" TEXT,
  "cost_vnd" BIGINT NOT NULL DEFAULT 0 CHECK ("cost_vnd" >= 0),
  "maintenance_date" DATE NOT NULL,
  "status" "AssetMaintenanceStatus" NOT NULL DEFAULT 'COMPLETED',
  "notes" TEXT,
  "actor_id" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "asset_maintenance_logs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "cash_accounts" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL DEFAULT 'qsystem-default',
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "type" "CashAccountType" NOT NULL DEFAULT 'CASH',
  "bank_name" TEXT,
  "account_number" TEXT,
  "opening_balance_vnd" BIGINT NOT NULL DEFAULT 0,
  "current_balance_vnd" BIGINT NOT NULL DEFAULT 0,
  "is_default" BOOLEAN NOT NULL DEFAULT false,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "cash_accounts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "cash_vouchers" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL DEFAULT 'qsystem-default',
  "code" TEXT NOT NULL,
  "type" "CashVoucherType" NOT NULL,
  "status" "CashVoucherStatus" NOT NULL DEFAULT 'DRAFT',
  "account_id" TEXT NOT NULL,
  "amount_vnd" BIGINT NOT NULL CHECK ("amount_vnd" > 0),
  "category" TEXT NOT NULL DEFAULT 'Khác',
  "counterparty_name" TEXT,
  "description" TEXT NOT NULL,
  "voucher_date" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reference_type" TEXT,
  "reference_id" TEXT,
  "reference_code" TEXT,
  "created_by_id" TEXT,
  "approved_by_id" TEXT,
  "approved_at" TIMESTAMPTZ(6),
  "posted_by_id" TEXT,
  "posted_at" TIMESTAMPTZ(6),
  "balance_after_vnd" BIGINT,
  "notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "cash_vouchers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "assets_tenant_id_code_key" ON "assets"("tenant_id", "code");
CREATE INDEX "assets_tenant_id_status_idx" ON "assets"("tenant_id", "status");
CREATE INDEX "assets_tenant_id_assigned_user_id_idx" ON "assets"("tenant_id", "assigned_user_id");

CREATE INDEX "asset_assignments_tenant_id_asset_id_assigned_at_idx" ON "asset_assignments"("tenant_id", "asset_id", "assigned_at");
CREATE INDEX "asset_assignments_tenant_id_assignee_user_id_idx" ON "asset_assignments"("tenant_id", "assignee_user_id");

CREATE INDEX "asset_maintenance_logs_tenant_id_asset_id_maintenance_date_idx" ON "asset_maintenance_logs"("tenant_id", "asset_id", "maintenance_date");

CREATE UNIQUE INDEX "cash_accounts_tenant_id_code_key" ON "cash_accounts"("tenant_id", "code");
CREATE INDEX "cash_accounts_tenant_id_is_active_idx" ON "cash_accounts"("tenant_id", "is_active");

CREATE UNIQUE INDEX "cash_vouchers_tenant_id_code_key" ON "cash_vouchers"("tenant_id", "code");
CREATE INDEX "cash_vouchers_tenant_id_account_id_voucher_date_idx" ON "cash_vouchers"("tenant_id", "account_id", "voucher_date");
CREATE INDEX "cash_vouchers_tenant_id_type_status_idx" ON "cash_vouchers"("tenant_id", "type", "status");
CREATE INDEX "cash_vouchers_tenant_id_reference_type_reference_id_idx" ON "cash_vouchers"("tenant_id", "reference_type", "reference_id");

ALTER TABLE "asset_assignments"
  ADD CONSTRAINT "asset_assignments_asset_id_fkey"
  FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "asset_maintenance_logs"
  ADD CONSTRAINT "asset_maintenance_logs_asset_id_fkey"
  FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "cash_vouchers"
  ADD CONSTRAINT "cash_vouchers_account_id_fkey"
  FOREIGN KEY ("account_id") REFERENCES "cash_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---- Row-Level Security ----

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'assets',
    'asset_assignments',
    'asset_maintenance_logs',
    'cash_accounts',
    'cash_vouchers'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I AS RESTRICTIVE FOR ALL USING (tenant_id = COALESCE(NULLIF(current_setting(''app.current_tenant_id'', true), ''''), ''qsystem-default'')) WITH CHECK (tenant_id = COALESCE(NULLIF(current_setting(''app.current_tenant_id'', true), ''''), ''qsystem-default''))',
      'tenant_boundary_' || tbl,
      tbl
    );
  END LOOP;
END
$$;

-- QAsset policies: DIRECTOR, MANAGER, ASSET_MANAGER, ACCOUNTANT can read all; employees can view their own assigned assets
CREATE POLICY assets_read ON "assets"
  FOR SELECT USING (
    (SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'ASSET_MANAGER', 'ACCOUNTANT')
    OR assigned_user_id = (SELECT current_setting('app.current_user_id', true))
  );
CREATE POLICY assets_write ON "assets"
  FOR ALL USING ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'ASSET_MANAGER', 'ACCOUNTANT'))
  WITH CHECK ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'ASSET_MANAGER', 'ACCOUNTANT'));

CREATE POLICY asset_assignments_read ON "asset_assignments"
  FOR SELECT USING (
    (SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'ASSET_MANAGER', 'ACCOUNTANT')
    OR assignee_user_id = (SELECT current_setting('app.current_user_id', true))
  );
CREATE POLICY asset_assignments_write ON "asset_assignments"
  FOR ALL USING ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'ASSET_MANAGER'))
  WITH CHECK ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'ASSET_MANAGER'));

CREATE POLICY asset_maintenance_logs_read ON "asset_maintenance_logs"
  FOR SELECT USING ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'ASSET_MANAGER', 'ACCOUNTANT'));
CREATE POLICY asset_maintenance_logs_write ON "asset_maintenance_logs"
  FOR ALL USING ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'ASSET_MANAGER'))
  WITH CHECK ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'ASSET_MANAGER'));

-- QFinance policies: DIRECTOR, MANAGER (read), ACCOUNTANT
CREATE POLICY cash_accounts_read ON "cash_accounts"
  FOR SELECT USING ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'ACCOUNTANT'));
CREATE POLICY cash_accounts_write ON "cash_accounts"
  FOR ALL USING ((SELECT public.app_current_role()) IN ('DIRECTOR', 'ACCOUNTANT'))
  WITH CHECK ((SELECT public.app_current_role()) IN ('DIRECTOR', 'ACCOUNTANT'));

CREATE POLICY cash_vouchers_read ON "cash_vouchers"
  FOR SELECT USING ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'ACCOUNTANT'));
CREATE POLICY cash_vouchers_write ON "cash_vouchers"
  FOR ALL USING ((SELECT public.app_current_role()) IN ('DIRECTOR', 'ACCOUNTANT'))
  WITH CHECK ((SELECT public.app_current_role()) IN ('DIRECTOR', 'ACCOUNTANT'));

-- Cross-module read allowances for approved QFlow requests (for QFinance payment voucher & QAsset fulfillment)
CREATE POLICY flow_requests_specialist_approved_read ON "flow_requests"
  FOR SELECT USING (
    status = 'APPROVED'
    AND (SELECT public.app_current_role()) IN ('ACCOUNTANT', 'ASSET_MANAGER')
  );

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'qsystem_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      "assets",
      "asset_assignments",
      "asset_maintenance_logs",
      "cash_accounts",
      "cash_vouchers"
    TO qsystem_app;
  END IF;
END
$$;
