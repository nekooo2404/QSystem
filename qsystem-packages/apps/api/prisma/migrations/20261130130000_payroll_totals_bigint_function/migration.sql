-- Keep the payroll SECURITY DEFINER return contract aligned with BIGINT money columns.
DROP FUNCTION IF EXISTS public.app_recompute_payroll_period_totals(TEXT);

CREATE FUNCTION public.app_recompute_payroll_period_totals(p_period_id TEXT)
RETURNS TABLE (
  total_gross_vnd BIGINT,
  total_net_vnd BIGINT,
  total_employer_ins BIGINT,
  total_pit_tax_vnd BIGINT,
  version INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid TEXT := NULLIF(current_setting('app.current_user_id', true), '');
  v_role "Role";
  v_status "HrmPayrollStatus";
  v_gross BIGINT;
  v_net BIGINT;
  v_er_ins BIGINT;
  v_pit BIGINT;
  v_ver INTEGER;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'PAYROLL_CALLER_REQUIRED' USING ERRCODE = '42501';
  END IF;
  v_role := public.app_current_role();
  IF v_role NOT IN ('DIRECTOR', 'MANAGER') THEN
    RAISE EXCEPTION 'PAYROLL_ROLE_FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  SELECT p.status INTO v_status
  FROM public.hrm_payroll_periods p
  WHERE p.id = p_period_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAYROLL_PERIOD_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF v_status = 'PAID' THEN
    RAISE EXCEPTION 'PAYROLL_PERIOD_PAID' USING ERRCODE = '55000';
  END IF;

  SELECT
    COALESCE(ROUND(SUM(s.gross_salary_vnd))::BIGINT, 0),
    COALESCE(ROUND(SUM(s.net_salary_vnd))::BIGINT, 0),
    COALESCE(ROUND(SUM(s.er_insurance_total_vnd))::BIGINT, 0),
    COALESCE(ROUND(SUM(s.pit_tax_vnd))::BIGINT, 0)
  INTO v_gross, v_net, v_er_ins, v_pit
  FROM public.hrm_payslips s
  WHERE s.period_id = p_period_id;

  UPDATE public.hrm_payroll_periods p
  SET total_gross_vnd = v_gross,
      total_net_vnd = v_net,
      total_employer_ins = v_er_ins,
      total_pit_tax_vnd = v_pit,
      version = p.version + 1,
      updated_at = NOW()
  WHERE p.id = p_period_id
  RETURNING p.total_gross_vnd, p.total_net_vnd, p.total_employer_ins,
            p.total_pit_tax_vnd, p.version
  INTO v_gross, v_net, v_er_ins, v_pit, v_ver;

  RETURN QUERY SELECT v_gross, v_net, v_er_ins, v_pit, v_ver;
END;
$$;

REVOKE ALL ON FUNCTION public.app_recompute_payroll_period_totals(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_recompute_payroll_period_totals(TEXT) TO qsystem_app;
