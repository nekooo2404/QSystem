import { apiFetch } from '../api/client';

export interface ExecutiveDepartmentSummary {
  id: string;
  name: string;
  type: string;
  headcount: number;
  totalTasks: number;
  activeTasks: number;
  overdueTasks: number;
  completionRate: number;
  href: string;
}

export interface ExecutiveDashboardSummary {
  generatedAt: string;
  scope: 'SELF' | 'DEPARTMENT' | 'COMPANY';
  tasks: {
    total: number;
    byStatus: Record<string, number>;
    byPriority: Record<string, number>;
    completionRate: number;
    completedThisMonth: number;
    completedLastMonth: number;
    overdue: number;
    monthly: Array<{ month: string; tasks: number }>;
    workload: Array<{ assigneeId: string | null; name: string; active: number; total: number }>;
  };
  crm: { currency: string; pipelineCents: number; wonCents: number; dealCount: number } | null;
  hrm: {
    attendanceAndLeave: { pendingLeaves: number };
    contracts: { expiringSoon30Days: unknown[] };
    payroll: { current: { status: string } | null };
  } | null;
  departments?: ExecutiveDepartmentSummary[];
  alerts: Array<{ id: string; severity: 'info' | 'warning' | 'error'; label: string; count: number; href: string }>;
  actions: Array<{ id: string; label: string; count: number; href: string }>;
}

export async function getExecutiveDashboard(month?: string): Promise<ExecutiveDashboardSummary> {
  const suffix = month ? `?month=${encodeURIComponent(month)}` : '';
  return apiFetch<ExecutiveDashboardSummary>(`/api/org/dashboard/executive${suffix}`, {
    useCache: false,
  });
}
