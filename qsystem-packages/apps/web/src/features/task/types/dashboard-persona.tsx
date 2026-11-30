import * as React from 'react';
import {
  AlertTriangle,
  BarChart3,
  Banknote,
  BriefcaseBusiness,
  CalendarCheck,
  CircleDollarSign,
  Clock3,
  FileCheck2,
  FolderKanban,
  ListChecks,
  MessageCircle,
  Users,
} from 'lucide-react';
import type { TaskViewItem } from '../../../components/qtask/TaskDetailContent';

export type DashboardPersona = 'employee' | 'manager' | 'director' | 'hr' | 'sales';

export interface CrmSummary {
  pipelineCents?: number;
  wonCents?: number;
  dealCount?: number;
}

export interface HrmDashboardSummary {
  payroll?: {
    current?: {
      totalGrossVnd?: number | string;
      totalNetVnd?: number | string;
    } | null;
  };
  attendanceAndLeave?: {
    pendingLeaves?: number;
    approvedLeaves?: number;
  };
  recruitment?: {
    openJobs?: number;
    totalCandidates?: number;
    activeOnboardingPlans?: number;
  };
}

export interface RoleDashboardProps {
  tasks: TaskViewItem[];
  statTotal: number;
  statInProgress: number;
  statDone: number;
  statOverdue: string;
  completionPct: number;
  role?: string;
  departmentName?: string | null;
  departmentType?: string | null;
  permissions?: readonly string[];
  onSelectTask: (task: TaskViewItem) => void;
  isOverdue: (task: TaskViewItem) => boolean;
}

export interface PersonaConfig {
  persona: DashboardPersona;
  label: string;
  title: string;
  subtitle: string;
  badge: string;
  actions: Array<{ label: string; href: string; icon: React.ReactNode }>;
}

export function resolvePersona(
  contextOrRole?:
    | string
    | {
        role?: string;
        departmentName?: string | null;
        departmentType?: string | null;
        permissions?: readonly string[];
      },
  legacyDepartmentName?: string | null,
): DashboardPersona {
  const context =
    typeof contextOrRole === 'string'
      ? { role: contextOrRole, departmentName: legacyDepartmentName }
      : (contextOrRole ?? {});
  const departmentType = context.departmentType?.toUpperCase();
  if (departmentType === 'HR') return 'hr';
  if (departmentType === 'SALES') return 'sales';
  if (context.permissions?.includes('hrm.profile.write')) return 'hr';
  if (context.permissions?.includes('crm.write')) return 'sales';
  // Compatibility for older callers that have not migrated to the enriched
  // /me contract yet. Once departmentType or permissions is present, names
  // are deliberately ignored and cannot influence persona selection.
  if (context.departmentType === undefined && context.permissions === undefined) {
    const legacyName = (context.departmentName ?? '').toLocaleLowerCase('vi-VN');
    if (legacyName.includes('nhân sự') || legacyName.includes('hr')) return 'hr';
    if (legacyName.includes('kinh doanh') || legacyName.includes('sales')) return 'sales';
  }
  if (context.role === 'DIRECTOR') return 'director';
  if (context.role === 'MANAGER') return 'manager';
  return 'employee';
}

