-- Phase 3: QSupply Inventory (Weighted Average Cost) & Procurement (Suppliers, PR, PO) + RLS

CREATE TYPE "StockMovementType" AS ENUM ('RECEIPT', 'ISSUE', 'ADJUSTMENT');
CREATE TYPE "PurchaseRequestStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'CONVERTED', 'REJECTED');
CREATE TYPE "PurchaseOrderStatus" AS ENUM ('DRAFT', 'ORDERED', 'RECEIVED', 'CANCELLED');

CREATE TABLE "warehouses" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL DEFAULT 'qsystem-default',
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "location" TEXT,
  "is_default" BOOLEAN NOT NULL DEFAULT false,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "product_catalog_items" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL DEFAULT 'qsystem-default',
  "sku" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'Hàng hóa',
  "unit" TEXT NOT NULL DEFAULT 'Cái',
  "sale_price_vnd" BIGINT NOT NULL DEFAULT 0,
  "min_stock_qty" INTEGER NOT NULL DEFAULT 0,
  "description" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "product_catalog_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inventory_balances" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL DEFAULT 'qsystem-default',
  "warehouse_id" TEXT NOT NULL,
  "product_id" TEXT NOT NULL,
  "quantity_on_hand" INTEGER NOT NULL DEFAULT 0 CHECK ("quantity_on_hand" >= 0),
  "avg_unit_cost_vnd" BIGINT NOT NULL DEFAULT 0 CHECK ("avg_unit_cost_vnd" >= 0),
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "inventory_balances_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "stock_movements" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL DEFAULT 'qsystem-default',
  "code" TEXT NOT NULL,
  "type" "StockMovementType" NOT NULL,
  "warehouse_id" TEXT NOT NULL,
  "product_id" TEXT NOT NULL,
  "quantity_delta" INTEGER NOT NULL,
  "unit_cost_vnd" BIGINT NOT NULL DEFAULT 0,
  "total_cost_vnd" BIGINT NOT NULL DEFAULT 0,
  "balance_after" INTEGER NOT NULL,
  "avg_cost_after" BIGINT NOT NULL,
  "reference_type" TEXT,
  "reference_id" TEXT,
  "reference_code" TEXT,
  "notes" TEXT,
  "actor_id" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "suppliers" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL DEFAULT 'qsystem-default',
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "tax_code" TEXT,
  "contact_name" TEXT,
  "phone" TEXT,
  "email" TEXT,
  "address" TEXT,
  "notes" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "purchase_requests" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL DEFAULT 'qsystem-default',
  "code" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "status" "PurchaseRequestStatus" NOT NULL DEFAULT 'SUBMITTED',
  "items" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "estimated_vnd" BIGINT NOT NULL DEFAULT 0,
  "flow_request_id" TEXT,
  "requester_id" TEXT,
  "notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "purchase_requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "purchase_orders" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL DEFAULT 'qsystem-default',
  "code" TEXT NOT NULL,
  "supplier_id" TEXT NOT NULL,
  "purchase_request_id" TEXT,
  "warehouse_id" TEXT,
  "title" TEXT NOT NULL,
  "status" "PurchaseOrderStatus" NOT NULL DEFAULT 'ORDERED',
  "items" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "total_vnd" BIGINT NOT NULL DEFAULT 0,
  "expected_date" TIMESTAMPTZ(6),
  "received_at" TIMESTAMPTZ(6),
  "notes" TEXT,
  "owner_id" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "warehouses_tenant_id_code_key" ON "warehouses"("tenant_id", "code");
CREATE INDEX "warehouses_tenant_id_is_active_idx" ON "warehouses"("tenant_id", "is_active");

CREATE UNIQUE INDEX "product_catalog_items_tenant_id_sku_key" ON "product_catalog_items"("tenant_id", "sku");
CREATE INDEX "product_catalog_items_tenant_id_is_active_idx" ON "product_catalog_items"("tenant_id", "is_active");

CREATE UNIQUE INDEX "inventory_balances_warehouse_id_product_id_key" ON "inventory_balances"("warehouse_id", "product_id");
CREATE INDEX "inventory_balances_tenant_id_product_id_idx" ON "inventory_balances"("tenant_id", "product_id");

CREATE UNIQUE INDEX "stock_movements_tenant_id_code_key" ON "stock_movements"("tenant_id", "code");
CREATE INDEX "stock_movements_tenant_id_warehouse_id_created_at_idx" ON "stock_movements"("tenant_id", "warehouse_id", "created_at");
CREATE INDEX "stock_movements_tenant_id_product_id_created_at_idx" ON "stock_movements"("tenant_id", "product_id", "created_at");

