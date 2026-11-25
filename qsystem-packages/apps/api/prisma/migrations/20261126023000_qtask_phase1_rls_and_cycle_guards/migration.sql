-- QTask Phase 1 Hardening:
-- 1. Tighten task_dependencies SELECT RLS policy from OR to AND so required Prisma relations never reference hidden tasks.
-- 2. Add converted_task_id FK (ON DELETE SET NULL) on task_checklist_items.
-- 3. Add SECURITY DEFINER recursive cycle-detection functions serialized via advisory xact lock.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'task_checklist_items_converted_task_id_fkey') THEN
    ALTER TABLE "task_checklist_items" ADD CONSTRAINT "task_checklist_items_converted_task_id_fkey"
      FOREIGN KEY ("converted_task_id") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END
$$;

DROP POLICY IF EXISTS task_dependencies_select ON "task_dependencies";
CREATE POLICY task_dependencies_select ON "task_dependencies"
  FOR SELECT
  USING (app_can_access_task(task_id) AND app_can_access_task(depends_on_task_id));

CREATE OR REPLACE FUNCTION app_would_create_parent_cycle(p_task_id TEXT, p_parent_task_id TEXT)
RETURNS BOOLEAN AS $$
BEGIN
  IF p_parent_task_id IS NULL THEN
    RETURN FALSE;
  END IF;
  IF p_task_id IS NOT NULL AND p_task_id = p_parent_task_id THEN
    RETURN TRUE;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('qtask_parent_graph_lock', 0));
  IF p_task_id IS NULL THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (
    WITH RECURSIVE ancestors(id, depth) AS (
      SELECT t.parent_task_id, 1
      FROM tasks t
      WHERE t.id = p_parent_task_id AND t.parent_task_id IS NOT NULL
      UNION
      SELECT t.parent_task_id, a.depth + 1
      FROM tasks t
      INNER JOIN ancestors a ON t.id = a.id
      WHERE t.parent_task_id IS NOT NULL AND a.depth < 1024
    )
    SELECT 1 FROM ancestors WHERE id = p_task_id OR id = p_parent_task_id
  );
END;
$$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION app_would_create_dependency_cycle(p_task_id TEXT, p_depends_on_task_id TEXT)
RETURNS BOOLEAN AS $$
BEGIN
  IF p_task_id IS NULL OR p_depends_on_task_id IS NULL THEN
    RETURN FALSE;
  END IF;
  IF p_task_id = p_depends_on_task_id THEN
    RETURN TRUE;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('qtask_dependency_graph_lock', 0));
  RETURN EXISTS (
    WITH RECURSIVE prereqs(id, depth) AS (
      SELECT d.depends_on_task_id, 1
      FROM task_dependencies d
      WHERE d.task_id = p_depends_on_task_id
      UNION
      SELECT d.depends_on_task_id, p.depth + 1
      FROM task_dependencies d
      INNER JOIN prereqs p ON d.task_id = p.id
      WHERE p.depth < 1024
    )
    SELECT 1 FROM prereqs WHERE id = p_task_id
  );
END;
$$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp;

GRANT EXECUTE ON FUNCTION app_would_create_parent_cycle(TEXT, TEXT) TO qsystem_app;
GRANT EXECUTE ON FUNCTION app_would_create_dependency_cycle(TEXT, TEXT) TO qsystem_app;
