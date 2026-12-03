import { z } from 'zod';
import { RoleSchema } from './auth';

/**
 * POST /org/departments body. Mirrors OrgService.createDepartment
 * (`name` required — empty → 400 INVALID_INPUT).
 */
export const CreateDepartmentSchema = z.object({
  name: z.string().min(1),
  managerId: z.string().optional(),
  parentId: z.string().optional(),
});
export type CreateDepartmentInput = z.infer<typeof CreateDepartmentSchema>;

/** PATCH /org/departments/:id body — all fields optional. */
export const UpdateDepartmentSchema = z.object({
  name: z.string().min(1).optional(),
  managerId: z.string().optional(),
  parentId: z.string().optional(),
});
export type UpdateDepartmentInput = z.infer<typeof UpdateDepartmentSchema>;

/** PATCH /org/users/:id body — all optional, ids nullable (clear assignment). */
export const UpdateUserSchema = z.object({
  role: RoleSchema.optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'DEACTIVATED']).optional(),
  jobTitle: z.string().trim().max(120).nullable().optional(),
  departmentId: z.string().nullable().optional(),
  reportsToId: z.string().nullable().optional(),
});
export type UpdateUserInput = z.infer<typeof UpdateUserSchema>;

/** POST /org/users body — create user within authorized org scope. */
export const CreateUserSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1),
  password: z.string().min(8),
  role: RoleSchema.default('EMPLOYEE'),
  jobTitle: z.string().trim().max(120).optional(),
  departmentId: z.string().min(1).nullable().optional(),
  reportsToId: z.string().min(1).nullable().optional(),
});
export type CreateUserInput = z.infer<typeof CreateUserSchema>;

/** HRM Phase 1 — Detailed Employee Profile, Contracts (VN Labor Law) & Documents. */
export const HrmContractTypeSchema = z.enum(['PROBATION', 'FIXED_TERM', 'INDEFINITE', 'SEASONAL']);
export type HrmContractType = z.infer<typeof HrmContractTypeSchema>;

