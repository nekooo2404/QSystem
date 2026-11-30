-- P0: close the SECURITY DEFINER privilege gap in payroll totals.
-- The function is intentionally narrow: authenticated HR operators only,
-- one locked period, no direct exposure to PUBLIC, and no writes to PAID runs.

CREATE OR REPLACE FUNCTION public.app_recompute_payroll_period_totals(p_period_id TEXT)
RETURNS TABLE (
  total_gross_vnd DOUBLE PRECISION,
  total_net_vnd DOUBLE PRECISION,
  total_employer_ins DOUBLE PRECISION,
  total_pit_tax_vnd DOUBLE PRECISION,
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
  v_gross DOUBLE PRECISION;
  v_net DOUBLE PRECISION;
  v_er_ins DOUBLE PRECISION;
  v_pit DOUBLE PRECISION;
  v_ver INTEGER;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'PAYROLL_CALLER_REQUIRED' USING ERRCODE = '42501';
  END IF;

  v_role := public.app_current_role();
  IF v_role NOT IN ('DIRECTOR', 'MANAGER') THEN
    RAISE EXCEPTION 'PAYROLL_ROLE_FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  SELECT p.status
  INTO v_status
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
    COALESCE(ROUND(SUM(s.gross_salary_vnd))::DOUBLE PRECISION, 0),
    COALESCE(ROUND(SUM(s.net_salary_vnd))::DOUBLE PRECISION, 0),
    COALESCE(ROUND(SUM(s.er_insurance_total_vnd))::DOUBLE PRECISION, 0),
    COALESCE(ROUND(SUM(s.pit_tax_vnd))::DOUBLE PRECISION, 0)
  INTO v_gross, v_net, v_er_ins, v_pit
  FROM public.hrm_payslips s
  WHERE s.period_id = p_period_id;

  UPDATE public.hrm_payroll_periods p
  SET
    total_gross_vnd = v_gross,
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
