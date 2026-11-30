-- Performance (EXPLAIN ANALYZE evidence):
-- Wrapping SECURITY DEFINER `public.app_current_role()` and `current_setting(...)`
-- inside scalar subqueries `(SELECT ...)` allows PostgreSQL to evaluate them
-- once per query as an InitPlan instead of executing a `users` lookup per row.
-- Zero change to authorization semantics; identical RLS boundaries preserved.

-- 1. tasks
DROP POLICY IF EXISTS tasks_company ON "tasks";
CREATE POLICY tasks_company ON "tasks"
  FOR ALL
  USING ((SELECT public.app_current_role()) = 'DIRECTOR'::"Role")
  WITH CHECK ((SELECT public.app_current_role()) = 'DIRECTOR'::"Role");

DROP POLICY IF EXISTS tasks_department ON "tasks";
CREATE POLICY tasks_department ON "tasks"
  FOR ALL
  USING (
    (SELECT public.app_current_role()) = 'MANAGER'::"Role"
    AND (
      department_id IN (SELECT public.app_managed_departments())
      OR owner_id = (SELECT NULLIF(current_setting('app.current_user_id', true), ''))
      OR assignee_id = (SELECT NULLIF(current_setting('app.current_user_id', true), ''))
    )
  )
  WITH CHECK (
    (SELECT public.app_current_role()) = 'MANAGER'::"Role"
    AND (
      department_id IN (SELECT public.app_managed_departments())
      OR owner_id = (SELECT NULLIF(current_setting('app.current_user_id', true), ''))
      OR assignee_id = (SELECT NULLIF(current_setting('app.current_user_id', true), ''))
    )
  );

DROP POLICY IF EXISTS tasks_self ON "tasks";
CREATE POLICY tasks_self ON "tasks"
  FOR ALL
  USING (
    owner_id = (SELECT NULLIF(current_setting('app.current_user_id', true), ''))
    OR assignee_id = (SELECT NULLIF(current_setting('app.current_user_id', true), ''))
  )
  WITH CHECK (
    owner_id = (SELECT NULLIF(current_setting('app.current_user_id', true), ''))
    OR assignee_id = (SELECT NULLIF(current_setting('app.current_user_id', true), ''))
  );

-- 2. crm_customers
DROP POLICY IF EXISTS crm_customers_company ON "crm_customers";
CREATE POLICY crm_customers_company ON "crm_customers"
  FOR ALL
  USING ((SELECT public.app_current_role()) = 'DIRECTOR'::"Role")
  WITH CHECK ((SELECT public.app_current_role()) = 'DIRECTOR'::"Role");

DROP POLICY IF EXISTS crm_customers_manager ON "crm_customers";
CREATE POLICY crm_customers_manager ON "crm_customers"
  FOR ALL
  USING (
    (SELECT public.app_current_role()) = 'MANAGER'::"Role"
    AND (
      owner_id = (SELECT NULLIF(current_setting('app.current_user_id', true), ''))
      OR department_id IN (SELECT public.app_managed_departments())
    )
  )
  WITH CHECK (
    (SELECT public.app_current_role()) = 'MANAGER'::"Role"
    AND (
      owner_id = (SELECT NULLIF(current_setting('app.current_user_id', true), ''))
      OR department_id IN (SELECT public.app_managed_departments())
    )
  );

DROP POLICY IF EXISTS crm_customers_self ON "crm_customers";
CREATE POLICY crm_customers_self ON "crm_customers"
  FOR ALL
  USING (
    (SELECT public.app_current_role()) = 'EMPLOYEE'::"Role"
    AND (
      owner_id = (SELECT NULLIF(current_setting('app.current_user_id', true), ''))
      OR created_by_id = (SELECT NULLIF(current_setting('app.current_user_id', true), ''))
    )
  )
  WITH CHECK (
    (SELECT public.app_current_role()) = 'EMPLOYEE'::"Role"
    AND (
      owner_id = (SELECT NULLIF(current_setting('app.current_user_id', true), ''))
      OR created_by_id = (SELECT NULLIF(current_setting('app.current_user_id', true), ''))
    )
  );

-- 3. crm_deals
DROP POLICY IF EXISTS crm_deals_company ON "crm_deals";
CREATE POLICY crm_deals_company ON "crm_deals"
  FOR ALL
  USING ((SELECT public.app_current_role()) = 'DIRECTOR'::"Role")
  WITH CHECK ((SELECT public.app_current_role()) = 'DIRECTOR'::"Role");