export const HrmContractStatusSchema = z.enum(['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'ACTIVE', 'EXPIRED', 'TERMINATED']);
export type HrmContractStatus = z.infer<typeof HrmContractStatusSchema>;

const OptionalDateYmd = z
  .string()
  .date()
  .nullable()
  .optional();

export const UpdateHrmProfileSchema = z.object({
  employeeCode: z.string().trim().max(40).nullable().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  birthDate: OptionalDateYmd,
  nationalId: z.string().trim().max(30).nullable().optional(),
  nationalIdIssuedAt: OptionalDateYmd,
  nationalIdIssuedPlace: z.string().trim().max(160).nullable().optional(),
  taxCode: z.string().trim().max(30).nullable().optional(),
  socialInsuranceNo: z.string().trim().max(30).nullable().optional(),
  insuranceExpiresAt: OptionalDateYmd,
  benefitsSummary: z.string().trim().max(2000).nullable().optional(),
  workHistory: z.string().trim().max(5000).nullable().optional(),
  educationHistory: z.string().trim().max(5000).nullable().optional(),
  bankName: z.string().trim().max(120).nullable().optional(),
  bankAccount: z.string().trim().max(50).nullable().optional(),
  bankBranch: z.string().trim().max(120).nullable().optional(),
  permanentAddress: z.string().trim().max(300).nullable().optional(),
  currentAddress: z.string().trim().max(300).nullable().optional(),
  emergencyContactName: z.string().trim().max(120).nullable().optional(),
  emergencyContactPhone: z.string().trim().max(30).nullable().optional(),
  hireDate: OptionalDateYmd,
  dependentsCount: z.coerce.number().int().min(0).max(20).optional(),
});
export type UpdateHrmProfileInput = z.infer<typeof UpdateHrmProfileSchema>;

export const CreateHrmContractSchema = z.object({
  contractNo: z.string().trim().min(1).max(60),
  type: HrmContractTypeSchema.default('FIXED_TERM'),
  startDate: z.string().date(),
  endDate: OptionalDateYmd,
  baseSalaryVnd: z.coerce.number().int().min(0).max(2_000_000_000),
  allowanceVnd: z.coerce.number().int().min(0).max(500_000_000).default(0),
  workLocation: z.string().trim().max(200).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type CreateHrmContractInput = z.infer<typeof CreateHrmContractSchema>;

export const UpdateHrmContractStatusSchema = z.object({
  status: HrmContractStatusSchema,
  signedDocumentId: z.string().min(1).optional(),
  attestExternalSignature: z.literal(true).optional(),
});
export type UpdateHrmContractStatusInput = z.infer<typeof UpdateHrmContractStatusSchema>;

export const CreateHrmDocumentSchema = z.object({
  title: z.string().trim().min(1).max(160),
  category: z.enum(['ID_CARD', 'CONTRACT', 'DEGREE', 'CERTIFICATE', 'OTHER']).default('OTHER'),
  fileUrl: z.string().trim().min(1).max(2048),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().max(120).nullable().optional(),
  sizeBytes: z.coerce.number().int().min(0).nullable().optional(),
});
export type CreateHrmDocumentInput = z.infer<typeof CreateHrmDocumentSchema>;

/** HRM Phase 2 — Work Shifts, Advanced Attendance (Late/Early), Overtime (VN Labor Law Art. 98) & Timesheet. */
const TimeHm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Invalid HH:MM time');

export const CreateHrmShiftSchema = z.object({
  name: z.string().trim().min(2).max(100),
  startTime: TimeHm,
  endTime: TimeHm,
  breakMinutes: z.coerce.number().int().min(0).max(240).default(60),
  graceLateMinutes: z.coerce.number().int().min(0).max(60).default(10),
  standardHours: z.coerce.number().min(1).max(16).default(8),
  isDefault: z.boolean().optional(),
});
export type CreateHrmShiftInput = z.infer<typeof CreateHrmShiftSchema>;

export const HrmOvertimeDayTypeSchema = z.enum(['WEEKDAY', 'WEEKEND', 'HOLIDAY']);
export type HrmOvertimeDayType = z.infer<typeof HrmOvertimeDayTypeSchema>;

export const HrmRequestStatusSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED']);
export type HrmRequestStatus = z.infer<typeof HrmRequestStatusSchema>;

export const CreateHrmOvertimeSchema = z.object({
  date: z.string().date(),
  startTime: TimeHm,
  endTime: TimeHm,
  dayType: HrmOvertimeDayTypeSchema.default('WEEKDAY'),
  reason: z.string().trim().min(3).max(500),
});
export type CreateHrmOvertimeInput = z.infer<typeof CreateHrmOvertimeSchema>;

export const ReviewHrmOvertimeSchema = z.object({
  action: z.enum(['APPROVE', 'REJECT']),
  reviewNote: z.string().trim().max(300).optional(),
});
export type ReviewHrmOvertimeInput = z.infer<typeof ReviewHrmOvertimeSchema>;

/** HRM Phase 3 — Annual Leave Balance (VN Labor Code Art. 112-115) & Holidays. */
export const UpdateHrmLeaveBalanceSchema = z.object({
  year: z.coerce.number().int().min(2020).max(2100),
  baseDays: z.coerce.number().min(0).max(40).optional(),
  carryOverDays: z.coerce.number().min(0).max(30).optional(),
  adjustedDays: z.coerce.number().min(-30).max(30).optional(),
  notes: z.string().trim().max(300).nullable().optional(),
});
export type UpdateHrmLeaveBalanceInput = z.infer<typeof UpdateHrmLeaveBalanceSchema>;

export const CreateHrmHolidaySchema = z.object({
  date: z.string().date(),
  name: z.string().trim().min(2).max(160),
  paidDays: z.coerce.number().int().min(1).max(10).default(1),
  isStatutory: z.boolean().default(false),
});
export type CreateHrmHolidayInput = z.infer<typeof CreateHrmHolidaySchema>;

/** HRM Phase 4 — Vietnamese Payroll & Payslips (BHXH/BHYT/BHTN + 7-bracket PIT). */
export const HrmPayrollStatusSchema = z.enum(['DRAFT', 'FINALIZED', 'PAID']);
export type HrmPayrollStatus = z.infer<typeof HrmPayrollStatusSchema>;

export const GenerateHrmPayrollSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/, 'Invalid YYYY-MM month'),
});
export type GenerateHrmPayrollInput = z.infer<typeof GenerateHrmPayrollSchema>;

/** Exact integer VND wire representation (safe integer or BigInt decimal string). */
export const HrmVndAmountSchema = z.union([
  z.number().int(),
  z.string().regex(/^-?\d+$/, 'Expected integer VND amount'),
]);
export type HrmVndAmount = z.infer<typeof HrmVndAmountSchema>;

/** Exact decimal wire representation for workdays, hours, and rates. */
export const HrmDecimalValueSchema = z.union([
  z.number(),
  z.string().regex(/^-?\d+(?:\.\d+)?$/, 'Expected decimal numeric value'),
]);
export type HrmDecimalValue = z.infer<typeof HrmDecimalValueSchema>;

export const UpdateHrmPayslipSchema = z.object({
  baseSalaryVnd: z.coerce.number().int().min(0).max(2_000_000_000).optional(),
  allowanceVnd: z.coerce.number().int().min(0).max(500_000_000).optional(),
  bonusVnd: z.coerce.number().int().min(0).max(2_000_000_000).optional(),
  otherDeductionVnd: z.coerce.number().int().min(0).max(2_000_000_000).optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  version: z.coerce.number().int().min(1).optional(),
});
export type UpdateHrmPayslipInput = z.infer<typeof UpdateHrmPayslipSchema>;

export const UpdateHrmPayrollStatusSchema = z.object({
  status: HrmPayrollStatusSchema,
  version: z.coerce.number().int().min(1).optional(),
});
export type UpdateHrmPayrollStatusInput = z.infer<typeof UpdateHrmPayrollStatusSchema>;

/** HRM Phase 5 — Recruitment (Jobs, Candidates, Interviews) & Onboarding / Offboarding. */
export const HrmJobStatusSchema = z.enum(['OPEN', 'PAUSED', 'CLOSED']);
export type HrmJobStatus = z.infer<typeof HrmJobStatusSchema>;

export const HrmCandidateStageSchema = z.enum([
  'APPLIED',
  'SCREENING',
  'INTERVIEW',
  'OFFER',
  'HIRED',
  'REJECTED',
]);
export type HrmCandidateStage = z.infer<typeof HrmCandidateStageSchema>;

export const HrmInterviewStatusSchema = z.enum(['SCHEDULED', 'COMPLETED', 'CANCELLED']);
export type HrmInterviewStatus = z.infer<typeof HrmInterviewStatusSchema>;

export const HrmLifecycleTypeSchema = z.enum(['ONBOARDING', 'OFFBOARDING']);
export type HrmLifecycleType = z.infer<typeof HrmLifecycleTypeSchema>;

export const HrmLifecycleStatusSchema = z.enum(['IN_PROGRESS', 'COMPLETED', 'CANCELLED']);
export type HrmLifecycleStatus = z.infer<typeof HrmLifecycleStatusSchema>;

export const CreateHrmJobPostingSchema = z.object({
  title: z.string().trim().min(2).max(160),
  departmentId: z.string().min(1).nullable().optional(),
  employmentType: HrmContractTypeSchema.default('FIXED_TERM'),
  headcount: z.coerce.number().int().min(1).max(200).default(1),
  salaryMinVnd: z.coerce.number().int().min(0).max(2_000_000_000).nullable().optional(),
  salaryMaxVnd: z.coerce.number().int().min(0).max(2_000_000_000).nullable().optional(),
  location: z.string().trim().max(160).nullable().optional(),
  description: z.string().trim().min(5).max(5000),
  requirements: z.string().trim().max(5000).nullable().optional(),
  deadline: OptionalDateYmd,
  hiringManagerId: z.string().min(1).nullable().optional(),
});
export type CreateHrmJobPostingInput = z.infer<typeof CreateHrmJobPostingSchema>;

export const UpdateHrmJobPostingSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  departmentId: z.string().min(1).nullable().optional(),
  employmentType: HrmContractTypeSchema.optional(),
  headcount: z.coerce.number().int().min(1).max(200).optional(),
  salaryMinVnd: z.coerce.number().int().min(0).max(2_000_000_000).nullable().optional(),
  salaryMaxVnd: z.coerce.number().int().min(0).max(2_000_000_000).nullable().optional(),
  location: z.string().trim().max(160).nullable().optional(),
  description: z.string().trim().min(5).max(5000).optional(),
  requirements: z.string().trim().max(5000).nullable().optional(),
  status: HrmJobStatusSchema.optional(),
  deadline: OptionalDateYmd,
  hiringManagerId: z.string().min(1).nullable().optional(),
});
export type UpdateHrmJobPostingInput = z.infer<typeof UpdateHrmJobPostingSchema>;

