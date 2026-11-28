ALTER TABLE "crm_deals"
  ADD COLUMN "code" TEXT,
  ADD COLUMN "closed_at" TIMESTAMP(3),
  ADD COLUMN "owner_id" TEXT,
  ADD COLUMN "owner_name" TEXT,
  ADD COLUMN "owner_initials" TEXT,
  ADD COLUMN "notes" TEXT NOT NULL DEFAULT '';

CREATE UNIQUE INDEX "crm_deals_code_key" ON "crm_deals"("code");
CREATE INDEX "crm_deals_owner_id_idx" ON "crm_deals"("owner_id");

CREATE TABLE "crm_contacts" (
  "id" TEXT NOT NULL,
  "full_name" TEXT NOT NULL,
  "job_title" TEXT NOT NULL,
  "customer_id" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "contact_role" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "last_interaction" TIMESTAMP(3) NOT NULL,
  "owner_id" TEXT NOT NULL,
  "owner_name" TEXT NOT NULL,
  "owner_initials" TEXT NOT NULL,
  "interactions" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "created_by_id" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "crm_contacts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "crm_contacts_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "crm_customers"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "crm_contacts_customer_id_idx" ON "crm_contacts"("customer_id");
CREATE INDEX "crm_contacts_owner_id_idx" ON "crm_contacts"("owner_id");
CREATE INDEX "crm_contacts_contact_role_idx" ON "crm_contacts"("contact_role");

ALTER TABLE "crm_contacts" ENABLE ROW LEVEL SECURITY;

CREATE POLICY crm_contacts_company ON "crm_contacts"
  USING (app_current_role() = 'DIRECTOR')
  WITH CHECK (app_current_role() = 'DIRECTOR');
CREATE POLICY crm_contacts_scoped ON "crm_contacts"
  USING (EXISTS (SELECT 1 FROM crm_customers c WHERE c.id = customer_id));
CREATE POLICY crm_contacts_scoped_insert ON "crm_contacts"
  WITH CHECK (EXISTS (SELECT 1 FROM crm_customers c WHERE c.id = customer_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON "crm_contacts" TO qsystem_app;
