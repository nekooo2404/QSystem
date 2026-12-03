import type {
  HrmCandidateStage,
  HrmContractStatus,
  HrmContractType,
  HrmCourseStatus,
  HrmEnrollmentStatus,
  HrmFeedbackRelationship,
  HrmGoalType,
  HrmInterviewStatus,
  HrmJobStatus,
  HrmLifecycleStatus,
  HrmLifecycleType,
  HrmOvertimeDayType,
  HrmPayrollStatus,
  HrmRequestStatus,
  HrmReviewCycleStatus,
  HrmReviewStatus,
  Role,
} from '@qsystem/contracts';
import { apiFetch } from '../api/client';

export interface HrmContractItem {
  id: string;
  userId: string;
  contractNo: string;
  type: HrmContractType;
  status: HrmContractStatus;
  startDate: string;
  endDate: string | null;
  baseSalaryVnd: number;
  allowanceVnd: number;
  workLocation: string | null;
  notes: string | null;
  createdAt: string;
}

export interface HrmDocumentItem {
  id: string;
  userId: string;
  title: string;
  category: string;
  fileUrl: string;
  fileName: string;
  mimeType: string | null;
  sizeBytes: number | null;
  createdAt: string;
}

export interface HrmEmployeeDetail {
  userId: string;
  email: string;
  name: string;
  role: Role;
  status: string;
  jobTitle: string | null;
  avatarUrl: string | null;
  birthDate: string | null;
  departmentId: string | null;
  departmentName: string | null;
  reportsToId: string | null;
  reportsToName: string | null;
  profile: {
    employeeCode: string | null;
    phone: string | null;
    nationalId: string | null;
    nationalIdIssuedAt: string | null;
    nationalIdIssuedPlace: string | null;
    taxCode: string | null;
    socialInsuranceNo: string | null;
    bankName: string | null;
    bankAccount: string | null;
    bankBranch: string | null;
    permanentAddress: string | null;
    currentAddress: string | null;
    emergencyContactName: string | null;
    emergencyContactPhone: string | null;
    hireDate: string | null;
    dependentsCount: number;
  };
  contracts: HrmContractItem[];
  documents: HrmDocumentItem[];
}

export interface HrmOrgChartNode {
  id: string;
  name: string;
  role: Role;
  jobTitle: string | null;
  avatarUrl: string | null;
  departmentId: string | null;
  departmentName: string | null;
  reportsToId: string | null;
}

export interface HrmOrgChartDepartment {
  id: string;
  name: string;
  parentId: string | null;
  managerId: string | null;
  managerName: string | null;
  members: HrmOrgChartNode[];
}

export const HRM_CONTRACT_TYPE_LABELS: Record<HrmContractType, string> = {
  PROBATION: 'Thử việc',
  FIXED_TERM: 'Xác định thời hạn',
  INDEFINITE: 'Không xác định thời hạn',
  SEASONAL: 'Thời vụ / Cộng tác viên',
};

export const HRM_CONTRACT_STATUS_LABELS: Record<HrmContractStatus, string> = {
  DRAFT: 'Bản nháp',
  SUBMITTED: 'Chờ duyệt',
  APPROVED: 'Chờ ký',
  REJECTED: 'Từ chối',
  ACTIVE: 'Đang hiệu lực',
  EXPIRED: 'Hết hạn',
  TERMINATED: 'Đã chấm dứt',
};

export function formatVnd(amount: number | string | bigint | null | undefined): string {
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount)) return 'Chưa có dữ liệu';
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(numericAmount);
}

export async function getHrmEmployeeDetail(userId: string): Promise<HrmEmployeeDetail> {
  return apiFetch<HrmEmployeeDetail>(`/api/org/hrm/profiles/${encodeURIComponent(userId)}`);
}