export const CreateHrmCandidateSchema = z.object({
  jobId: z.string().min(1),
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160),
  phone: z.string().trim().max(30).nullable().optional(),
  source: z.string().trim().max(80).nullable().optional(),
  resumeUrl: z.string().trim().max(2048).nullable().optional(),
  expectedSalaryVnd: z.coerce.number().int().min(0).max(2_000_000_000).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
});
export type CreateHrmCandidateInput = z.infer<typeof CreateHrmCandidateSchema>;

export const UpdateHrmCandidateSchema = z.object({
  stage: HrmCandidateStageSchema.optional(),
  rating: z.coerce.number().int().min(1).max(5).nullable().optional(),
  expectedSalaryVnd: z.coerce.number().int().min(0).max(2_000_000_000).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  resumeUrl: z.string().trim().max(2048).nullable().optional(),
});
export type UpdateHrmCandidateInput = z.infer<typeof UpdateHrmCandidateSchema>;

export const CreateHrmInterviewSchema = z.object({
  candidateId: z.string().min(1),
  interviewerId: z.string().min(1),
  scheduledAt: z.string().datetime({ offset: true }).or(z.string().min(10)),
  durationMinutes: z.coerce.number().int().min(15).max(480).default(60),
  location: z.string().trim().max(200).nullable().optional(),
  roundName: z.string().trim().min(2).max(120).default('Phỏng vấn chuyên môn'),
});
export type CreateHrmInterviewInput = z.infer<typeof CreateHrmInterviewSchema>;

