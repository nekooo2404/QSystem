-- QTask Phase 1 Expansion (additive, forward-only):
-- 1. Task hierarchy (parent_task_id) & recurrence columns + default status 'Cần làm' + migrate legacy 'Quá hạn' -> 'Đang làm'.
-- 2. Task checklist items, DAG dependencies, company-wide standardized tags & task_tags join table.
-- 3. SECURITY DEFINER task visibility helper + RLS policies + qsystem_app least-privilege grants.

ALTER TABLE "tasks" ALTER COLUMN "status" SET DEFAULT 'Cần làm';

ALTER TABLE "tasks" NO FORCE ROW LEVEL SECURITY;
UPDATE "tasks" SET "status" = 'Đang làm' WHERE "status" = 'Quá hạn';
ALTER TABLE "tasks" FORCE ROW LEVEL SECURITY;

ALTER TABLE "tasks"
  ADD COLUMN IF NOT EXISTS "parent_task_id" TEXT,
  ADD COLUMN IF NOT EXISTS "recurrence_rule" TEXT,
  ADD COLUMN IF NOT EXISTS "recurrence_end_date" TEXT,
  ADD COLUMN IF NOT EXISTS "recurrence_source_id" TEXT,
  ADD COLUMN IF NOT EXISTS "next_spawned_task_id" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "tasks_next_spawned_task_id_key" ON "tasks"("next_spawned_task_id");
