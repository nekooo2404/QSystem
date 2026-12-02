-- Phase 2: QCRM Sales (Quotes, Orders, Invoices) & Marketing Campaigns + RLS + MARKETER/ACCOUNTANT policies

CREATE TYPE "MarketingChannel" AS ENUM (
  'EMAIL',
  'SOCIAL',
  'PAID_ADS',
  'EVENT',
  'SEO',
  'REFERRAL',
  'OTHER'
);

CREATE TYPE "MarketingCampaignStatus" AS ENUM (
  'PLANNED',
  'ACTIVE',
  'PAUSED',
  'COMPLETED',
  'CANCELLED'
);

CREATE TYPE "SalesQuoteStatus" AS ENUM (
  'DRAFT',
  'SENT',
  'ACCEPTED',
  'REJECTED',
  'EXPIRED'
);

CREATE TYPE "SalesOrderStatus" AS ENUM (
  'DRAFT',
  'CONFIRMED',
  'FULFILLING',
  'DELIVERED',
  'CANCELLED'
);

CREATE TYPE "SalesInvoiceStatus" AS ENUM (
  'UNPAID',
  'PARTIAL',
  'PAID',
  'OVERDUE',
  'CANCELLED'
);

CREATE TABLE "marketing_campaigns" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL DEFAULT 'qsystem-default',
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "channel" "MarketingChannel" NOT NULL DEFAULT 'SOCIAL',
  "status" "MarketingCampaignStatus" NOT NULL DEFAULT 'PLANNED',
  "budget_vnd" BIGINT NOT NULL DEFAULT 0,
  "spent_vnd" BIGINT NOT NULL DEFAULT 0,
  "start_date" TIMESTAMPTZ(6),
  "end_date" TIMESTAMPTZ(6),
  "utm_campaign" TEXT,
  "description" TEXT,
  "owner_id" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "marketing_campaigns_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "sales_quotes" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL DEFAULT 'qsystem-default',
  "code" TEXT NOT NULL,
  "customer_id" TEXT NOT NULL,
  "deal_id" TEXT,
  "title" TEXT NOT NULL,
  "status" "SalesQuoteStatus" NOT NULL DEFAULT 'DRAFT',
  "items" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "subtotal_vnd" BIGINT NOT NULL DEFAULT 0,
  "tax_vnd" BIGINT NOT NULL DEFAULT 0,
  "total_vnd" BIGINT NOT NULL DEFAULT 0,
  "valid_until" TIMESTAMPTZ(6),
  "notes" TEXT,
  "owner_id" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "sales_quotes_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "sales_orders" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL DEFAULT 'qsystem-default',
  "code" TEXT NOT NULL,
  "customer_id" TEXT NOT NULL,
  "deal_id" TEXT,
  "quote_id" TEXT,
  "title" TEXT NOT NULL,
  "status" "SalesOrderStatus" NOT NULL DEFAULT 'DRAFT',
  "items" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "subtotal_vnd" BIGINT NOT NULL DEFAULT 0,
  "tax_vnd" BIGINT NOT NULL DEFAULT 0,
  "total_vnd" BIGINT NOT NULL DEFAULT 0,
  "order_date" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expected_delivery_date" TIMESTAMPTZ(6),
  "notes" TEXT,
  "owner_id" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "sales_orders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "sales_invoices" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL DEFAULT 'qsystem-default',
  "code" TEXT NOT NULL,
  "customer_id" TEXT NOT NULL,
  "order_id" TEXT,
  "title" TEXT NOT NULL,
  "status" "SalesInvoiceStatus" NOT NULL DEFAULT 'UNPAID',
  "total_vnd" BIGINT NOT NULL DEFAULT 0,
  "paid_vnd" BIGINT NOT NULL DEFAULT 0,
  "issued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "due_at" TIMESTAMPTZ(6),
  "paid_at" TIMESTAMPTZ(6),
  "notes" TEXT,
  "owner_id" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "sales_invoices_pkey" PRIMARY KEY ("id")
);

-- Link optional campaignId onto existing CRM customers & deals (non-destructive)
ALTER TABLE "crm_customers" ADD COLUMN IF NOT EXISTS "campaign_id" TEXT;
ALTER TABLE "crm_deals" ADD COLUMN IF NOT EXISTS "campaign_id" TEXT;

CREATE UNIQUE INDEX "marketing_campaigns_tenant_id_code_key" ON "marketing_campaigns"("tenant_id", "code");
CREATE INDEX "marketing_campaigns_tenant_id_status_idx" ON "marketing_campaigns"("tenant_id", "status");

CREATE UNIQUE INDEX "sales_quotes_tenant_id_code_key" ON "sales_quotes"("tenant_id", "code");
CREATE INDEX "sales_quotes_tenant_id_customer_id_status_idx" ON "sales_quotes"("tenant_id", "customer_id", "status");

CREATE UNIQUE INDEX "sales_orders_tenant_id_code_key" ON "sales_orders"("tenant_id", "code");
CREATE INDEX "sales_orders_tenant_id_customer_id_status_idx" ON "sales_orders"("tenant_id", "customer_id", "status");

CREATE UNIQUE INDEX "sales_invoices_tenant_id_code_key" ON "sales_invoices"("tenant_id", "code");
CREATE INDEX "sales_invoices_tenant_id_customer_id_status_idx" ON "sales_invoices"("tenant_id", "customer_id", "status");

CREATE INDEX "crm_customers_campaign_id_idx" ON "crm_customers"("campaign_id");
CREATE INDEX "crm_deals_campaign_id_idx" ON "crm_deals"("campaign_id");