export const UpdateHrmInterviewSchema = z.object({
  status: HrmInterviewStatusSchema.optional(),
  score: z.coerce.number().int().min(1).max(10).nullable().optional(),
  feedback: z.string().trim().max(2000).nullable().optional(),
  scheduledAt: z.string().min(10).optional(),
  location: z.string().trim().max(200).nullable().optional(),
});
export type UpdateHrmInterviewInput = z.infer<typeof UpdateHrmInterviewSchema>;

export const CreateHrmOnboardingPlanSchema = z.object({
  userId: z.string().min(1),
  type: HrmLifecycleTypeSchema.default('ONBOARDING'),
  title: z.string().trim().min(2).max(180).optional(),
  startDate: z.string().date(),
  targetDate: OptionalDateYmd,
  mentorId: z.string().min(1).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  tasks: z
    .array(
      z.object({
        title: z.string().trim().min(2).max(200),
        category: z.string().trim().max(40).default('HR'),
        assigneeId: z.string().min(1).nullable().optional(),
        dueDate: OptionalDateYmd,
      }),
    )
    .max(30)
    .optional(),
});
export type CreateHrmOnboardingPlanInput = z.infer<typeof CreateHrmOnboardingPlanSchema>;

export const UpdateHrmOnboardingPlanSchema = z.object({
  status: HrmLifecycleStatusSchema.optional(),
  targetDate: OptionalDateYmd,
  mentorId: z.string().min(1).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type UpdateHrmOnboardingPlanInput = z.infer<typeof UpdateHrmOnboardingPlanSchema>;

export const AddHrmOnboardingTaskSchema = z.object({
  title: z.string().trim().min(2).max(200),
  category: z.string().trim().max(40).default('HR'),
  assigneeId: z.string().min(1).nullable().optional(),
  dueDate: OptionalDateYmd,
});
export type AddHrmOnboardingTaskInput = z.infer<typeof AddHrmOnboardingTaskSchema>;

export const ToggleHrmOnboardingTaskSchema = z.object({
  isDone: z.boolean(),
});
export type ToggleHrmOnboardingTaskInput = z.infer<typeof ToggleHrmOnboardingTaskSchema>;

/** HRM Phase 6 — Performance Reviews (KPI/OKR, 360 Feedback) & Internal Training. */
export const HrmReviewCycleStatusSchema = z.enum(['DRAFT', 'ACTIVE', 'CLOSED']);
export type HrmReviewCycleStatus = z.infer<typeof HrmReviewCycleStatusSchema>;

export const HrmReviewStatusSchema = z.enum([
  'NOT_STARTED',
  'SELF_SUBMITTED',
  'MANAGER_REVIEWED',
  'FINALIZED',
]);
export type HrmReviewStatus = z.infer<typeof HrmReviewStatusSchema>;

export const HrmGoalTypeSchema = z.enum(['KPI', 'OKR']);
export type HrmGoalType = z.infer<typeof HrmGoalTypeSchema>;

export const HrmFeedbackRelationshipSchema = z.enum([
  'PEER',
  'SUBORDINATE',
  'MANAGER',
  'CROSS_TEAM',
]);
export type HrmFeedbackRelationship = z.infer<typeof HrmFeedbackRelationshipSchema>;

export const HrmCourseStatusSchema = z.enum(['OPEN', 'IN_PROGRESS', 'COMPLETED', 'ARCHIVED']);
export type HrmCourseStatus = z.infer<typeof HrmCourseStatusSchema>;

export const HrmEnrollmentStatusSchema = z.enum([
  'ENROLLED',
  'IN_PROGRESS',
  'COMPLETED',
  'DROPPED',
]);
export type HrmEnrollmentStatus = z.infer<typeof HrmEnrollmentStatusSchema>;

export const CreateHrmReviewCycleSchema = z.object({
  name: z.string().trim().min(2).max(160),
  periodLabel: z.string().trim().min(2).max(40),
  startDate: z.string().date(),
  endDate: z.string().date(),
  description: z.string().trim().max(1000).nullable().optional(),
  autoSeedEmployees: z.boolean().default(true),
});
export type CreateHrmReviewCycleInput = z.infer<typeof CreateHrmReviewCycleSchema>;

export const UpdateHrmReviewCycleSchema = z.object({
  status: HrmReviewCycleStatusSchema.optional(),
  name: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
});
export type UpdateHrmReviewCycleInput = z.infer<typeof UpdateHrmReviewCycleSchema>;

export const CreateHrmGoalSchema = z.object({
  sourceProjectId: z.string().min(1).nullable().optional(),
  type: HrmGoalTypeSchema.default('KPI'),
  title: z.string().trim().min(2).max(200),
  targetMetric: z.string().trim().min(2).max(240),
  weightPct: z.coerce.number().int().min(1).max(100).default(25),
  progressPct: z.coerce.number().int().min(0).max(100).default(0),
  notes: z.string().trim().max(500).nullable().optional(),
});
export type CreateHrmGoalInput = z.infer<typeof CreateHrmGoalSchema>;

export const UpdateHrmGoalSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  targetMetric: z.string().trim().min(2).max(240).optional(),
  weightPct: z.coerce.number().int().min(1).max(100).optional(),
  progressPct: z.coerce.number().int().min(0).max(100).optional(),
  selfScore: z.coerce.number().min(0).max(100).nullable().optional(),
  managerScore: z.coerce.number().min(0).max(100).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});
