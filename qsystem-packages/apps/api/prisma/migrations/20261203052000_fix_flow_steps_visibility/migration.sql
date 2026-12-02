-- Ensure approvers assigned to any step of a FlowRequest can read all sibling steps of that same request
-- so multi-step approval progression calculates remaining steps accurately under qsystem_app RLS.

DROP POLICY IF EXISTS flow_approval_steps_access ON "flow_approval_steps";
CREATE POLICY flow_approval_steps_access ON "flow_approval_steps"
  FOR ALL
  USING (
    (SELECT public.app_current_role()) = 'DIRECTOR'
    OR required_role = (SELECT public.app_current_role())
    OR public.app_can_access_flow_request("flow_approval_steps".request_id)
    OR public.app_has_flow_step_role("flow_approval_steps".request_id)
    OR EXISTS (
      SELECT 1 FROM "approval_delegations" d
      WHERE d.to_user_id = (SELECT current_setting('app.current_user_id', true))
        AND d.starts_at <= CURRENT_TIMESTAMP
        AND d.ends_at >= CURRENT_TIMESTAMP
    )
  )
  WITH CHECK (true);
