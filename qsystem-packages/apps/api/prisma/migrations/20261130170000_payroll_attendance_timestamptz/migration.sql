-- Upgrade transactional timestamps in payroll and attendance tables to TIMESTAMPTZ(3)
-- so timezone-aware UTC instants are preserved unambiguously across regions.

ALTER TABLE "attendance_records"
  ALTER COLUMN "check_in_at" TYPE TIMESTAMPTZ(3) USING "check_in_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "check_out_at" TYPE TIMESTAMPTZ(3) USING "check_out_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "created_at" TYPE TIMESTAMPTZ(3) USING "created_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "updated_at" TYPE TIMESTAMPTZ(3) USING "updated_at" AT TIME ZONE 'UTC';

ALTER TABLE "hrm_payroll_periods"
  ALTER COLUMN "finalized_at" TYPE TIMESTAMPTZ(3) USING "finalized_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "created_at" TYPE TIMESTAMPTZ(3) USING "created_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "updated_at" TYPE TIMESTAMPTZ(3) USING "updated_at" AT TIME ZONE 'UTC';

ALTER TABLE "hrm_payroll_audits"
  ALTER COLUMN "created_at" TYPE TIMESTAMPTZ(3) USING "created_at" AT TIME ZONE 'UTC';

ALTER TABLE "hrm_payslips"
  ALTER COLUMN "created_at" TYPE TIMESTAMPTZ(3) USING "created_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "updated_at" TYPE TIMESTAMPTZ(3) USING "updated_at" AT TIME ZONE 'UTC';
