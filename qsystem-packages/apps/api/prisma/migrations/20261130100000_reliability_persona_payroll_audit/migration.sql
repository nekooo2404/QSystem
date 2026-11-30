-- Reliability, explicit department classification, and payroll audit trail.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DepartmentType') THEN
    CREATE TYPE "DepartmentType" AS ENUM ('GENERAL', 'HR', 'SALES', 'FINANCE', 'ENGINEERING', 'OPERATIONS');
  END IF;
END
$$;

ALTER TABLE "departments"
  ADD COLUMN IF NOT EXISTS "type" "DepartmentType" NOT NULL DEFAULT 'GENERAL';

ALTER TABLE "notifications"
  ADD COLUMN IF NOT EXISTS "event_id" TEXT,
  ADD COLUMN IF NOT EXISTS "notification_type" TEXT;

-- Backfill keys emitted by existing domain-event consumers before enforcing uniqueness.
UPDATE "notifications"
SET
  "event_id" = COALESCE("event_id", NULLIF("payload"->>'eventId', '')),
  "notification_type" = COALESCE("notification_type", NULLIF("payload"->>'type', ''))
WHERE "event_id" IS NULL OR "notification_type" IS NULL;

WITH duplicates AS (
  SELECT "id",
         ROW_NUMBER() OVER (
           PARTITION BY "event_id", "recipient_id", "notification_type"
           ORDER BY "created_at", "id"
         ) AS row_number
  FROM "notifications"
  WHERE "event_id" IS NOT NULL
    AND "recipient_id" IS NOT NULL
    AND "notification_type" IS NOT NULL
)
DELETE FROM "notifications" n
USING duplicates d
WHERE n."id" = d."id" AND d.row_number > 1;

CREATE UNIQUE INDEX IF NOT EXISTS "notifications_event_recipient_type_key"
  ON "notifications"("event_id", "recipient_id", "notification_type");
CREATE INDEX IF NOT EXISTS "notifications_event_id_idx"
  ON "notifications"("event_id");

ALTER TABLE "idempotency_keys"
  ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "claim_token" TEXT,
  ADD COLUMN IF NOT EXISTS "claim_until" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "idempotency_keys_claim_until_idx"
  ON "idempotency_keys"("claim_until");

CREATE TABLE IF NOT EXISTS "hrm_payroll_audits" (
  "id" TEXT NOT NULL,
  "period_id" TEXT NOT NULL,
  "actor_id" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "from_status" "HrmPayrollStatus",
  "to_status" "HrmPayrollStatus",
  "entity_id" TEXT,
  "changes" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "hrm_payroll_audits_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "hrm_payroll_audits_period_id_fkey"
    FOREIGN KEY ("period_id") REFERENCES "hrm_payroll_periods"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "hrm_payroll_audits_actor_id_fkey"
    FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "hrm_payroll_audits_period_id_created_at_idx"
  ON "hrm_payroll_audits"("period_id", "created_at");
CREATE INDEX IF NOT EXISTS "hrm_payroll_audits_actor_id_created_at_idx"
  ON "hrm_payroll_audits"("actor_id", "created_at");

GRANT SELECT, INSERT, UPDATE, DELETE ON "hrm_payroll_audits" TO qsystem_app;
