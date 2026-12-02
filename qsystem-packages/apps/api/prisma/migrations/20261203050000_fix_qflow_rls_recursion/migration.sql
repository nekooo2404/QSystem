-- Fix mutual RLS recursion between flow_requests and flow_approval_steps under least-privilege qsystem_app role

CREATE OR REPLACE FUNCTION public.app_has_flow_step_role(p_request_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.flow_approval_steps s
    WHERE s.request_id = p_request_id
      AND s.required_role = public.app_current_role()
  );
$$;

CREATE OR REPLACE FUNCTION public.app_can_access_flow_request(p_request_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.flow_requests r
    WHERE r.id = p_request_id
      AND r.tenant_id = COALESCE(NULLIF(current_setting('app.current_tenant_id', true), ''), 'qsystem-default')
      AND (
        r.requester_id = current_setting('app.current_user_id', true)
        OR (r.department_id IS NOT NULL AND r.department_id IN (SELECT public.app_managed_departments()))
      )
  );
$$;

DROP POLICY IF EXISTS flow_requests_select ON "flow_requests";
CREATE POLICY flow_requests_select ON "flow_requests"
  FOR SELECT
  USING (
    (SELECT public.app_current_role()) = 'DIRECTOR'
    OR requester_id = (SELECT current_setting('app.current_user_id', true))
    OR (department_id IS NOT NULL AND department_id IN (SELECT public.app_managed_departments()))
    OR public.app_has_flow_step_role("flow_requests".id)
    OR EXISTS (
      SELECT 1 FROM "approval_delegations" d
      WHERE d.to_user_id = (SELECT current_setting('app.current_user_id', true))
        AND d.starts_at <= CURRENT_TIMESTAMP
        AND d.ends_at >= CURRENT_TIMESTAMP
    )
  );

DROP POLICY IF EXISTS flow_requests_update ON "flow_requests";
CREATE POLICY flow_requests_update ON "flow_requests"
  FOR UPDATE
  USING (
    (SELECT public.app_current_role()) = 'DIRECTOR'
    OR requester_id = (SELECT current_setting('app.current_user_id', true))
    OR (department_id IS NOT NULL AND department_id IN (SELECT public.app_managed_departments()))
    OR public.app_has_flow_step_role("flow_requests".id)
    OR EXISTS (
      SELECT 1 FROM "approval_delegations" d
      WHERE d.to_user_id = (SELECT current_setting('app.current_user_id', true))
        AND d.starts_at <= CURRENT_TIMESTAMP
        AND d.ends_at >= CURRENT_TIMESTAMP
    )
  )
  WITH CHECK (true);

DROP POLICY IF EXISTS flow_approval_steps_access ON "flow_approval_steps";
CREATE POLICY flow_approval_steps_access ON "flow_approval_steps"
  FOR ALL
  USING (
    (SELECT public.app_current_role()) = 'DIRECTOR'
    OR required_role = (SELECT public.app_current_role())
    OR public.app_can_access_flow_request("flow_approval_steps".request_id)
    OR EXISTS (
      SELECT 1 FROM "approval_delegations" d
      WHERE d.to_user_id = (SELECT current_setting('app.current_user_id', true))
        AND d.starts_at <= CURRENT_TIMESTAMP
        AND d.ends_at >= CURRENT_TIMESTAMP
    )
  )
  WITH CHECK (true);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'qsystem_app') THEN
    GRANT EXECUTE ON FUNCTION public.app_has_flow_step_role(TEXT) TO qsystem_app;
    GRANT EXECUTE ON FUNCTION public.app_can_access_flow_request(TEXT) TO qsystem_app;
  END IF;
END
$$;
