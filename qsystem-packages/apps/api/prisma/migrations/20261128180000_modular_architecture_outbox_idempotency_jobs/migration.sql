-- Modular Monolith & Event-Driven Architecture Migration:
-- 1. Extend optimistic locking (`version`) beyond tasks to projects, work_packages,
--    leave_requests, crm_customers, crm_deals, crm_contacts.
-- 2. Add PostgreSQL Transactional Outbox (`domain_events` + `domain_event_deliveries`).
-- 3. Add HTTP Idempotency store (`idempotency_keys`).
-- 4. Add durable Async Background Jobs table (`background_jobs`) for `/api/v1/jobs/:id`.

ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "work_packages" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "leave_requests" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "crm_customers" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "crm_deals" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "crm_contacts" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DomainEventStatus') THEN
    CREATE TYPE "DomainEventStatus" AS ENUM ('PENDING', 'PROCESSING', 'PROCESSED', 'DEAD');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'BackgroundJobStatus') THEN
    CREATE TYPE "BackgroundJobStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'DEAD');
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "domain_events" (
  "id" TEXT NOT NULL,
  "event_type" TEXT NOT NULL,
  "event_version" INTEGER NOT NULL DEFAULT 1,
  "aggregate_type" TEXT NOT NULL,
  "aggregate_id" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "metadata" JSONB,
  "status" "DomainEventStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "max_attempts" INTEGER NOT NULL DEFAULT 5,
  "next_attempt_at" TIMESTAMP(3),
  "locked_by" TEXT,
  "locked_until" TIMESTAMP(3),
  "last_error" TEXT,
  "processed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "domain_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "domain_events_status_next_attempt_at_locked_until_created_at_idx"
  ON "domain_events"("status", "next_attempt_at", "locked_until", "created_at");
CREATE INDEX IF NOT EXISTS "domain_events_aggregate_type_aggregate_id_idx"
  ON "domain_events"("aggregate_type", "aggregate_id");
CREATE INDEX IF NOT EXISTS "domain_events_event_type_created_at_idx"
  ON "domain_events"("event_type", "created_at");

CREATE TABLE IF NOT EXISTS "domain_event_deliveries" (
  "id" TEXT NOT NULL,
  "event_id" TEXT NOT NULL,
  "consumer_name" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PROCESSED',
  "error" TEXT,
  "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "domain_event_deliveries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "domain_event_deliveries_event_id_fkey"
    FOREIGN KEY ("event_id") REFERENCES "domain_events"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "domain_event_deliveries_event_id_consumer_name_key"
  ON "domain_event_deliveries"("event_id", "consumer_name");
CREATE INDEX IF NOT EXISTS "domain_event_deliveries_consumer_name_processed_at_idx"
  ON "domain_event_deliveries"("consumer_name", "processed_at");

CREATE TABLE IF NOT EXISTS "idempotency_keys" (
  "id" TEXT NOT NULL,
  "actor_id" TEXT NOT NULL,
  "method" TEXT NOT NULL,
  "path" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "request_hash" TEXT NOT NULL,
  "status_code" INTEGER,
  "response_body" JSONB,
  "state" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
  "expires_at" TIMESTAMP(3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "idempotency_keys_actor_id_method_path_key_key"
  ON "idempotency_keys"("actor_id", "method", "path", "key");
CREATE INDEX IF NOT EXISTS "idempotency_keys_expires_at_idx"
  ON "idempotency_keys"("expires_at");

CREATE TABLE IF NOT EXISTS "background_jobs" (
  "id" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "status" "BackgroundJobStatus" NOT NULL DEFAULT 'QUEUED',
  "actor_id" TEXT NOT NULL,
  "payload" JSONB,
  "result" JSONB,
  "error" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "max_attempts" INTEGER NOT NULL DEFAULT 3,
  "next_attempt_at" TIMESTAMP(3),
  "locked_by" TEXT,
  "locked_until" TIMESTAMP(3),
  "trace_id" TEXT,
  "started_at" TIMESTAMP(3),
  "finished_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "background_jobs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "background_jobs_status_next_attempt_at_locked_until_created_at_idx"
  ON "background_jobs"("status", "next_attempt_at", "locked_until", "created_at");
CREATE INDEX IF NOT EXISTS "background_jobs_actor_id_created_at_idx"
  ON "background_jobs"("actor_id", "created_at");

ALTER TABLE "background_jobs" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS background_jobs_director ON "background_jobs";
CREATE POLICY background_jobs_director ON "background_jobs"
  USING (app_current_role() = 'DIRECTOR')
  WITH CHECK (app_current_role() = 'DIRECTOR');

DROP POLICY IF EXISTS background_jobs_self ON "background_jobs";
CREATE POLICY background_jobs_self ON "background_jobs"
  USING (actor_id = current_setting('app.current_user_id', true))
  WITH CHECK (actor_id = current_setting('app.current_user_id', true));

DROP POLICY IF EXISTS background_jobs_worker ON "background_jobs";
CREATE POLICY background_jobs_worker ON "background_jobs"
  USING (NULLIF(current_setting('app.current_user_id', true), '') IS NULL)
  WITH CHECK (NULLIF(current_setting('app.current_user_id', true), '') IS NULL);

GRANT SELECT, INSERT, UPDATE, DELETE ON "domain_events" TO qsystem_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "domain_event_deliveries" TO qsystem_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "idempotency_keys" TO qsystem_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "background_jobs" TO qsystem_app;
