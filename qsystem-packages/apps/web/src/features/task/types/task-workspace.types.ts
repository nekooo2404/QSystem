import {
  computeTaskOverdue,
  TASK_FILTER_STATUSES,
  type Task,
} from '../../../lib/adapters/tasks.adapter';
import { type StoredTasksState } from '../../../components/qtask/qtask.storage';
import { getSampleTasks, type TaskViewItem } from '../../../components/qtask/TaskDetailContent';

export const VIEWS = [
  { id: 'all', label: 'Tất cả' },
  { id: 'mine', label: 'Của tôi' },
  { id: 'overdue', label: 'Quá hạn' },
  { id: 'done', label: 'Hoàn thành' },
] as const;

export type ViewId = (typeof VIEWS)[number]['id'];

export const FILTER_ALL = '__all__';

export interface Department {
  id: string;
  name: string;
}

export interface TaskWorkspaceFilters {
  status?: string;
  project?: string;
  assigneeId?: string;
  tagId?: string;
  blocked?: boolean;
}

export interface QTaskWorkspaceProps {
  /** Set by `/tasks` so a deep link opens the "Công việc của tôi" view. */
  initialView?: ViewId;
}

export const STATUS_FILTER_OPTIONS = [
  { value: FILTER_ALL, label: 'Tất cả' },
  ...TASK_FILTER_STATUSES.map((st) => ({ value: st, label: st })),
  { value: 'Ưu tiên', label: 'Ưu tiên' },
];

export function isOverdue(task: TaskViewItem): boolean {
  return computeTaskOverdue(task.dueDate, task.status, task.isOverdue);
}

export function mergeSampleTasks(stored: StoredTasksState): TaskViewItem[] {
  const deleted = new Set(stored.deletedAll);
  const base = getSampleTasks()
    .filter((t) => !deleted.has(t.id))
    .map((t) => stored.editedAll[t.id] ?? t);
  const baseIds = new Set(base.map((t) => t.id));
  const custom = stored.customAll.filter((t) => !deleted.has(t.id) && !baseIds.has(t.id));
  return [...custom, ...base];
}

export function toViewTask(task: Task, deptMap: Map<string, string>): TaskViewItem {
  const deptName = task.departmentId ? deptMap.get(task.departmentId) : undefined;
  return {
    ...task,
    project: deptName ?? 'QSystem',
    displayStatus: task.status,
    departmentName: deptName ?? 'Toàn công ty',
  };
}