export type UpdateHrmGoalInput = z.infer<typeof UpdateHrmGoalSchema>;

export const UpdateHrmPerformanceReviewSchema = z.object({
  selfScore: z.coerce.number().min(0).max(100).nullable().optional(),
  selfComment: z.string().trim().max(2000).nullable().optional(),
  submitSelf: z.boolean().optional(),
  managerScore: z.coerce.number().min(0).max(100).nullable().optional(),
  managerComment: z.string().trim().max(2000).nullable().optional(),
  developmentPlan: z.string().trim().max(2000).nullable().optional(),
  finalize: z.boolean().optional(),
});
export type UpdateHrmPerformanceReviewInput = z.infer<typeof UpdateHrmPerformanceReviewSchema>;

export const CreateHrmPeerFeedbackSchema = z.object({
  relationship: HrmFeedbackRelationshipSchema.default('PEER'),
  score: z.coerce.number().int().min(1).max(100),
  strengths: z.string().trim().min(3).max(1500),
  improvements: z.string().trim().max(1500).nullable().optional(),
  isAnonymous: z.boolean().default(false),
});
export type CreateHrmPeerFeedbackInput = z.infer<typeof CreateHrmPeerFeedbackSchema>;

export const CreateHrmTrainingCourseSchema = z.object({
  title: z.string().trim().min(2).max(160),
  category: z.string().trim().min(2).max(80).default('Chuyên môn'),
  instructor: z.string().trim().max(120).nullable().optional(),
  format: z.string().trim().max(40).default('Online'),
  durationHours: z.coerce.number().min(0.5).max(500).default(4),
  startDate: OptionalDateYmd,
  endDate: OptionalDateYmd,
  maxSeats: z.coerce.number().int().min(1).max(1000).nullable().optional(),
  description: z.string().trim().min(5).max(3000),
  isMandatory: z.boolean().default(false),
});
export type CreateHrmTrainingCourseInput = z.infer<typeof CreateHrmTrainingCourseSchema>;

export const UpdateHrmTrainingCourseSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  status: HrmCourseStatusSchema.optional(),
  instructor: z.string().trim().max(120).nullable().optional(),
  startDate: OptionalDateYmd,
  endDate: OptionalDateYmd,
  isMandatory: z.boolean().optional(),
});
export type UpdateHrmTrainingCourseInput = z.infer<typeof UpdateHrmTrainingCourseSchema>;

export const EnrollHrmTrainingSchema = z.object({
  userId: z.string().min(1).optional(),
});
export type EnrollHrmTrainingInput = z.infer<typeof EnrollHrmTrainingSchema>;

export const UpdateHrmEnrollmentSchema = z.object({
  status: HrmEnrollmentStatusSchema.optional(),
  progressPct: z.coerce.number().int().min(0).max(100).optional(),
  score: z.coerce.number().min(0).max(100).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});
export type UpdateHrmEnrollmentInput = z.infer<typeof UpdateHrmEnrollmentSchema>;

/** HRM Phase 7 — Data Retention, Account Deletion (30-day grace) & Legal Hold. */
export const RequestAccountDeletionSchema = z.object({
  reason: z.string().trim().max(500).nullable().optional(),
});
export type RequestAccountDeletionInput = z.infer<typeof RequestAccountDeletionSchema>;

export const UpdateLegalHoldSchema = z.object({
  legalHold: z.boolean(),
  legalHoldReason: z.string().trim().max(500).nullable().optional(),
});
export type UpdateLegalHoldInput = z.infer<typeof UpdateLegalHoldSchema>;

export const TaskStatusSchema = z.enum(['Cần làm', 'Đang làm', 'Chờ duyệt', 'Hoàn thành']);
export type TaskStatusDto = z.infer<typeof TaskStatusSchema>;

/** Query filter schema retaining legacy 'Quá hạn' alias for dynamic overdue filtering. */
export const TaskStatusFilterSchema = z.enum([
  'Cần làm',
  'Đang làm',
  'Chờ duyệt',
  'Hoàn thành',
  'Quá hạn',
]);
export type TaskStatusFilterDto = z.infer<typeof TaskStatusFilterSchema>;

export const TaskRecurrenceRuleSchema = z.enum(['DAILY', 'WEEKLY', 'MONTHLY']);
export type TaskRecurrenceRule = z.infer<typeof TaskRecurrenceRuleSchema>;

export const TagColorSchema = z.enum(['blue', 'green', 'amber', 'red', 'purple', 'neutral']);
export type TagColor = z.infer<typeof TagColorSchema>;

export const TaskPrioritySchema = z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']);
export type TaskPriorityDto = z.infer<typeof TaskPrioritySchema>;

export const TaskAssignmentModeSchema = z.enum(['PACKAGE_TO_MANAGER', 'TASK_TO_EMPLOYEE']);
export type TaskAssignmentMode = z.infer<typeof TaskAssignmentModeSchema>;

export const WorkPackageStatusSchema = z.enum(['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED', 'OVERDUE']);
export type WorkPackageStatus = z.infer<typeof WorkPackageStatusSchema>;

/**
 * TASK payload — preserves the SensorsInterceptor 4W guard (what/who/when/where
 * required non-empty; missing or '' -> 422 TASK_4W_INCOMPLETE) and adds typed
 * fields for PostgreSQL task persistence.
 */
