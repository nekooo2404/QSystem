-- Section 3: Performance, Data Consistency, Unified RLS & Strategic Indexing
-- 1. Schema fixes:
--    - tasks.completed_at (TIMESTAMPTZ) so completion analytics never drift on later edits
--    - social_conversations.last_message_id (read-model pointer eliminating N+1)
--    - hrm_payroll_periods.version + input_snapshot, hrm_payslips.version (atomic payroll)
-- 2. P0 Unified PostgreSQL Row-Level Security (RLS) for sensitive HRM & Messenger/QSocial tables.
-- 3. Strategic composite & partial indexes matching hot query plans (no duplicates).

-- ============ 1. Schema Enhancements & Backfills ============

ALTER TABLE "tasks"
  ADD COLUMN IF NOT EXISTS "completed_at" TIMESTAMPTZ(3);

UPDATE "tasks"
SET "completed_at" = "updated_at"
WHERE "status" = 'Hoàn thành' AND "completed_at" IS NULL;

ALTER TABLE "social_conversations"
  ADD COLUMN IF NOT EXISTS "last_message_id" TEXT;

UPDATE "social_conversations" c
SET "last_message_id" = latest.id
FROM (
  SELECT DISTINCT ON ("conversation_id") "id", "conversation_id"
  FROM "social_messages"
  ORDER BY "conversation_id", "created_at" DESC, "id" DESC
) latest
WHERE c."id" = latest."conversation_id" AND c."last_message_id" IS NULL;

ALTER TABLE "hrm_payroll_periods"
  ADD COLUMN IF NOT EXISTS "input_snapshot" JSONB,
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "hrm_payslips"
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

-- ============ 2. P0 RLS Helper Functions (SECURITY DEFINER) ============

CREATE OR REPLACE FUNCTION app_can_manage_user(p_user_id TEXT)
RETURNS BOOLEAN AS $$
DECLARE
  v_uid TEXT := current_setting('app.current_user_id', true);
  v_role "Role";
BEGIN
  IF v_uid IS NULL OR v_uid = '' THEN
    RETURN FALSE;
  END IF;
  IF p_user_id = v_uid THEN
    RETURN TRUE;
  END IF;
  v_role := app_current_role();
  IF v_role = 'DIRECTOR' THEN
    RETURN TRUE;
  END IF;
  IF v_role = 'MANAGER' THEN
    RETURN EXISTS (
      SELECT 1
      FROM users u
      WHERE u.id = p_user_id
        AND (
          u.reports_to_id = v_uid
          OR (u.department_id IS NOT NULL AND u.department_id IN (SELECT app_managed_departments()))
        )
    );
  END IF;
  RETURN FALSE;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION app_is_conversation_member(p_conv_id TEXT)
RETURNS BOOLEAN AS $$
DECLARE
  v_uid TEXT := current_setting('app.current_user_id', true);
BEGIN
  IF v_uid IS NULL OR v_uid = '' THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (
    SELECT 1
    FROM social_conversation_members m
    WHERE m.conversation_id = p_conv_id
      AND m.user_id = v_uid
  );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp;

GRANT EXECUTE ON FUNCTION app_can_manage_user(TEXT) TO qsystem_app;
GRANT EXECUTE ON FUNCTION app_is_conversation_member(TEXT) TO qsystem_app;

-- ============ 3. P0 RLS Policies: Sensitive HRM Tables ============

-- hrm_employee_profiles (PII: national ID, tax code, bank account)
ALTER TABLE "hrm_employee_profiles" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hrm_profiles_scoped ON "hrm_employee_profiles";
CREATE POLICY hrm_profiles_scoped ON "hrm_employee_profiles"
  FOR ALL
  USING (app_can_manage_user(user_id))
  WITH CHECK (app_can_manage_user(user_id));

-- hrm_contracts (salary & labor contracts)
ALTER TABLE "hrm_contracts" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hrm_contracts_read ON "hrm_contracts";
CREATE POLICY hrm_contracts_read ON "hrm_contracts"
  FOR SELECT
  USING (app_can_manage_user(user_id));
DROP POLICY IF EXISTS hrm_contracts_write ON "hrm_contracts";
CREATE POLICY hrm_contracts_write ON "hrm_contracts"
  FOR ALL
  USING (app_current_role() IN ('DIRECTOR', 'MANAGER') AND app_can_manage_user(user_id))
  WITH CHECK (app_current_role() IN ('DIRECTOR', 'MANAGER') AND app_can_manage_user(user_id));

