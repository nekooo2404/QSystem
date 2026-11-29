# QHRM Module

## Responsibility
Human resources lifecycle: employee profiles & contracts, shifts & attendance check-in/out, overtime, leave requests & balances, holidays, payroll generation (`SECURITY DEFINER`), recruitment, onboarding, performance reviews, training, and HRM analytics/privacy governance.

## Entry Points
- Public API: `src/modules/hrm/index.ts`
- NestJS Module: `src/modules/hrm/hrm.module.ts`
- Controllers: `hrm-core.controller.ts`, `hrm-profiles.controller.ts`, `hrm-attendance.controller.ts`, `hrm-leave.controller.ts`, `hrm-payroll.controller.ts`, `hrm-recruitment.controller.ts`, `hrm-performance.controller.ts`, `hrm-analytics.controller.ts`

## Public API
- `HrmModule`, `HrmCoreService`, `HrmProfilesService`, `HrmAttendanceService`, `HrmLeaveService`, `HrmPayrollService`, `HrmRecruitmentService`, `HrmPerformanceService`, `HrmAnalyticsService`

## Dependencies
- `iam/`, `common/abilities.factory.ts`, `common/audit.service.ts`, `infrastructure/`, `prisma/`

## Owned Data
- `HrmEmployeeProfile`, `HrmContract`, `HrmDocument`, `HrmShift`, `Attendance`, `HrmOvertime`, `LeaveRequest`, `HrmLeaveBalance`, `HrmHoliday`, `HrmPayrollRun`, `HrmPayslip`, `HrmJobPosting`, `HrmCandidate`, `HrmInterview`, `HrmOnboarding*`, `HrmPerformance*`, `HrmTraining*`, `Event`

## Business Rules
- Payroll calculations execute atomically with Vietnam timezone (`vn-time.ts`) and consistent rounding rules.
- Privacy export/deletion respects legal hold flags before purge.

## Security Constraints
- Payroll generation uses `SECURITY DEFINER` PostgreSQL RPCs so `qsystem_app` never needs superuser privileges.
- Salary and payslip endpoints are strictly scoped by role (`DIRECTOR` / authorized HR vs. self-only).

## Tests
- `apps/api/test/hrm.spec.ts`
- `apps/api/test/payroll-consistency.spec.ts`
- `apps/api/test/performance-hardening.spec.ts`
- `apps/api/test/enterprise-golive-authz-payroll.integration.spec.ts`

## Related Modules
- `modules/organization/` (`User`, `Department`), `modules/reporting/` (HRM overview)