export const TaskPayload4WSchema = z
  .object({
    what: z.string().min(1),
    who: z.string().min(1),
    when: z.string().min(1),
    where: z.string().min(1),
    flow: z.string().optional(),
    action: z.string().optional(),
    version: z.coerce.number().int().min(1).optional(),
  })
  .passthrough();
export type TaskPayload4W = z.infer<typeof TaskPayload4WSchema>;

export const CreateTaskSchema = TaskPayload4WSchema.extend({
  title: z.string().min(1).optional(),
  status: TaskStatusSchema.optional(),
  priority: TaskPrioritySchema.optional(),
  dueDate: z.string().min(1).optional(),
  startDate: z.string().date().nullable().optional(),
  estimatedHours: z.number().positive().max(10000).nullable().optional(),
  assigneeId: z.string().min(1).optional(),
  assigneeName: z.string().min(1).optional(),
  departmentId: z.string().nullable().optional(),
  projectId: z.string().min(1).optional(),
  workPackageId: z.string().min(1).optional(),
  assignmentMode: TaskAssignmentModeSchema.optional(),
  progress: z.number().int().min(0).max(100).optional(),
  parentTaskId: z.string().min(1).nullable().optional(),
  recurrenceRule: TaskRecurrenceRuleSchema.nullable().optional(),
  recurrenceEndDate: z.string().min(1).nullable().optional(),
  tagIds: z.array(z.string().min(1)).max(20).optional(),
});
export type CreateTaskInput = z.infer<typeof CreateTaskSchema>;

export const UpdateTaskSchema = z
  .object({
    title: z.string().min(1).optional(),
    what: z.string().min(1).optional(),
    who: z.string().min(1).optional(),
    when: z.string().min(1).optional(),
    where: z.string().min(1).optional(),
    status: TaskStatusSchema.optional(),
    priority: TaskPrioritySchema.optional(),
    dueDate: z.string().min(1).optional(),
    startDate: z.string().date().nullable().optional(),
    estimatedHours: z.number().positive().max(10000).nullable().optional(),
    assigneeId: z.string().nullable().optional(),
    assigneeName: z.string().min(1).optional(),
    departmentId: z.string().nullable().optional(),
    projectId: z.string().min(1).nullable().optional(),
    workPackageId: z.string().min(1).nullable().optional(),
    assignmentMode: TaskAssignmentModeSchema.optional(),
    progress: z.number().int().min(0).max(100).optional(),
    parentTaskId: z.string().min(1).nullable().optional(),
    recurrenceRule: TaskRecurrenceRuleSchema.nullable().optional(),
    recurrenceEndDate: z.string().min(1).nullable().optional(),
    tagIds: z.array(z.string().min(1)).max(20).optional(),
    version: z.coerce.number().int().min(1).optional(),
    flow: z.string().optional(),
    action: z.string().optional(),
  })
  .passthrough();
export type UpdateTaskInput = z.infer<typeof UpdateTaskSchema>;

function optionalBooleanParam() {
  return z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .transform((v) => v === true || v === 'true' || v === '1')
    .optional();
}

export const TaskQuerySchema = z.object({
  status: TaskStatusFilterSchema.optional(),
  overdue: optionalBooleanParam(),
  blocked: optionalBooleanParam(),
  departmentId: z.string().min(1).optional(),
  ownerId: z.string().min(1).optional(),
  assigneeId: z.string().min(1).optional(),
  projectId: z.string().min(1).optional(),
  workPackageId: z.string().min(1).optional(),
  parentTaskId: z.string().min(1).optional(),
  tagId: z.string().min(1).optional(),
  tagIds: z
    .union([z.string().min(1), z.array(z.string().min(1))])
    .transform((v) =>
      (Array.isArray(v) ? v : v.split(','))
        .map((item) => item.trim())
        .filter(Boolean),
    )
    .optional(),
  q: z.string().optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type TaskQueryInput = z.infer<typeof TaskQuerySchema>;

export const CreateChecklistItemSchema = z.object({
  title: z.string().trim().min(1).max(300),
  position: z.number().int().min(0).optional(),
});
export type CreateChecklistItemInput = z.infer<typeof CreateChecklistItemSchema>;

export const UpdateChecklistItemSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  isDone: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
});
export type UpdateChecklistItemInput = z.infer<typeof UpdateChecklistItemSchema>;