CREATE INDEX IF NOT EXISTS "tasks_parent_task_id_idx" ON "tasks"("parent_task_id");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tasks_parent_task_id_fkey') THEN
    ALTER TABLE "tasks" ADD CONSTRAINT "tasks_parent_task_id_fkey"
      FOREIGN KEY ("parent_task_id") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tasks_next_spawned_task_id_fkey') THEN
    ALTER TABLE "tasks" ADD CONSTRAINT "tasks_next_spawned_task_id_fkey"
      FOREIGN KEY ("next_spawned_task_id") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tasks_no_self_parent_chk') THEN
    ALTER TABLE "tasks" ADD CONSTRAINT "tasks_no_self_parent_chk"
      CHECK ("parent_task_id" IS NULL OR "parent_task_id" <> "id");
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "task_checklist_items" (
  "id" TEXT NOT NULL,
  "task_id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "is_done" BOOLEAN NOT NULL DEFAULT false,
  "position" INTEGER NOT NULL DEFAULT 0,
  "converted_task_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "task_checklist_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "task_checklist_items_task_id_fkey"
    FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "task_checklist_items_task_id_position_idx"
  ON "task_checklist_items"("task_id", "position");

CREATE TABLE IF NOT EXISTS "task_dependencies" (
  "id" TEXT NOT NULL,
  "task_id" TEXT NOT NULL,
  "depends_on_task_id" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "task_dependencies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "task_dependencies_no_self_chk" CHECK ("task_id" <> "depends_on_task_id"),
  CONSTRAINT "task_dependencies_task_id_fkey"
    FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "task_dependencies_depends_on_task_id_fkey"
    FOREIGN KEY ("depends_on_task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "task_dependencies_task_id_depends_on_task_id_key"
  ON "task_dependencies"("task_id", "depends_on_task_id");
CREATE INDEX IF NOT EXISTS "task_dependencies_depends_on_task_id_idx"
  ON "task_dependencies"("depends_on_task_id");

CREATE TABLE IF NOT EXISTS "tags" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "color" TEXT NOT NULL DEFAULT 'blue',
  "created_by_id" TEXT NOT NULL,
  "tenant_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "tags_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "tags_created_by_id_fkey"
    FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "tags_name_key" ON "tags"("name");
CREATE UNIQUE INDEX IF NOT EXISTS "tags_lower_name_key" ON "tags"(LOWER("name"));

CREATE TABLE IF NOT EXISTS "task_tags" (
  "task_id" TEXT NOT NULL,
  "tag_id" TEXT NOT NULL,
  "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "task_tags_pkey" PRIMARY KEY ("task_id", "tag_id"),
  CONSTRAINT "task_tags_task_id_fkey"
    FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "task_tags_tag_id_fkey"
    FOREIGN KEY ("tag_id") REFERENCES "tags"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "task_tags_tag_id_idx" ON "task_tags"("tag_id");

-- SECURITY DEFINER helper evaluating task scope without recursive RLS triggers
CREATE OR REPLACE FUNCTION app_can_access_task(p_task_id TEXT)
RETURNS BOOLEAN AS $$
DECLARE
  v_uid TEXT := NULLIF(current_setting('app.current_user_id', true), '');
  v_role "Role";
BEGIN
  IF v_uid IS NULL OR p_task_id IS NULL THEN
    RETURN FALSE;
  END IF;
  SELECT u.role INTO v_role FROM users u WHERE u.id = v_uid;
  IF v_role IS NULL THEN
    RETURN FALSE;
  END IF;
  IF v_role = 'DIRECTOR' THEN
    RETURN EXISTS (SELECT 1 FROM tasks t WHERE t.id = p_task_id);
  END IF;
  IF v_role = 'MANAGER' THEN
    RETURN EXISTS (
      SELECT 1 FROM tasks t
      WHERE t.id = p_task_id
        AND (
          t.owner_id = v_uid
          OR t.assignee_id = v_uid
          OR (t.department_id IS NOT NULL AND t.department_id IN (SELECT app_managed_departments()))
        )
    );
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM tasks t
    WHERE t.id = p_task_id
      AND (t.owner_id = v_uid OR t.assignee_id = v_uid)
  );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp;

GRANT EXECUTE ON FUNCTION app_can_access_task(TEXT) TO qsystem_app;

-- Grants for restricted runtime role
GRANT SELECT, INSERT, UPDATE, DELETE ON
  "task_comments", "task_history", "task_attachments",
  "task_checklist_items", "task_dependencies", "tags", "task_tags"
  TO qsystem_app;

-- RLS on task_checklist_items
ALTER TABLE "task_checklist_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "task_checklist_items" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS task_checklist_items_scope ON "task_checklist_items";
CREATE POLICY task_checklist_items_scope ON "task_checklist_items"
  FOR ALL
  USING (app_can_access_task(task_id))
  WITH CHECK (app_can_access_task(task_id));

-- RLS on task_dependencies (visible if either endpoint task is visible; writable if blocked task & blocker are visible)
ALTER TABLE "task_dependencies" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "task_dependencies" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS task_dependencies_select ON "task_dependencies";
CREATE POLICY task_dependencies_select ON "task_dependencies"
  FOR SELECT
  USING (app_can_access_task(task_id) OR app_can_access_task(depends_on_task_id));
DROP POLICY IF EXISTS task_dependencies_write ON "task_dependencies";
CREATE POLICY task_dependencies_write ON "task_dependencies"
  FOR INSERT
  WITH CHECK (app_can_access_task(task_id) AND app_can_access_task(depends_on_task_id));
DROP POLICY IF EXISTS task_dependencies_delete ON "task_dependencies";
CREATE POLICY task_dependencies_delete ON "task_dependencies"
  FOR DELETE
  USING (app_can_access_task(task_id));

-- RLS on company-wide tags (all authenticated users read; DIRECTOR/MANAGER manage)
ALTER TABLE "tags" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tags" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tags_select ON "tags";
CREATE POLICY tags_select ON "tags"
  FOR SELECT
  USING (NULLIF(current_setting('app.current_user_id', true), '') IS NOT NULL);
DROP POLICY IF EXISTS tags_manage ON "tags";
CREATE POLICY tags_manage ON "tags"
  FOR ALL
  USING (app_current_role() IN ('DIRECTOR', 'MANAGER'))
  WITH CHECK (app_current_role() IN ('DIRECTOR', 'MANAGER'));

-- RLS on task_tags
ALTER TABLE "task_tags" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "task_tags" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS task_tags_scope ON "task_tags";
CREATE POLICY task_tags_scope ON "task_tags"
  FOR ALL
  USING (app_can_access_task(task_id))
  WITH CHECK (app_can_access_task(task_id));