CREATE UNIQUE INDEX "suppliers_tenant_id_code_key" ON "suppliers"("tenant_id", "code");
CREATE INDEX "suppliers_tenant_id_is_active_idx" ON "suppliers"("tenant_id", "is_active");

CREATE UNIQUE INDEX "purchase_requests_tenant_id_code_key" ON "purchase_requests"("tenant_id", "code");
CREATE INDEX "purchase_requests_tenant_id_status_idx" ON "purchase_requests"("tenant_id", "status");

CREATE UNIQUE INDEX "purchase_orders_tenant_id_code_key" ON "purchase_orders"("tenant_id", "code");
CREATE INDEX "purchase_orders_tenant_id_supplier_id_status_idx" ON "purchase_orders"("tenant_id", "supplier_id", "status");

ALTER TABLE "inventory_balances"
  ADD CONSTRAINT "inventory_balances_warehouse_id_fkey"
  FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "inventory_balances"
  ADD CONSTRAINT "inventory_balances_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "product_catalog_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "stock_movements"
  ADD CONSTRAINT "stock_movements_warehouse_id_fkey"
  FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "stock_movements"
  ADD CONSTRAINT "stock_movements_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "product_catalog_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "purchase_orders"
  ADD CONSTRAINT "purchase_orders_supplier_id_fkey"
  FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "purchase_orders"
  ADD CONSTRAINT "purchase_orders_purchase_request_id_fkey"
  FOREIGN KEY ("purchase_request_id") REFERENCES "purchase_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---- Row-Level Security ----

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'warehouses',
    'product_catalog_items',
    'inventory_balances',
    'stock_movements',
    'suppliers',
    'purchase_requests',
    'purchase_orders'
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

-- Permissive role policies
CREATE POLICY warehouses_read ON "warehouses"
  FOR SELECT USING ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'WAREHOUSE', 'BUYER', 'ACCOUNTANT'));
CREATE POLICY warehouses_write ON "warehouses"
  FOR ALL USING ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'WAREHOUSE'))
  WITH CHECK ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'WAREHOUSE'));

CREATE POLICY product_catalog_read ON "product_catalog_items"
  FOR SELECT USING ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'WAREHOUSE', 'BUYER', 'ACCOUNTANT'));
CREATE POLICY product_catalog_write ON "product_catalog_items"
  FOR ALL USING ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'WAREHOUSE', 'BUYER'))
  WITH CHECK ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'WAREHOUSE', 'BUYER'));

CREATE POLICY inventory_balances_read ON "inventory_balances"
  FOR SELECT USING ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'WAREHOUSE', 'BUYER', 'ACCOUNTANT'));
CREATE POLICY inventory_balances_write ON "inventory_balances"
  FOR ALL USING ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'WAREHOUSE', 'BUYER'))
  WITH CHECK ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'WAREHOUSE', 'BUYER'));

CREATE POLICY stock_movements_read ON "stock_movements"
  FOR SELECT USING ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'WAREHOUSE', 'BUYER', 'ACCOUNTANT'));
CREATE POLICY stock_movements_write ON "stock_movements"
  FOR ALL USING ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'WAREHOUSE', 'BUYER'))
  WITH CHECK ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'WAREHOUSE', 'BUYER'));

CREATE POLICY suppliers_read ON "suppliers"
  FOR SELECT USING ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'BUYER', 'WAREHOUSE', 'ACCOUNTANT'));
CREATE POLICY suppliers_write ON "suppliers"
  FOR ALL USING ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'BUYER'))
  WITH CHECK ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'BUYER'));

CREATE POLICY purchase_requests_access ON "purchase_requests"
  FOR ALL
  USING (
    (SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'BUYER', 'ACCOUNTANT')
    OR requester_id = (SELECT current_setting('app.current_user_id', true))
  )
  WITH CHECK (
    (SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'BUYER')
    OR requester_id = (SELECT current_setting('app.current_user_id', true))
  );

CREATE POLICY purchase_orders_read ON "purchase_orders"
  FOR SELECT USING ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'BUYER', 'WAREHOUSE', 'ACCOUNTANT'));
CREATE POLICY purchase_orders_write ON "purchase_orders"
  FOR ALL USING ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'BUYER', 'WAREHOUSE'))
  WITH CHECK ((SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'BUYER', 'WAREHOUSE'));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'qsystem_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      "warehouses",
      "product_catalog_items",
      "inventory_balances",
      "stock_movements",
      "suppliers",
      "purchase_requests",
      "purchase_orders"
    TO qsystem_app;
  END IF;
END
$$;