export const ConvertChecklistItemSchema = z.object({
  assigneeId: z.string().min(1).optional(),
  assigneeName: z.string().trim().min(1).optional(),
  dueDate: z.string().min(1).optional(),
  priority: TaskPrioritySchema.optional(),
});
export type ConvertChecklistItemInput = z.infer<typeof ConvertChecklistItemSchema>;

export const AddTaskDependencySchema = z.object({
  dependsOnTaskId: z.string().trim().min(1),
});
export type AddTaskDependencyInput = z.infer<typeof AddTaskDependencySchema>;

export const CreateTagSchema = z.object({
  name: z.string().trim().min(1).max(48),
  color: TagColorSchema.default('blue'),
});
export type CreateTagInput = z.infer<typeof CreateTagSchema>;

export const UpdateTagSchema = z.object({
  name: z.string().trim().min(1).max(48).optional(),
  color: TagColorSchema.optional(),
});
export type UpdateTagInput = z.infer<typeof UpdateTagSchema>;

export const SetTaskTagsSchema = z.object({
  tagIds: z.array(z.string().min(1)).max(20),
});
export type SetTaskTagsInput = z.infer<typeof SetTaskTagsSchema>;

export const CreateWorkPackageSchema = z.object({
  projectId: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  managerId: z.string().min(1),
  dueDate: z.string().min(1).optional(),
});
export type CreateWorkPackageInput = z.infer<typeof CreateWorkPackageSchema>;

export const ProjectMethodologySchema = z.enum(['WATERFALL', 'AGILE', 'HYBRID']);
export const ProjectMilestoneSchema = z.object({
  id: z.string().min(1).max(100),
  title: z.string().trim().min(1).max(200),
  due: z.string().date(),
  done: z.boolean(),
});
export const ProjectPlanSchema = z.object({
  methodology: ProjectMethodologySchema.optional(),
  archived: z.boolean().optional(),
  milestones: z.array(ProjectMilestoneSchema).max(100).refine(
    rows => new Set(rows.map(row => row.id)).size === rows.length,
    'Duplicate milestone IDs',
  ).optional(),
  budgetVnd: z.number().int().min(0).max(2_000_000_000).optional(),
});
export const CreateProjectSchema = ProjectPlanSchema.extend({
  name: z.string().min(1),
  description: z.string().optional(),
});
export type CreateProjectInput = z.infer<typeof CreateProjectSchema>;

export const UpdateProjectSchema = ProjectPlanSchema.extend({
  name: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  version: z.coerce.number().int().min(1).optional(),
});
export type UpdateProjectInput = z.infer<typeof UpdateProjectSchema>;

export const UpdateWorkPackageSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  managerId: z.string().min(1).optional(),
  dueDate: z.string().min(1).optional(),
  status: WorkPackageStatusSchema.optional(),
  progress: z.number().int().min(0).max(100).optional(),
  version: z.coerce.number().int().min(1).optional(),
});
export type UpdateWorkPackageInput = z.infer<typeof UpdateWorkPackageSchema>;

export const CreateHrmDecisionSchema = z.object({
  userId: z.string().min(1), code: z.string().trim().min(1).max(80),
  type: z.enum(['REWARD','DISCIPLINE','TRANSFER','APPOINTMENT','OTHER']),
  title: z.string().trim().min(1).max(200),
  effectiveDate: z.string().date(), notes: z.string().trim().max(2000).optional(),
  jobTitle: z.string().trim().max(120).optional(),
  departmentId: z.string().min(1).optional(),
});
export const TransitionHrmDecisionSchema = z.object({
  action: z.enum(['SUBMIT','APPROVE','REJECT','APPLY']),
  version: z.number().int().positive(),
});
export const PresignHrmDocumentSchema = z.object({
  title: z.string().trim().min(1).max(160),
  category: z.enum(['ID_CARD','CONTRACT','DEGREE','CERTIFICATE','OTHER']),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.enum(['application/pdf','image/jpeg','image/png','application/vnd.openxmlformats-officedocument.wordprocessingml.document']),
  sizeBytes: z.number().int().positive().max(20*1024*1024),
});