-- hrm_documents
ALTER TABLE "hrm_documents" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hrm_documents_scoped ON "hrm_documents";
CREATE POLICY hrm_documents_scoped ON "hrm_documents"
  FOR ALL
  USING (app_can_manage_user(user_id))
  WITH CHECK (app_can_manage_user(user_id));

-- hrm_overtime_requests
ALTER TABLE "hrm_overtime_requests" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hrm_overtime_scoped ON "hrm_overtime_requests";
CREATE POLICY hrm_overtime_scoped ON "hrm_overtime_requests"
  FOR ALL
  USING (app_can_manage_user(user_id))
  WITH CHECK (app_can_manage_user(user_id));

-- hrm_annual_leave_balances
ALTER TABLE "hrm_annual_leave_balances" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hrm_leave_balances_read ON "hrm_annual_leave_balances";
CREATE POLICY hrm_leave_balances_read ON "hrm_annual_leave_balances"
  FOR SELECT
  USING (app_can_manage_user(user_id));
DROP POLICY IF EXISTS hrm_leave_balances_write ON "hrm_annual_leave_balances";
CREATE POLICY hrm_leave_balances_write ON "hrm_annual_leave_balances"
  FOR ALL
  USING (app_current_role() IN ('DIRECTOR', 'MANAGER') AND app_can_manage_user(user_id))
  WITH CHECK (app_current_role() IN ('DIRECTOR', 'MANAGER') AND app_can_manage_user(user_id));

-- hrm_payroll_periods (readable by authenticated staff for their period metadata; mutations DIRECTOR/MANAGER)
ALTER TABLE "hrm_payroll_periods" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hrm_payroll_periods_read ON "hrm_payroll_periods";
CREATE POLICY hrm_payroll_periods_read ON "hrm_payroll_periods"
  FOR SELECT
  USING (NULLIF(current_setting('app.current_user_id', true), '') IS NOT NULL);
DROP POLICY IF EXISTS hrm_payroll_periods_write ON "hrm_payroll_periods";
CREATE POLICY hrm_payroll_periods_write ON "hrm_payroll_periods"
  FOR ALL
  USING (app_current_role() IN ('DIRECTOR', 'MANAGER'))
  WITH CHECK (app_current_role() IN ('DIRECTOR', 'MANAGER'));

-- hrm_payslips (STRICT salary isolation: self, direct/dept manager, or DIRECTOR)
ALTER TABLE "hrm_payslips" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hrm_payslips_read ON "hrm_payslips";
CREATE POLICY hrm_payslips_read ON "hrm_payslips"
  FOR SELECT
  USING (app_can_manage_user(user_id));
DROP POLICY IF EXISTS hrm_payslips_write ON "hrm_payslips";
CREATE POLICY hrm_payslips_write ON "hrm_payslips"
  FOR ALL
  USING (app_current_role() IN ('DIRECTOR', 'MANAGER') AND app_can_manage_user(user_id))
  WITH CHECK (app_current_role() IN ('DIRECTOR', 'MANAGER') AND app_can_manage_user(user_id));

-- hrm_performance_reviews, goals, peer feedbacks
ALTER TABLE "hrm_performance_reviews" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hrm_perf_reviews_scoped ON "hrm_performance_reviews";
CREATE POLICY hrm_perf_reviews_scoped ON "hrm_performance_reviews"
  FOR ALL
  USING (
    app_can_manage_user(user_id)
    OR reviewer_id = current_setting('app.current_user_id', true)
  )
  WITH CHECK (
    app_can_manage_user(user_id)
    OR reviewer_id = current_setting('app.current_user_id', true)
  );

ALTER TABLE "hrm_performance_goals" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hrm_perf_goals_scoped ON "hrm_performance_goals";
CREATE POLICY hrm_perf_goals_scoped ON "hrm_performance_goals"
  FOR ALL
  USING (EXISTS (SELECT 1 FROM hrm_performance_reviews r WHERE r.id = review_id))
  WITH CHECK (EXISTS (SELECT 1 FROM hrm_performance_reviews r WHERE r.id = review_id));