export async function updateHrmEmployeeProfile(
  userId: string,
  payload: Record<string, unknown>,
): Promise<HrmEmployeeDetail> {
  return apiFetch<HrmEmployeeDetail>(`/api/org/hrm/profiles/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function createHrmContract(
  userId: string,
  payload: {
    contractNo: string;
    type: HrmContractType;
    startDate: string;
    endDate?: string | null;
    baseSalaryVnd: number;
    allowanceVnd?: number;
    workLocation?: string | null;
    notes?: string | null;
  },
): Promise<HrmContractItem> {
  return apiFetch<HrmContractItem>(
    `/api/org/hrm/profiles/${encodeURIComponent(userId)}/contracts`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

export async function updateHrmContractStatus(
  contractId: string,
  status: HrmContractStatus,
): Promise<HrmContractItem> {
  return apiFetch<HrmContractItem>(`/api/org/hrm/contracts/${encodeURIComponent(contractId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
}

export async function addHrmDocument(
  userId: string,
  payload: {
    title: string;
    category: 'ID_CARD' | 'CONTRACT' | 'DEGREE' | 'CERTIFICATE' | 'OTHER';
    fileUrl: string;
    fileName: string;
    mimeType?: string | null;
    sizeBytes?: number | null;
  },
): Promise<HrmDocumentItem> {
  return apiFetch<HrmDocumentItem>(
    `/api/org/hrm/profiles/${encodeURIComponent(userId)}/documents`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

export async function deleteHrmDocument(docId: string): Promise<void> {
  await apiFetch(`/api/org/hrm/documents/${encodeURIComponent(docId)}`, { method: 'DELETE' });
}

export async function getHrmOrgChart(): Promise<{
  departments: HrmOrgChartDepartment[];
  unassigned: HrmOrgChartNode[];
}> {
  return apiFetch<{
    departments: HrmOrgChartDepartment[];
    unassigned: HrmOrgChartNode[];
  }>('/api/org/hrm/org-chart');
}

export interface HrmWorkShiftItem {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  graceLateMinutes: number;
  standardHours: number;
  isDefault: boolean;
}

export interface HrmOvertimeItem {
  id: string;
  userId: string;
  userName: string;
  departmentName: string | null;
  date: string;
  startTime: string;
  endTime: string;
  minutes: number;
  dayType: HrmOvertimeDayType;
  multiplier: number;
  reason: string;
  status: HrmRequestStatus;
  reviewerName: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
}

export interface HrmMonthlyTimesheetRow {
  userId: string;
  employeeCode: string | null;
  name: string;
  departmentName: string | null;
  shiftName: string;
  standardWorkDays: number;
  presentDays: number;
  lateCount: number;
  totalLateMinutes: number;
  earlyLeaveCount: number;
  totalEarlyLeaveMinutes: number;
  totalWorkedHours: number;
  approvedOtHours: number;
  otWeightedHours: number;
  leaveDays: number;
}

export const HRM_OT_DAY_LABELS: Record<HrmOvertimeDayType, string> = {
  WEEKDAY: 'Ngày thường (150%)',
  WEEKEND: 'Ngày nghỉ tuần (200%)',
  HOLIDAY: 'Ngày lễ, Tết (300%)',
};

export const HRM_REQUEST_STATUS_LABELS: Record<HrmRequestStatus, string> = {
  PENDING: 'Chờ duyệt',
  APPROVED: 'Đã duyệt',
  REJECTED: 'Từ chối',
};

export async function listHrmShifts(): Promise<HrmWorkShiftItem[]> {
  const res = await apiFetch<HrmWorkShiftItem[]>('/api/org/hrm/shifts');
  return Array.isArray(res) ? res : [];
}

export async function createHrmShift(payload: {
  name: string;
  startTime: string;
  endTime: string;
  breakMinutes?: number;
  graceLateMinutes?: number;
  standardHours?: number;
  isDefault?: boolean;
}): Promise<HrmWorkShiftItem> {
  return apiFetch<HrmWorkShiftItem>('/api/org/hrm/shifts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function deleteHrmShift(shiftId: string): Promise<void> {
  await apiFetch(`/api/org/hrm/shifts/${encodeURIComponent(shiftId)}`, { method: 'DELETE' });
}

export async function listHrmOvertime(): Promise<HrmOvertimeItem[]> {
  const res = await apiFetch<HrmOvertimeItem[]>('/api/org/hrm/overtime');
  return Array.isArray(res) ? res : [];
}

export async function createHrmOvertime(payload: {
  date: string;
  startTime: string;
  endTime: string;
  dayType: HrmOvertimeDayType;
  reason: string;
}): Promise<HrmOvertimeItem> {
  return apiFetch<HrmOvertimeItem>('/api/org/hrm/overtime', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function reviewHrmOvertime(
  requestId: string,
  action: 'APPROVE' | 'REJECT',
  reviewNote?: string,
): Promise<HrmOvertimeItem> {
  return apiFetch<HrmOvertimeItem>(
    `/api/org/hrm/overtime/${encodeURIComponent(requestId)}/review`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...(reviewNote ? { reviewNote } : {}) }),
    },
  );
}

export async function getHrmMonthlyTimesheet(month?: string): Promise<{
  month: string;
  standardWorkDays: number;
  rows: HrmMonthlyTimesheetRow[];
}> {
  const suffix = month ? `?month=${encodeURIComponent(month)}` : '';
  return apiFetch<{
    month: string;
    standardWorkDays: number;
    rows: HrmMonthlyTimesheetRow[];
  }>(`/api/org/hrm/timesheet${suffix}`);
}

export interface HrmAnnualLeaveBalanceItem {
  userId: string;
  employeeCode: string | null;
  name: string;
  departmentName: string | null;
  hireDate: string | null;
  yearsOfService: number;
  year: number;
  baseDays: number;
  seniorityDays: number;
  carryOverDays: number;
  adjustedDays: number;
  totalEntitledDays: number;
  usedDays: number;
  pendingDays: number;
  remainingDays: number;
  notes: string | null;
}

export interface HrmHolidayItem {
  id: string;
  date: string;
  name: string;
  year: number;
  paidDays: number;
  isStatutory: boolean;
}

export async function listHrmAnnualLeaveBalances(year?: number): Promise<{
  year: number;
  items: HrmAnnualLeaveBalanceItem[];
}> {
  const suffix = year ? `?year=${year}` : '';
  return apiFetch<{ year: number; items: HrmAnnualLeaveBalanceItem[] }>(
    `/api/org/hrm/leave/balances${suffix}`,
  );
}

export async function updateHrmAnnualLeaveBalance(
  userId: string,
  payload: {
    year: number;
    baseDays?: number;
    carryOverDays?: number;
    adjustedDays?: number;
    notes?: string | null;
  },
): Promise<HrmAnnualLeaveBalanceItem> {
  return apiFetch<HrmAnnualLeaveBalanceItem>(
    `/api/org/hrm/leave/balances/${encodeURIComponent(userId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

export async function listHrmHolidays(year?: number): Promise<{
  year: number;
  items: HrmHolidayItem[];
}> {
  const suffix = year ? `?year=${year}` : '';
  return apiFetch<{ year: number; items: HrmHolidayItem[] }>(`/api/org/hrm/holidays${suffix}`);
}

export async function createHrmHoliday(payload: {
  date: string;
  name: string;
  paidDays?: number;
  isStatutory?: boolean;
}): Promise<HrmHolidayItem> {
  return apiFetch<HrmHolidayItem>('/api/org/hrm/holidays', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function deleteHrmHoliday(holidayId: string): Promise<void> {
  await apiFetch(`/api/org/hrm/holidays/${encodeURIComponent(holidayId)}`, { method: 'DELETE' });
}

export interface HrmPayrollPeriodItem {
  id: string;
  month: string;
  status: HrmPayrollStatus;
  standardWorkDays: number;
  totalsScope?: 'COMPANY' | 'DEPARTMENT' | 'SELF';
  totalGrossVnd: number | string;
  totalNetVnd: number | string;
  totalEmployerIns: number | string;
  totalPitTaxVnd: number | string;
  version?: number;
  finalizedAt: string | null;
}

export interface HrmPayslipItem {
  id: string;
  periodId: string;
  userId: string;
  employeeCode: string | null;
  employeeName: string;
  departmentName: string | null;
  standardWorkDays: number;
  workedDays: number;
  baseSalaryVnd: number | string;
  allowanceVnd: number | string;
  otHours: number;
  otWeightedHours: number;
  overtimePayVnd: number | string;
  bonusVnd: number | string;
  grossSalaryVnd: number | string;
  insuranceBaseVnd: number | string;
  empBhxhVnd: number | string;
  empBhytVnd: number | string;
  empBhtnVnd: number | string;
  empInsuranceTotalVnd: number | string;
  erBhxhVnd: number | string;
  erBhytVnd: number | string;
  erBhtnVnd: number | string;
  erInsuranceTotalVnd: number | string;
  dependentsCount: number;
  personalDeductionVnd: number | string;
  dependentDeductionVnd: number | string;
  taxableIncomeVnd: number | string;
  pitTaxVnd: number | string;
  otherDeductionVnd: number | string;
  netSalaryVnd: number | string;
  bankName: string | null;
  bankAccount: string | null;
  notes: string | null;
}

export interface HrmPayrollResponse {
  month: string;
  period: HrmPayrollPeriodItem | null;
  payslips: HrmPayslipItem[];
  history?: Array<{
    id: string;
    action: string;
    entityId: string | null;
    fromStatus: HrmPayrollStatus | null;
    toStatus: HrmPayrollStatus | null;
    changes: unknown;
    actor: string;
    createdAt: string;
  }>;
}

export const HRM_PAYROLL_STATUS_LABELS: Record<HrmPayrollStatus, string> = {
  DRAFT: 'Bản nháp',
  FINALIZED: 'Đã chốt',
  PAID: 'Đã chi trả',
};

export async function getHrmPayroll(month?: string): Promise<HrmPayrollResponse> {
  const suffix = month ? `?month=${encodeURIComponent(month)}` : '';
  return apiFetch<HrmPayrollResponse>(`/api/org/hrm/payroll${suffix}`);
}

export async function generateHrmPayroll(month: string): Promise<HrmPayrollResponse> {
  return apiFetch<HrmPayrollResponse>('/api/org/hrm/payroll/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ month }),
  });
}

export async function updateHrmPayslip(
  payslipId: string,
  payload: {
    baseSalaryVnd?: number;
    allowanceVnd?: number;
    bonusVnd?: number;
    otherDeductionVnd?: number;
    notes?: string | null;
  },
): Promise<HrmPayslipItem> {
  return apiFetch<HrmPayslipItem>(`/api/org/hrm/payroll/payslips/${encodeURIComponent(payslipId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function updateHrmPayrollStatus(
  month: string,
  status: HrmPayrollStatus,
): Promise<HrmPayrollResponse> {
  return apiFetch<HrmPayrollResponse>(`/api/org/hrm/payroll/${encodeURIComponent(month)}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
}

// ==================== HRM PHASE 5: RECRUITMENT & ONBOARDING ====================

export interface HrmJobPostingItem {
  id: string;
  code: string;
  title: string;
  departmentId: string | null;
  departmentName: string | null;
  employmentType: HrmContractType;
  headcount: number;
  salaryMinVnd: number | null;
  salaryMaxVnd: number | null;
  location: string | null;
  description: string;
  requirements: string | null;
  status: HrmJobStatus;
  deadline: string | null;
  hiringManagerId: string | null;
  hiringManagerName: string | null;
  createdByName: string;
  candidateCount: number;
  hiredCount: number;
  stageCounts: Record<HrmCandidateStage, number>;
  createdAt: string;
}

export interface HrmInterviewItem {
  id: string;
  candidateId: string;
  candidateName?: string;
  candidateStage?: HrmCandidateStage;
  jobTitle?: string;
  interviewerId: string;
  interviewerName: string;
  scheduledAt: string;
  durationMinutes: number;
  location: string | null;
  roundName: string;
  status: HrmInterviewStatus;
  score: number | null;
  feedback: string | null;
}

export interface HrmCandidateItem {
  id: string;
  jobId: string;
  jobCode: string;
  jobTitle: string;
  fullName: string;
  email: string;
  phone: string | null;
  source: string | null;
  resumeUrl: string | null;
  expectedSalaryVnd: number | null;
  stage: HrmCandidateStage;
  rating: number | null;
  notes: string | null;
  interviews: HrmInterviewItem[];
  createdAt: string;
  updatedAt: string;
}

export interface HrmOnboardingTaskItem {
  id: string;
  planId: string;
  title: string;
  category: string;
  assigneeId: string | null;
  assigneeName: string | null;
  dueDate: string | null;
  isDone: boolean;
  completedAt: string | null;
  completedByName: string | null;
  sortOrder: number;
}

export interface HrmOnboardingPlanItem {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  departmentName: string | null;
  type: HrmLifecycleType;
  title: string;
  status: HrmLifecycleStatus;
  startDate: string;
  targetDate: string | null;
  mentorId: string | null;
  mentorName: string | null;
  notes: string | null;
  totalTasks: number;
  doneTasks: number;
  progressPct: number;
  tasks: HrmOnboardingTaskItem[];
  createdAt: string;
}

export const HRM_JOB_STATUS_LABELS: Record<HrmJobStatus, string> = {
  OPEN: 'Đang tuyển',
  PAUSED: 'Tạm dừng',
  CLOSED: 'Đã đóng',
};

export const HRM_CANDIDATE_STAGE_LABELS: Record<HrmCandidateStage, string> = {
  APPLIED: 'Mới ứng tuyển',
  SCREENING: 'Sàng lọc CV',
  INTERVIEW: 'Phỏng vấn',
  OFFER: 'Đề nghị nhận việc',
  HIRED: 'Đã tuyển',
  REJECTED: 'Không phù hợp',
};

export const HRM_INTERVIEW_STATUS_LABELS: Record<HrmInterviewStatus, string> = {
  SCHEDULED: 'Đã lên lịch',
  COMPLETED: 'Đã phỏng vấn',
  CANCELLED: 'Đã hủy',
};

export const HRM_LIFECYCLE_TYPE_LABELS: Record<HrmLifecycleType, string> = {
  ONBOARDING: 'Hội nhập nhân sự mới',
  OFFBOARDING: 'Bàn giao nghỉ việc',
};

export const HRM_LIFECYCLE_STATUS_LABELS: Record<HrmLifecycleStatus, string> = {
  IN_PROGRESS: 'Đang thực hiện',
  COMPLETED: 'Hoàn tất',
  CANCELLED: 'Đã hủy',
};

export const HRM_ONBOARDING_CATEGORY_LABELS: Record<string, string> = {
  HR: 'Nhân sự',
  IT: 'IT / Kỹ thuật',
  MANAGER: 'Quản lý',
  FINANCE: 'Kế toán',
  EMPLOYEE: 'Nhân viên',
};

export async function listHrmJobs(status?: HrmJobStatus): Promise<HrmJobPostingItem[]> {
  const suffix = status ? `?status=${encodeURIComponent(status)}` : '';
  const res = await apiFetch<HrmJobPostingItem[]>(`/api/org/hrm/jobs${suffix}`);
  return Array.isArray(res) ? res : [];
}

export async function createHrmJob(payload: {
  title: string;
  departmentId?: string | null;
  employmentType?: HrmContractType;
  headcount?: number;
  salaryMinVnd?: number | null;
  salaryMaxVnd?: number | null;
  location?: string | null;
  description: string;
  requirements?: string | null;
  deadline?: string | null;
  hiringManagerId?: string | null;
}): Promise<HrmJobPostingItem> {
  return apiFetch<HrmJobPostingItem>('/api/org/hrm/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function updateHrmJob(
  jobId: string,
  payload: Record<string, unknown>,
): Promise<HrmJobPostingItem> {
  return apiFetch<HrmJobPostingItem>(`/api/org/hrm/jobs/${encodeURIComponent(jobId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function deleteHrmJob(jobId: string): Promise<void> {
  await apiFetch(`/api/org/hrm/jobs/${encodeURIComponent(jobId)}`, { method: 'DELETE' });
}

export async function listHrmCandidates(params?: {
  jobId?: string;
  stage?: HrmCandidateStage;
}): Promise<HrmCandidateItem[]> {
  const qs = new URLSearchParams();
  if (params?.jobId) qs.set('jobId', params.jobId);
  if (params?.stage) qs.set('stage', params.stage);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await apiFetch<HrmCandidateItem[]>(`/api/org/hrm/candidates${suffix}`);
  return Array.isArray(res) ? res : [];
}

export async function createHrmCandidate(payload: {
  jobId: string;
  fullName: string;
  email: string;
  phone?: string | null;
  source?: string | null;
  resumeUrl?: string | null;
  expectedSalaryVnd?: number | null;
  notes?: string | null;
}): Promise<HrmCandidateItem> {
  return apiFetch<HrmCandidateItem>('/api/org/hrm/candidates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function updateHrmCandidate(
  candidateId: string,
  payload: {
    stage?: HrmCandidateStage;
    rating?: number | null;
    expectedSalaryVnd?: number | null;
    notes?: string | null;
    resumeUrl?: string | null;
  },
): Promise<HrmCandidateItem> {
  return apiFetch<HrmCandidateItem>(`/api/org/hrm/candidates/${encodeURIComponent(candidateId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function deleteHrmCandidate(candidateId: string): Promise<void> {
  await apiFetch(`/api/org/hrm/candidates/${encodeURIComponent(candidateId)}`, { method: 'DELETE' });
}

export async function createHrmInterview(payload: {
  candidateId: string;
  interviewerId: string;
  scheduledAt: string;
  durationMinutes?: number;
  location?: string | null;
  roundName?: string;
}): Promise<HrmInterviewItem> {
  return apiFetch<HrmInterviewItem>('/api/org/hrm/interviews', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function updateHrmInterview(
  interviewId: string,
  payload: {
    status?: HrmInterviewStatus;
    score?: number | null;
    feedback?: string | null;
    scheduledAt?: string;
    location?: string | null;
  },
): Promise<HrmInterviewItem> {
  return apiFetch<HrmInterviewItem>(`/api/org/hrm/interviews/${encodeURIComponent(interviewId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function listHrmOnboardingPlans(
  type?: HrmLifecycleType,
): Promise<HrmOnboardingPlanItem[]> {
  const suffix = type ? `?type=${encodeURIComponent(type)}` : '';
  const res = await apiFetch<HrmOnboardingPlanItem[]>(`/api/org/hrm/onboarding${suffix}`);
  return Array.isArray(res) ? res : [];
}

export async function createHrmOnboardingPlan(payload: {
  userId: string;
  type: HrmLifecycleType;
  title?: string;
  startDate: string;
  targetDate?: string | null;
  mentorId?: string | null;
  notes?: string | null;
}): Promise<HrmOnboardingPlanItem> {
  return apiFetch<HrmOnboardingPlanItem>('/api/org/hrm/onboarding', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function updateHrmOnboardingPlan(
  planId: string,
  payload: {
    status?: HrmLifecycleStatus;
    targetDate?: string | null;
    mentorId?: string | null;
    notes?: string | null;
  },
): Promise<HrmOnboardingPlanItem> {
  return apiFetch<HrmOnboardingPlanItem>(`/api/org/hrm/onboarding/${encodeURIComponent(planId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function deleteHrmOnboardingPlan(planId: string): Promise<void> {
  await apiFetch(`/api/org/hrm/onboarding/${encodeURIComponent(planId)}`, { method: 'DELETE' });
}

export async function addHrmOnboardingTask(
  planId: string,
  payload: {
    title: string;
    category?: string;
    assigneeId?: string | null;
    dueDate?: string | null;
  },
): Promise<HrmOnboardingPlanItem> {
  return apiFetch<HrmOnboardingPlanItem>(
    `/api/org/hrm/onboarding/${encodeURIComponent(planId)}/tasks`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

export async function toggleHrmOnboardingTask(
  taskId: string,
  isDone: boolean,
): Promise<HrmOnboardingPlanItem> {
  return apiFetch<HrmOnboardingPlanItem>(
    `/api/org/hrm/onboarding/tasks/${encodeURIComponent(taskId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isDone }),
    },
  );
}

export async function deleteHrmOnboardingTask(taskId: string): Promise<HrmOnboardingPlanItem> {
  return apiFetch<HrmOnboardingPlanItem>(
    `/api/org/hrm/onboarding/tasks/${encodeURIComponent(taskId)}`,
    { method: 'DELETE' },
  );
}

// ==================== HRM PHASE 6: PERFORMANCE (KPI/OKR, 360) & TRAINING ====================

export interface HrmReviewCycleItem {
  id: string;
  name: string;
  periodLabel: string;
  startDate: string;
  endDate: string;
  status: HrmReviewCycleStatus;
  description: string | null;
  createdByName: string;
  reviewCount: number;
  finalizedCount: number;
  avgFinalScore: number | null;
  createdAt: string;
}

export interface HrmPerformanceGoalItem {
  sourceProjectId?: string | null;
  id: string;
  reviewId: string;
  type: HrmGoalType;
  title: string;
  targetMetric: string;
  weightPct: number;
  progressPct: number;
  selfScore: number | null;
  managerScore: number | null;
  notes: string | null;
}

export interface HrmPeerFeedbackItem {
  id: string;
  reviewId: string;
  fromUserId: string | null;
  fromUserName: string;
  relationship: HrmFeedbackRelationship;
  score: number;
  strengths: string;
  improvements: string | null;
  isAnonymous: boolean;
  createdAt: string;
}

export interface HrmPerformanceReviewItem {
  id: string;
  cycleId: string;
  cycleName: string;
  cyclePeriod: string;
  cycleStatus: HrmReviewCycleStatus;
  userId: string;
  userName: string;
  userEmail: string;
  departmentName: string | null;
  reviewerId: string | null;
  reviewerName: string | null;
  status: HrmReviewStatus;
  selfScore: number | null;
  managerScore: number | null;
  peerAvgScore: number | null;
  finalScore: number | null;
  ratingGrade: string | null;
  selfComment: string | null;
  managerComment: string | null;
  developmentPlan: string | null;
  submittedAt: string | null;
  finalizedAt: string | null;
  goals: HrmPerformanceGoalItem[];
  peerFeedbacks: HrmPeerFeedbackItem[];
}

export interface HrmPeerTargetItem {
  reviewId: string;
  cycleId: string;
  cycleName: string;
  userId: string;
  userName: string;
  departmentName: string | null;
  alreadySubmitted: boolean;
  myScore: number | null;
}

export interface HrmTrainingEnrollmentItem {
  id: string;
  courseId: string;
  userId: string;
  userName: string;
  userEmail: string;
  departmentName: string | null;
  status: HrmEnrollmentStatus;
  progressPct: number;
  score: number | null;
  certificateNo: string | null;
  completedAt: string | null;
  notes: string | null;
  enrolledAt: string;
}

export interface HrmTrainingCourseItem {
  id: string;
  code: string;
  title: string;
  category: string;
  instructor: string | null;
  format: string;
  durationHours: number;
  startDate: string | null;
  endDate: string | null;
  maxSeats: number | null;
  description: string;
  isMandatory: boolean;
  status: HrmCourseStatus;
  createdByName: string;
  enrolledCount: number;
  completedCount: number;
  myEnrollment: HrmTrainingEnrollmentItem | null;
  enrollments: HrmTrainingEnrollmentItem[];
  createdAt: string;
}

export const HRM_REVIEW_CYCLE_STATUS_LABELS: Record<HrmReviewCycleStatus, string> = {
  DRAFT: 'Nháp',
  ACTIVE: 'Đang mở',
  CLOSED: 'Đã đóng',
};

export const HRM_REVIEW_STATUS_LABELS: Record<HrmReviewStatus, string> = {
  NOT_STARTED: 'Chưa đánh giá',
  SELF_SUBMITTED: 'Đã tự đánh giá',
  MANAGER_REVIEWED: 'Quản lý đã chấm',
  FINALIZED: 'Đã chốt kết quả',
};

export const HRM_FEEDBACK_REL_LABELS: Record<HrmFeedbackRelationship, string> = {
  PEER: 'Đồng nghiệp cùng nhóm',
  SUBORDINATE: 'Nhân viên cấp dưới',
  MANAGER: 'Quản lý',
  CROSS_TEAM: 'Phòng ban phối hợp',
};

export const HRM_COURSE_STATUS_LABELS: Record<HrmCourseStatus, string> = {
  OPEN: 'Đang mở đăng ký',
  IN_PROGRESS: 'Đang diễn ra',
  COMPLETED: 'Đã kết thúc',
  ARCHIVED: 'Lưu trữ',
};

export const HRM_ENROLLMENT_STATUS_LABELS: Record<HrmEnrollmentStatus, string> = {
  ENROLLED: 'Đã ghi danh',
  IN_PROGRESS: 'Đang học',
  COMPLETED: 'Hoàn thành',
  DROPPED: 'Đã hủy',
};

export async function listHrmReviewCycles(): Promise<HrmReviewCycleItem[]> {
  const res = await apiFetch<HrmReviewCycleItem[]>('/api/org/hrm/performance/cycles');
  return Array.isArray(res) ? res : [];
}

export async function createHrmReviewCycle(payload: {
  name: string;
  periodLabel: string;
  startDate: string;
  endDate: string;
  description?: string | null;
  autoSeedEmployees?: boolean;
}): Promise<HrmReviewCycleItem> {
  return apiFetch<HrmReviewCycleItem>('/api/org/hrm/performance/cycles', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function updateHrmReviewCycle(
  cycleId: string,
  payload: { status?: HrmReviewCycleStatus; name?: string; description?: string | null },
): Promise<HrmReviewCycleItem> {
  return apiFetch<HrmReviewCycleItem>(
    `/api/org/hrm/performance/cycles/${encodeURIComponent(cycleId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

export async function deleteHrmReviewCycle(cycleId: string): Promise<void> {
  await apiFetch(`/api/org/hrm/performance/cycles/${encodeURIComponent(cycleId)}`, {
    method: 'DELETE',
  });
}

export async function listHrmPerformanceReviews(cycleId?: string): Promise<{
  reviews: HrmPerformanceReviewItem[];
  peerTargets: HrmPeerTargetItem[];
}> {
  const suffix = cycleId ? `?cycleId=${encodeURIComponent(cycleId)}` : '';
  return apiFetch<{
    reviews: HrmPerformanceReviewItem[];
    peerTargets: HrmPeerTargetItem[];
  }>(`/api/org/hrm/performance/reviews${suffix}`);
}

export async function addHrmGoal(
  reviewId: string,
  payload: {
    sourceProjectId?: string | null;
    type: HrmGoalType;
    title: string;
    targetMetric: string;
    weightPct?: number;
    progressPct?: number;
    notes?: string | null;
  },
): Promise<HrmPerformanceReviewItem> {
  return apiFetch<HrmPerformanceReviewItem>(
    `/api/org/hrm/performance/reviews/${encodeURIComponent(reviewId)}/goals`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

export async function updateHrmGoal(
  goalId: string,
  payload: {
    progressPct?: number;
    selfScore?: number | null;
    managerScore?: number | null;
    notes?: string | null;
  },
): Promise<HrmPerformanceReviewItem> {
  return apiFetch<HrmPerformanceReviewItem>(
    `/api/org/hrm/performance/goals/${encodeURIComponent(goalId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

export async function deleteHrmGoal(goalId: string): Promise<HrmPerformanceReviewItem> {
  return apiFetch<HrmPerformanceReviewItem>(
    `/api/org/hrm/performance/goals/${encodeURIComponent(goalId)}`,
    { method: 'DELETE' },
  );
}

export async function updateHrmPerformanceReview(
  reviewId: string,
  payload: {
    selfScore?: number | null;
    selfComment?: string | null;
    submitSelf?: boolean;
    managerScore?: number | null;
    managerComment?: string | null;
    developmentPlan?: string | null;
    finalize?: boolean;
  },
): Promise<HrmPerformanceReviewItem> {
  return apiFetch<HrmPerformanceReviewItem>(
    `/api/org/hrm/performance/reviews/${encodeURIComponent(reviewId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

export async function submitHrmPeerFeedback(
  reviewId: string,
  payload: {
    relationship: HrmFeedbackRelationship;
    score: number;
    strengths: string;
    improvements?: string | null;
    isAnonymous?: boolean;
  },
): Promise<{ reviewId: string; peerAvgScore: number | null; feedbackCount: number }> {
  return apiFetch<{ reviewId: string; peerAvgScore: number | null; feedbackCount: number }>(
    `/api/org/hrm/performance/reviews/${encodeURIComponent(reviewId)}/feedback-360`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

export async function listHrmTrainingCourses(): Promise<HrmTrainingCourseItem[]> {
  const res = await apiFetch<HrmTrainingCourseItem[]>('/api/org/hrm/training/courses');
  return Array.isArray(res) ? res : [];
}

export async function createHrmTrainingCourse(payload: {
  title: string;
  category?: string;
  instructor?: string | null;
  format?: string;
  durationHours?: number;
  startDate?: string | null;
  endDate?: string | null;
  maxSeats?: number | null;
  description: string;
  isMandatory?: boolean;
}): Promise<HrmTrainingCourseItem> {
  return apiFetch<HrmTrainingCourseItem>('/api/org/hrm/training/courses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function updateHrmTrainingCourse(
  courseId: string,
  payload: { status?: HrmCourseStatus; isMandatory?: boolean },
): Promise<HrmTrainingCourseItem> {
  return apiFetch<HrmTrainingCourseItem>(
    `/api/org/hrm/training/courses/${encodeURIComponent(courseId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

export async function deleteHrmTrainingCourse(courseId: string): Promise<void> {
  await apiFetch(`/api/org/hrm/training/courses/${encodeURIComponent(courseId)}`, {
    method: 'DELETE',
  });
}

export async function enrollHrmTrainingCourse(
  courseId: string,
  userId?: string,
): Promise<HrmTrainingCourseItem> {
  return apiFetch<HrmTrainingCourseItem>(
    `/api/org/hrm/training/courses/${encodeURIComponent(courseId)}/enroll`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(userId ? { userId } : {}),
    },
  );
}

export async function updateHrmTrainingEnrollment(
  enrollmentId: string,
  payload: {
    status?: HrmEnrollmentStatus;
    progressPct?: number;
    score?: number | null;
    notes?: string | null;
  },
): Promise<HrmTrainingCourseItem> {
  return apiFetch<HrmTrainingCourseItem>(
    `/api/org/hrm/training/enrollments/${encodeURIComponent(enrollmentId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

export async function deleteHrmTrainingEnrollment(
  enrollmentId: string,
): Promise<HrmTrainingCourseItem> {
  return apiFetch<HrmTrainingCourseItem>(
    `/api/org/hrm/training/enrollments/${encodeURIComponent(enrollmentId)}`,
    { method: 'DELETE' },
  );
}

// ==================== HRM PHASE 7: ANALYTICS & DATA RETENTION PRIVACY ====================

export interface HrmAnalyticsDashboard {
  month: string;
  generatedAt: string;
  headcount: {
    total: number;
    active: number;
    suspended: number;
    deactivated: number;
    pendingDeletion: number;
    legalHoldCount: number;
  };
  byDepartment: Array<{
    departmentId: string | null;
    departmentName: string;
    count: number;
    pct: number;
  }>;
  contracts: {
    activeTotal: number;
    byType: Record<HrmContractType, number>;
    expiringSoon30Days: Array<{
      id: string;
      contractNo: string;
      userName: string;
      type: HrmContractType;
      endDate: string;
    }>;
  };
  attendanceAndLeave: {
    month: string;
    presentRecords: number;
    lateRecords: number;
    approvedOtHours: number;
    otWeightedHours: number;
    pendingLeaves: number;
    approvedLeaves: number;
  };
  payroll: {
    month: string;
    current: {
      month: string;
      status: HrmPayrollStatus;
      headcount: number;
      totalGrossVnd: number | string;
      totalNetVnd: number | string;
      totalEmployerIns: number | string;
      totalPitTaxVnd: number | string;
    } | null;
    history: Array<{
      month: string;
      status: HrmPayrollStatus;
      headcount: number;
      totalGrossVnd: number | string;
      totalNetVnd: number | string;
      totalEmployerIns: number | string;
      totalPitTaxVnd: number | string;
    }>;
  };
  recruitment: {
    openJobs: number;
    totalJobs: number;
    totalCandidates: number;
    hiredCount: number;
    stageCounts: Record<HrmCandidateStage, number>;
    activeOnboardingPlans: number;
    completedOnboardingPlans: number;
    avgOnboardingProgressPct: number;
  };
  performanceAndTraining: {
    latestCycleName: string | null;
    latestCyclePeriod: string | null;
    totalReviews: number;
    finalizedReviews: number;
    avgFinalScore: number | null;
    gradeDistribution: Record<string, number>;
    openCourses: number;
    totalCourses: number;
    totalEnrollments: number;
    certificatesIssued: number;
  };
  retention: {
    trashedPostsCount: number;
    expiredTrashCount: number;
    pendingAccountDeletions: number;
    legalHoldUsersCount: number;
  };
}

export interface HrmPrivacyStatus {
  userId: string;
  email: string;
  name: string;
  status: string;
  deletionRequestedAt: string | null;
  deletionScheduledFor: string | null;
  daysRemaining: number | null;
  deletionReason: string | null;
  legalHold: boolean;
  legalHoldReason: string | null;
  policy: {
    trashRetentionDays: number;
    maxSystemPurgeDays: number;
    accountDeletionGraceDays: number;
  };
}

export interface HrmGovernanceOverview {
  trashedPostsCount: number;
  expiredTrashCount: number;
  users: Array<{
    id: string;
    name: string;
    email: string;
    role: Role;
    status: string;
    departmentName: string | null;
    deletionRequestedAt: string | null;
    deletionScheduledFor: string | null;
    deletionReason: string | null;
    legalHold: boolean;
    legalHoldReason: string | null;
  }>;
  recentAuditLogs: Array<{
    id: string;
    actorName: string;
    action: string;
    entity: string;
    entityId: string | null;
    newData: unknown;
    createdAt: string;
  }>;
}

export async function getHrmAnalyticsDashboard(month?: string): Promise<HrmAnalyticsDashboard> {
  const suffix = month ? `?month=${encodeURIComponent(month)}` : '';
  return apiFetch<HrmAnalyticsDashboard>(`/api/org/hrm/analytics/dashboard${suffix}`);
}

export async function getHrmPrivacyStatus(): Promise<HrmPrivacyStatus> {
  return apiFetch<HrmPrivacyStatus>('/api/org/hrm/privacy/status');
}

export async function exportHrmPersonalData(): Promise<Record<string, unknown>> {
  return apiFetch<Record<string, unknown>>('/api/org/hrm/privacy/export');
}

export async function requestHrmAccountDeletion(reason?: string): Promise<HrmPrivacyStatus> {
  return apiFetch<HrmPrivacyStatus>('/api/org/hrm/privacy/deletion-request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: reason?.trim() || null }),
  });
}

export async function cancelHrmAccountDeletion(): Promise<HrmPrivacyStatus> {
  return apiFetch<HrmPrivacyStatus>('/api/org/hrm/privacy/deletion-request', {
    method: 'DELETE',
  });
}

export async function getHrmGovernanceOverview(): Promise<HrmGovernanceOverview> {
  return apiFetch<HrmGovernanceOverview>('/api/org/hrm/privacy/governance');
}

export async function setHrmLegalHold(
  userId: string,
  legalHold: boolean,
  legalHoldReason?: string,
): Promise<{ id: string; legalHold: boolean; legalHoldReason: string | null }> {
  return apiFetch<{ id: string; legalHold: boolean; legalHoldReason: string | null }>(
    `/api/org/hrm/privacy/legal-hold/${encodeURIComponent(userId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ legalHold, legalHoldReason: legalHoldReason?.trim() || null }),
    },
  );
}

export async function purgeHrmExpiredData(): Promise<{
  executedAt: string;
  purgedPosts: number;
  purgedAccounts: number;
  skippedLegalHoldPosts: number;
  skippedLegalHoldAccounts: number;
}> {
  return apiFetch('/api/org/hrm/privacy/purge-expired', { method: 'POST' });
}
