-- Allow QFlow approvers & specialist finance/asset reviewers to read the requester User row for flow_requests in their queue,
-- and allow WAREHOUSE role to update sales_orders status upon stock fulfillment.

CREATE OR REPLACE FUNCTION public.app_is_flow_requester_for_viewer(p_user_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.flow_requests r
    WHERE r.requester_id = p_user_id
      AND r.tenant_id = COALESCE(NULLIF(current_setting('app.current_tenant_id', true), ''), 'qsystem-default')
      AND (
        EXISTS (
          SELECT 1
          FROM public.flow_approval_steps s
          WHERE s.request_id = r.id
            AND s.required_role = public.app_current_role()
        )
        OR (
          r.status = 'APPROVED'
          AND public.app_current_role() IN ('ACCOUNTANT', 'ASSET_MANAGER')
        )
      )
  );
$$;

CREATE POLICY users_flow_approver_read ON "users"
  FOR SELECT
  USING (public.app_is_flow_requester_for_viewer("users".id));

CREATE POLICY sales_orders_warehouse_fulfill ON "sales_orders"
  FOR UPDATE
  USING ((SELECT public.app_current_role()) = 'WAREHOUSE')
  WITH CHECK ((SELECT public.app_current_role()) = 'WAREHOUSE');

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'qsystem_app') THEN
    GRANT EXECUTE ON FUNCTION public.app_is_flow_requester_for_viewer(TEXT) TO qsystem_app;
  END IF;
END
$$;