ALTER TABLE "hrm_peer_feedbacks" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hrm_peer_feedbacks_scoped ON "hrm_peer_feedbacks";
CREATE POLICY hrm_peer_feedbacks_scoped ON "hrm_peer_feedbacks"
  FOR ALL
  USING (
    from_user_id = current_setting('app.current_user_id', true)
    OR EXISTS (SELECT 1 FROM hrm_performance_reviews r WHERE r.id = review_id)
  )
  WITH CHECK (
    from_user_id = current_setting('app.current_user_id', true)
    OR app_current_role() = 'DIRECTOR'
  );

-- hrm_onboarding_plans & tasks
ALTER TABLE "hrm_onboarding_plans" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hrm_onboarding_plans_scoped ON "hrm_onboarding_plans";
CREATE POLICY hrm_onboarding_plans_scoped ON "hrm_onboarding_plans"
  FOR ALL
  USING (
    app_can_manage_user(user_id)
    OR mentor_id = current_setting('app.current_user_id', true)
  )
  WITH CHECK (
    app_can_manage_user(user_id)
    OR mentor_id = current_setting('app.current_user_id', true)
  );

ALTER TABLE "hrm_onboarding_tasks" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hrm_onboarding_tasks_scoped ON "hrm_onboarding_tasks";
CREATE POLICY hrm_onboarding_tasks_scoped ON "hrm_onboarding_tasks"
  FOR ALL
  USING (
    assignee_id = current_setting('app.current_user_id', true)
    OR EXISTS (SELECT 1 FROM hrm_onboarding_plans p WHERE p.id = plan_id)
  )
  WITH CHECK (
    assignee_id = current_setting('app.current_user_id', true)
    OR EXISTS (SELECT 1 FROM hrm_onboarding_plans p WHERE p.id = plan_id)
  );

-- ============ 4. P0 RLS Policies: Private Messenger & Stories ============

ALTER TABLE "social_conversations" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS social_conversations_member ON "social_conversations";
CREATE POLICY social_conversations_member ON "social_conversations"
  FOR ALL
  USING (
    created_by_id = current_setting('app.current_user_id', true)
    OR app_is_conversation_member(id)
  )
  WITH CHECK (
    created_by_id = current_setting('app.current_user_id', true)
    OR app_is_conversation_member(id)
  );

ALTER TABLE "social_conversation_members" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS social_conv_members_scoped ON "social_conversation_members";
CREATE POLICY social_conv_members_scoped ON "social_conversation_members"
  FOR ALL
  USING (
    user_id = current_setting('app.current_user_id', true)
    OR app_is_conversation_member(conversation_id)
  )
  WITH CHECK (
    user_id = current_setting('app.current_user_id', true)
    OR app_is_conversation_member(conversation_id)
  );

ALTER TABLE "social_messages" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS social_messages_member ON "social_messages";
CREATE POLICY social_messages_member ON "social_messages"
  FOR SELECT
  USING (app_is_conversation_member(conversation_id));
DROP POLICY IF EXISTS social_messages_insert ON "social_messages";
CREATE POLICY social_messages_insert ON "social_messages"
  FOR INSERT
  WITH CHECK (
    sender_id = current_setting('app.current_user_id', true)
    AND app_is_conversation_member(conversation_id)
  );
DROP POLICY IF EXISTS social_messages_update ON "social_messages";
CREATE POLICY social_messages_update ON "social_messages"
  FOR UPDATE
  USING (sender_id = current_setting('app.current_user_id', true))
  WITH CHECK (sender_id = current_setting('app.current_user_id', true));

ALTER TABLE "social_message_hiddens" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS social_msg_hiddens_self ON "social_message_hiddens";
CREATE POLICY social_msg_hiddens_self ON "social_message_hiddens"
  FOR ALL
  USING (user_id = current_setting('app.current_user_id', true))
  WITH CHECK (user_id = current_setting('app.current_user_id', true));

ALTER TABLE "social_stories" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS social_stories_read ON "social_stories";
CREATE POLICY social_stories_read ON "social_stories"
  FOR SELECT
  USING (NULLIF(current_setting('app.current_user_id', true), '') IS NOT NULL);
DROP POLICY IF EXISTS social_stories_write ON "social_stories";
CREATE POLICY social_stories_write ON "social_stories"
  FOR ALL
  USING (author_id = current_setting('app.current_user_id', true) OR app_current_role() = 'DIRECTOR')
  WITH CHECK (author_id = current_setting('app.current_user_id', true) OR app_current_role() = 'DIRECTOR');

