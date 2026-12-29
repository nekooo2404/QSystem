export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

export type QTaskViewTabId = 'all' | 'mine' | 'projects' | 'calendar';

export interface QTaskViewTab {
  id: QTaskViewTabId;
  label: string;
}

export const QTASK_VIEW_TABS: readonly QTaskViewTab[] = [
  { id: 'all', label: 'Tất cả' },
  { id: 'mine', label: 'Của tôi' },
  { id: 'projects', label: 'Dự án' },
  { id: 'calendar', label: 'Lịch' },
] as const;

export function resolveTaskViewTab(candidate?: string | null): QTaskViewTabId {
  if (!candidate) return 'all';
  const match = QTASK_VIEW_TABS.find((tab) => tab.id === candidate);
  return match ? match.id : 'all';
}

export function getTaskStatusTone(status?: string | null): StatusTone {
  const normalized = (status ?? '').toUpperCase();
  if (normalized === 'DONE' || normalized === 'COMPLETED') return 'success';
  if (normalized === 'IN_PROGRESS' || normalized === 'REVIEW' || normalized === 'IN_REVIEW') return 'info';
  if (normalized === 'BLOCKED' || normalized === 'OVERDUE' || normalized === 'CANCELLED') return 'danger';
  return 'neutral';
}

export function getTaskPriorityTone(priority?: string | null): StatusTone {
  const normalized = (priority ?? '').toUpperCase();
  if (normalized === 'URGENT' || normalized === 'CRITICAL') return 'danger';
  if (normalized === 'HIGH') return 'warning';
  if (normalized === 'MEDIUM' || normalized === 'NORMAL') return 'info';
  return 'neutral';
}
