-- Allow the least-privilege background worker role (`qsystem_worker`) to run
-- the parameterless SECURITY DEFINER `app_hrm_reminders()` reminder sweep.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'qsystem_worker')
     AND EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'app_hrm_reminders') THEN
    GRANT EXECUTE ON FUNCTION app_hrm_reminders() TO qsystem_worker;
  END IF;
END $$;