ALTER TABLE "social_story_views" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS social_story_views_scoped ON "social_story_views";
CREATE POLICY social_story_views_scoped ON "social_story_views"
  FOR ALL
  USING (
    viewer_id = current_setting('app.current_user_id', true)
    OR EXISTS (
      SELECT 1 FROM social_stories s
      WHERE s.id = story_id AND s.author_id = current_setting('app.current_user_id', true)
    )
  )
  WITH CHECK (viewer_id = current_setting('app.current_user_id', true));

-- Ensure restricted app role has baseline DML privileges on all schema tables/sequences
-- (row-level isolation is enforced by PostgreSQL RLS policies above).
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO qsystem_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO qsystem_app;

-- ============ 5. Strategic Indexes (Section 3.4 — Non-Duplicate, Plan-Aligned) ============

-- My tasks (assignee keyset pagination)
CREATE INDEX IF NOT EXISTS "tasks_assignee_created_id_idx"
  ON "tasks" ("assignee_id", "created_at" DESC, "id" DESC);

-- Department tasks by status (keyset pagination)
CREATE INDEX IF NOT EXISTS "tasks_dept_status_created_id_idx"
  ON "tasks" ("department_id", "status", "created_at" DESC, "id" DESC);

-- Partial index for overdue / open tasks only (excludes completed rows)
CREATE INDEX IF NOT EXISTS "tasks_open_due_date_idx"
  ON "tasks" ("due_date")
  WHERE "status" <> 'Hoàn thành';

-- Project task listing (keyset pagination)
CREATE INDEX IF NOT EXISTS "tasks_project_created_id_idx"
  ON "tasks" ("project_id", "created_at" DESC, "id" DESC);

-- Task completion analytics by completed_at
CREATE INDEX IF NOT EXISTS "tasks_completed_at_idx"
  ON "tasks" ("completed_at" DESC)
  WHERE "completed_at" IS NOT NULL;

-- Stable Messenger message pagination
CREATE INDEX IF NOT EXISTS "social_messages_conv_created_id_idx"
  ON "social_messages" ("conversation_id", "created_at" DESC, "id" DESC);

-- News feed ordering with visibility, group, pin
CREATE INDEX IF NOT EXISTS "social_posts_feed_idx"
  ON "social_posts" ("visibility", "group_id", "pinned" DESC, "created_at" DESC)
  WHERE "deleted_at" IS NULL;

-- Partial index for Notification Worker polling PENDING rows only
CREATE INDEX IF NOT EXISTS "notifications_pending_worker_idx"
  ON "notifications" ("next_attempt_at", "locked_until", "created_at")
  WHERE "status" = 'PENDING';

-- Non-sensitive internal colleague directory lookup (SECURITY DEFINER) for
-- display names/avatars in QSocial groups, @mentions, Messenger, and HRM
-- job postings / peer feedback without weakening RLS on the `users` table.
CREATE OR REPLACE FUNCTION app_public_user_directory(
  p_ids TEXT[] DEFAULT NULL,
  p_search TEXT DEFAULT NULL,
  p_limit INT DEFAULT 100
)
RETURNS TABLE (
  id TEXT,
  name TEXT,
  avatar_url TEXT,
  job_title TEXT,
  department_id TEXT,
  role TEXT,
  status TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id, u.name, u.avatar_url, u.job_title, u.department_id, u.role::text, u.status::text
  FROM users u
  WHERE u.status = 'ACTIVE'
    AND (p_ids IS NULL OR u.id = ANY(p_ids))
    AND (p_search IS NULL OR p_search = '' OR u.name ILIKE '%' || p_search || '%')
  ORDER BY u.name ASC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
$$;

GRANT EXECUTE ON FUNCTION app_public_user_directory(TEXT[], TEXT, INT) TO qsystem_app;

DROP POLICY IF EXISTS social_conversation_members_insert_policy ON social_conversation_members;
CREATE POLICY social_conversation_members_insert_policy ON social_conversation_members
  FOR INSERT WITH CHECK (
    user_id = current_setting('app.current_user_id', true)
    OR EXISTS (
      SELECT 1 FROM social_conversations c
      WHERE c.id = social_conversation_members.conversation_id
        AND c.created_by_id = current_setting('app.current_user_id', true)
    )
    OR EXISTS (
      SELECT 1 FROM social_conversation_members m
      WHERE m.conversation_id = social_conversation_members.conversation_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.role = 'ADMIN'
    )
  );
