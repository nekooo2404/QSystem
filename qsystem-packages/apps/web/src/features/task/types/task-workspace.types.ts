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

export interface TaskOverviewDailyPoint {
  date: string;
  due: number;
  completed: number;
  overdue: number;
}

export interface TaskOverviewAnalytics {
  total: number;
  byStatus: Record<string, number>;
  byPriority?: Record<string, number>;
  completionRate: number;
  overdue: number;
  blockedCount?: number;
  dailySeries?: TaskOverviewDailyPoint[];
  dueDates?: string[];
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

/**
 * Isolated dev/test sample-mode KPI aggregator so production workspace hooks
 * stay strictly API-first without inline sample delta math.
 */
export function computeSampleTaskStats(
  tasks: readonly TaskViewItem[],
  deletedIds: ReadonlySet<string>,
): { total: number; inProgress: number; done: number; overdue: number } {
  const customAddedCount = tasks.filter((t) => !t.id.startsWith('sample-')).length;
  const sampleTasks = getSampleTasks();
  const baseById = new Map(sampleTasks.map((t) => [t.id, t]));

  let deltaInProgress = 0;
  let deltaDone = 0;
  let deltaOverdue = 0;

  for (const orig of sampleTasks) {
    const cur = tasks.find((t) => t.id === orig.id);
    const wasDone = orig.status === 'Hoàn thành';
    const wasActive = orig.status === 'Đang làm' || orig.status === 'Chờ duyệt';
    const wasOver = isOverdue(orig);
    if (!cur) {
      if (wasDone) deltaDone -= 1;
      if (wasActive) deltaInProgress -= 1;
      if (wasOver) deltaOverdue -= 1;
      continue;
    }
    const nowDone = cur.status === 'Hoàn thành';
    const nowActive = cur.status === 'Đang làm' || cur.status === 'Chờ duyệt';
    const nowOver = isOverdue(cur);
    if (nowDone !== wasDone) deltaDone += nowDone ? 1 : -1;
    if (nowActive !== wasActive) deltaInProgress += nowActive ? 1 : -1;
    if (nowOver !== wasOver) deltaOverdue += nowOver ? 1 : -1;
  }

  for (const item of tasks) {
    if (baseById.has(item.id)) continue;
    if (item.status === 'Hoàn thành') deltaDone += 1;
    else if (item.status === 'Đang làm' || item.status === 'Chờ duyệt') deltaInProgress += 1;
    if (isOverdue(item)) deltaOverdue += 1;
  }

  return {
    total: Math.max(0, 156 + customAddedCount - deletedIds.size),
    inProgress: Math.max(0, 42 + deltaInProgress),
    done: Math.max(0, 108 + deltaDone),
    overdue: Math.max(0, 6 + deltaOverdue),
  };
}