export function getPersonaConfig(persona: DashboardPersona): PersonaConfig {
  const base = {
    employee: {
      label: 'Nhịp làm việc cá nhân',
      title: 'Hôm nay của bạn',
      subtitle: 'Tập trung vào việc quan trọng nhất, xử lý ngay tại đúng ngữ cảnh.',
      badge: 'Nhân viên',
      actions: [
        { label: 'Công việc của tôi', href: '/tasks', icon: <ListChecks size={16} aria-hidden="true" /> },
        { label: 'Chấm công', href: '/org?muc=cham-cong', icon: <Clock3 size={16} aria-hidden="true" /> },
        { label: 'Đăng ký nghỉ phép', href: '/org?muc=nghi-phep', icon: <CalendarCheck size={16} aria-hidden="true" /> },
        { label: 'Trao đổi với đồng nghiệp', href: '/social', icon: <MessageCircle size={16} aria-hidden="true" /> },
      ],
    },
    manager: {
      label: 'Nhịp điều hành phòng ban',
      title: 'Bảng điều hành phòng ban',
      subtitle: 'Ưu tiên các việc đang chờ quyết định, phân bổ lại nguồn lực và xử lý rủi ro.',
      badge: 'Trưởng phòng',
      actions: [
        { label: 'Việc chờ phê duyệt', href: '/?view=pending', icon: <FileCheck2 size={16} aria-hidden="true" /> },
        { label: 'Phân bổ nhân sự', href: '/org', icon: <Users size={16} aria-hidden="true" /> },
        { label: 'Tiến độ dự án', href: '/projects', icon: <FolderKanban size={16} aria-hidden="true" /> },
        { label: 'Cảnh báo quá hạn', href: '/?view=overdue', icon: <AlertTriangle size={16} aria-hidden="true" /> },
      ],
    },
    director: {
      label: 'Nhịp điều hành doanh nghiệp',
      title: 'Bức tranh toàn công ty',
      subtitle: 'Nắm hiệu suất, doanh thu, chi phí và rủi ro để ra quyết định trong cùng một workspace.',
      badge: 'Ban giám đốc',
      actions: [
        { label: 'Hiệu suất toàn công ty', href: '/analytics', icon: <BarChart3 size={16} aria-hidden="true" /> },
        { label: 'Doanh thu & pipeline', href: '/crm?muc=bao-cao', icon: <CircleDollarSign size={16} aria-hidden="true" /> },
        { label: 'Chi phí nhân sự', href: '/org?muc=bao-cao', icon: <Banknote size={16} aria-hidden="true" /> },
        { label: 'Rủi ro dự án', href: '/projects', icon: <AlertTriangle size={16} aria-hidden="true" /> },
      ],
    },
    hr: {
      label: 'Nhịp nghiệp vụ nhân sự',
      title: 'Bảng điều hành nhân sự',
      subtitle: 'Theo dõi hồ sơ, quy trình đang xử lý và các mốc nhân sự cần hành động tiếp theo.',
      badge: 'Nhân sự',
      actions: [
        { label: 'Hồ sơ nhân viên', href: '/org', icon: <Users size={16} aria-hidden="true" /> },
        { label: 'Quy trình tuyển dụng', href: '/org?muc=tuyen-dung', icon: <BriefcaseBusiness size={16} aria-hidden="true" /> },
        { label: 'Nghỉ phép chờ xử lý', href: '/org?muc=nghi-phep', icon: <CalendarCheck size={16} aria-hidden="true" /> },
        { label: 'Báo cáo nghiệp vụ', href: '/org?muc=bao-cao', icon: <BarChart3 size={16} aria-hidden="true" /> },
      ],
    },
    sales: {
      label: 'Nhịp nghiệp vụ kinh doanh',
      title: 'Bảng điều hành kinh doanh',
      subtitle: 'Ưu tiên cơ hội gần hạn, lịch chăm sóc và pipeline cần được cập nhật tiếp theo.',
      badge: 'Kinh doanh',
      actions: [
        { label: 'Pipeline', href: '/crm?muc=co-hoi', icon: <CircleDollarSign size={16} aria-hidden="true" /> },
        { label: 'Khách hàng', href: '/crm', icon: <Users size={16} aria-hidden="true" /> },
        { label: 'Liên hệ cần chăm sóc', href: '/crm?muc=lien-he', icon: <MessageCircle size={16} aria-hidden="true" /> },
        { label: 'Báo cáo kinh doanh', href: '/crm?muc=bao-cao', icon: <BarChart3 size={16} aria-hidden="true" /> },
      ],
    },
  } satisfies Record<DashboardPersona, Omit<PersonaConfig, 'persona'>>;
  return { persona, ...base[persona] };
}

export function formatVnd(value?: number | string | bigint | null): string {
  const numericValue = typeof value === 'bigint' ? Number(value) : Number(value);
  if (!Number.isFinite(numericValue)) return 'Chưa có dữ liệu';
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
    notation: Math.abs(numericValue) >= 1_000_000_000 ? 'compact' : 'standard',
  }).format(numericValue);
}

export function getPriorityWeight(task: TaskViewItem): number {
  if (task.priority === 'Ưu tiên cao') return 3;
  if (task.priority === 'Trung bình') return 2;
  return 1;
}

export function sortActionableTasks(tasks: TaskViewItem[], isOverdue: (task: TaskViewItem) => boolean) {
  return tasks
    .filter((task) => task.status !== 'Hoàn thành')
    .sort((a, b) => Number(isOverdue(b)) - Number(isOverdue(a)) || getPriorityWeight(b) - getPriorityWeight(a))
    .slice(0, 5);
}