ALTER TABLE "crm_customers"
  ADD CONSTRAINT "crm_customers_campaign_id_fkey"
  FOREIGN KEY ("campaign_id") REFERENCES "marketing_campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "crm_deals"
  ADD CONSTRAINT "crm_deals_campaign_id_fkey"
  FOREIGN KEY ("campaign_id") REFERENCES "marketing_campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "sales_quotes"
  ADD CONSTRAINT "sales_quotes_customer_id_fkey"
  FOREIGN KEY ("customer_id") REFERENCES "crm_customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sales_quotes"
  ADD CONSTRAINT "sales_quotes_deal_id_fkey"
  FOREIGN KEY ("deal_id") REFERENCES "crm_deals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "sales_orders"
  ADD CONSTRAINT "sales_orders_customer_id_fkey"
  FOREIGN KEY ("customer_id") REFERENCES "crm_customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sales_orders"
  ADD CONSTRAINT "sales_orders_deal_id_fkey"
  FOREIGN KEY ("deal_id") REFERENCES "crm_deals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "sales_orders"
  ADD CONSTRAINT "sales_orders_quote_id_fkey"
  FOREIGN KEY ("quote_id") REFERENCES "sales_quotes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "sales_invoices"
  ADD CONSTRAINT "sales_invoices_customer_id_fkey"
  FOREIGN KEY ("customer_id") REFERENCES "crm_customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sales_invoices"
  ADD CONSTRAINT "sales_invoices_order_id_fkey"
  FOREIGN KEY ("order_id") REFERENCES "sales_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---- Row-Level Security ----

ALTER TABLE "marketing_campaigns" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sales_quotes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sales_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sales_invoices" ENABLE ROW LEVEL SECURITY;

-- Restrictive tenant boundary policies
CREATE POLICY tenant_boundary_marketing_campaigns ON "marketing_campaigns"
  AS RESTRICTIVE FOR ALL
  USING (tenant_id = COALESCE(NULLIF(current_setting('app.current_tenant_id', true), ''), 'qsystem-default'))
  WITH CHECK (tenant_id = COALESCE(NULLIF(current_setting('app.current_tenant_id', true), ''), 'qsystem-default'));

CREATE POLICY tenant_boundary_sales_quotes ON "sales_quotes"
  AS RESTRICTIVE FOR ALL
  USING (tenant_id = COALESCE(NULLIF(current_setting('app.current_tenant_id', true), ''), 'qsystem-default'))
  WITH CHECK (tenant_id = COALESCE(NULLIF(current_setting('app.current_tenant_id', true), ''), 'qsystem-default'));

CREATE POLICY tenant_boundary_sales_orders ON "sales_orders"
  AS RESTRICTIVE FOR ALL
  USING (tenant_id = COALESCE(NULLIF(current_setting('app.current_tenant_id', true), ''), 'qsystem-default'))
  WITH CHECK (tenant_id = COALESCE(NULLIF(current_setting('app.current_tenant_id', true), ''), 'qsystem-default'));

CREATE POLICY tenant_boundary_sales_invoices ON "sales_invoices"
  AS RESTRICTIVE FOR ALL
  USING (tenant_id = COALESCE(NULLIF(current_setting('app.current_tenant_id', true), ''), 'qsystem-default'))
  WITH CHECK (tenant_id = COALESCE(NULLIF(current_setting('app.current_tenant_id', true), ''), 'qsystem-default'));

-- Permissive policies: DIRECTOR, MANAGER, MARKETER (marketing), ACCOUNTANT (orders/invoices), and record owner
CREATE POLICY marketing_campaigns_access ON "marketing_campaigns"
  FOR ALL
  USING (
    (SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'MARKETER')
    OR owner_id = (SELECT current_setting('app.current_user_id', true))
  )
  WITH CHECK (
    (SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'MARKETER')
  );

CREATE POLICY sales_quotes_access ON "sales_quotes"
  FOR ALL
  USING (
    (SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'ACCOUNTANT')
    OR owner_id = (SELECT current_setting('app.current_user_id', true))
  )
  WITH CHECK (
    (SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER')
    OR owner_id = (SELECT current_setting('app.current_user_id', true))
  );

CREATE POLICY sales_orders_access ON "sales_orders"
  FOR ALL
  USING (
    (SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'ACCOUNTANT', 'WAREHOUSE')
    OR owner_id = (SELECT current_setting('app.current_user_id', true))
  )
  WITH CHECK (
    (SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER')
    OR owner_id = (SELECT current_setting('app.current_user_id', true))
  );

CREATE POLICY sales_invoices_access ON "sales_invoices"
  FOR ALL
  USING (
    (SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'ACCOUNTANT')
    OR owner_id = (SELECT current_setting('app.current_user_id', true))
  )
  WITH CHECK (
    (SELECT public.app_current_role()) IN ('DIRECTOR', 'MANAGER', 'ACCOUNTANT')
  );

-- Allow MARKETER & ACCOUNTANT to view CRM customers/deals for marketing ROI & invoice context
CREATE POLICY crm_customers_specialist_read ON "crm_customers"
  FOR SELECT
  USING ((SELECT public.app_current_role()) IN ('MARKETER', 'ACCOUNTANT'));

CREATE POLICY crm_deals_specialist_read ON "crm_deals"
  FOR SELECT
  USING ((SELECT public.app_current_role()) IN ('MARKETER', 'ACCOUNTANT'));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'qsystem_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      "marketing_campaigns",
      "sales_quotes",
      "sales_orders",
      "sales_invoices"
    TO qsystem_app;
  END IF;
END
$$;
