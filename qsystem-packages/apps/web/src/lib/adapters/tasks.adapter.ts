import { TaskPayload4WSchema, type TaskPayload4W } from '@qsystem/contracts';
import { apiFetch } from '../api/client';
import { diffCalendarDays } from '../date';

export const TASK_STATUSES = ['Cần làm', 'Đang làm', 'Chờ duyệt', 'Hoàn thành'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_FILTER_STATUSES = [
  'Cần làm',
  'Đang làm',
  'Chờ duyệt',
  'Hoàn thành',
  'Quá hạn',
] as const;
export type TaskFilterStatus = (typeof TASK_FILTER_STATUSES)[number];

export type TaskPriorityLabel = 'Ưu tiên cao' | 'Trung bình' | 'Thấp';
export type TaskAssignmentMode = 'PACKAGE_TO_MANAGER' | 'TASK_TO_EMPLOYEE';

export interface TaskChecklistItem {
  id: string;
  taskId: string;
  title: string;
  isDone: boolean;
  position: number;
  convertedTaskId?: string | null;
}

export interface TaskTagRef {
  id: string;
  name: string;
  color: string;
}

export interface TaskDependencyRef {
  id: string;
  code: string;
  title: string;
  status: TaskStatus;
}

export interface Task {
  id: string;
  code: string;
  title: string;
  assigneeId?: string;
  assigneeName: string;
  dueDate: string;
  departmentId?: string;
  status: TaskStatus;
  isOverdue?: boolean;
  version?: number;
  priority?: TaskPriorityLabel;
  project?: string;
  projectId?: string;
  workPackageId?: string;
  assignmentMode?: TaskAssignmentMode;
  progress?: number;
  parentTaskId?: string | null;
  checklistDone?: number;
  checklistTotal?: number;
  subtaskCount?: number;
  subtaskDoneCount?: number;
  blockedByCount?: number;
  dependencies?: TaskDependencyRef[];
  tags?: TaskTagRef[];
  recurrenceRule?: 'DAILY' | 'WEEKLY' | 'MONTHLY' | null;
  recurrenceEndDate?: string | null;
  description?: string;
}

export interface TaskInput {
  title: string;
  assigneeId?: string;
  assigneeName: string;
  dueDate: string;
  departmentId?: string;
  status?: TaskStatus;
  parentTaskId?: string | null;
  priority?: TaskPriorityLabel;
  project?: string;
  projectId?: string;
  workPackageId?: string;
  assignmentMode?: TaskAssignmentMode;
  progress?: number;
  description?: string;
}

export interface TaskFilter {
  status?: string;
  overdue?: boolean;
  parentTaskId?: string;
  departmentId?: string;
  assigneeId?: string;
  ownerId?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

interface ApiTaskRow {
  id: string;
  code: string;
  title: string;
  assigneeId?: string | null;
  assigneeName: string;
  dueDate: string;
  departmentId?: string | null;
  status: string;
  isOverdue?: boolean;
  version?: number;
  priority?: string | null;
  project?: string | null;
  projectId?: string | null;
  description?: string | null;
  workPackageId?: string | null;
  progress?: number | null;
  parentTaskId?: string | null;
  checklistDone?: number;
  checklistTotal?: number;
  subtaskCount?: number;
  subtaskDoneCount?: number;
  blockedByCount?: number;
  dependencies?: Array<{ id: string; code: string; title: string; status: string }>;
  tags?: TaskTagRef[];
  recurrenceRule?: 'DAILY' | 'WEEKLY' | 'MONTHLY' | string | null;
  recurrenceEndDate?: string | null;
}

export interface WorkPackageRow {
  id: string;
  name: string;
  projectId: string;
  project: { id: string; name: string } | null;
}

interface TaskListResponse {
  items: ApiTaskRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface TaskPage {
  items: Task[];
  total: number;
  page: number;
  pageSize: number;
}

function fromApiPriority(raw?: string | null): TaskPriorityLabel | undefined {
  switch (raw) {
    case 'URGENT':
    case 'HIGH':
    case 'Ưu tiên cao':
      return 'Ưu tiên cao';
    case 'NORMAL':
    case 'Trung bình':
      return 'Trung bình';
    case 'LOW':
    case 'Thấp':
      return 'Thấp';
    default:
      return undefined;
  }
}

function toApiPriority(label?: TaskPriorityLabel): 'HIGH' | 'NORMAL' | 'LOW' | undefined {
  switch (label) {
    case 'Ưu tiên cao':
      return 'HIGH';
    case 'Trung bình':
      return 'NORMAL';
    case 'Thấp':
      return 'LOW';
    default:
      return undefined;
  }
}

export function computeTaskOverdue(dueDate: string, status: string, serverFlag?: boolean): boolean {
  if (status === 'Hoàn thành') return false;
  if (status === 'Quá hạn') return true;
  if (typeof serverFlag === 'boolean') return serverFlag;
  return diffCalendarDays(dueDate) < 0;
}

function normalizeTaskStatus(raw: string): TaskStatus {
  if (raw === 'Quá hạn') return 'Đang làm';
  return TASK_STATUSES.includes(raw as TaskStatus) ? (raw as TaskStatus) : 'Đang làm';
}

function normalizeRecurrenceRule(
  raw?: string | null,
): 'DAILY' | 'WEEKLY' | 'MONTHLY' | null | undefined {
  if (raw === null) return null;
  if (raw === 'DAILY' || raw === 'WEEKLY' || raw === 'MONTHLY') return raw;
  return undefined;
}

function normalizeTask(row: ApiTaskRow): Task {
  const priority = fromApiPriority(row.priority);
  const rawStatus = row.status as string;
  const isLegacyOverdue = rawStatus === 'Quá hạn';
  const status: TaskStatus = isLegacyOverdue ? 'Đang làm' : normalizeTaskStatus(rawStatus);
  const isOverdue = isLegacyOverdue
    ? true
    : computeTaskOverdue(row.dueDate, status, row.isOverdue);
  const recurrenceRule = normalizeRecurrenceRule(row.recurrenceRule);

  return {
    id: row.id,
    code: row.code,
    title: row.title,
    ...(row.assigneeId ? { assigneeId: row.assigneeId } : {}),
    assigneeName: row.assigneeName,
    dueDate: row.dueDate,
    ...(row.departmentId ? { departmentId: row.departmentId } : {}),
    status,
    isOverdue,
    ...(typeof row.version === 'number' ? { version: row.version } : {}),
    ...(priority ? { priority } : {}),
    ...(row.project ? { project: row.project } : {}),
    ...(row.projectId ? { projectId: row.projectId } : {}),
    ...(row.workPackageId ? { workPackageId: row.workPackageId } : {}),
    ...(typeof row.progress === 'number' ? { progress: row.progress } : {}),
    ...(row.parentTaskId !== undefined ? { parentTaskId: row.parentTaskId } : {}),
    ...(typeof row.checklistDone === 'number' ? { checklistDone: row.checklistDone } : {}),
    ...(typeof row.checklistTotal === 'number' ? { checklistTotal: row.checklistTotal } : {}),
    ...(typeof row.subtaskCount === 'number' ? { subtaskCount: row.subtaskCount } : {}),
    ...(typeof row.subtaskDoneCount === 'number' ? { subtaskDoneCount: row.subtaskDoneCount } : {}),
    ...(typeof row.blockedByCount === 'number' ? { blockedByCount: row.blockedByCount } : {}),
    ...(Array.isArray(row.dependencies)
      ? {
          dependencies: row.dependencies.map((dep) => ({
            id: dep.id,
            code: dep.code,
            title: dep.title,
            status: normalizeTaskStatus(dep.status),
          })),
        }
      : {}),
    ...(Array.isArray(row.tags)
      ? {
          tags: row.tags.map((tag) => ({
            id: tag.id,
            name: tag.name,
            color: tag.color,
          })),
        }
      : {}),
    ...(recurrenceRule !== undefined ? { recurrenceRule } : {}),
    ...(row.recurrenceEndDate !== undefined ? { recurrenceEndDate: row.recurrenceEndDate } : {}),
    ...(row.description ? { description: row.description } : {}),
  };
}

export async function listWorkPackages(): Promise<WorkPackageRow[]> {
  const res = await apiFetch<WorkPackageRow[]>('/api/org/work-packages');
  return Array.isArray(res) ? res : [];
}

export function toPayload(input: TaskInput, status?: TaskStatus): TaskPayload4W & Record<string, unknown> {
  return {
    what: input.title,
    who: input.assigneeId ?? input.assigneeName,
    when: input.dueDate,
    where: input.departmentId ?? input.assigneeName,
    ...(status ? { flow: 'STANDARD', action: status } : {}),
  };
}

export async function listTasksPage(filter?: TaskFilter): Promise<TaskPage> {
  const params = new URLSearchParams();
  if (filter?.status) params.set('status', filter.status);
  if (filter?.overdue !== undefined) params.set('overdue', String(filter.overdue));
  if (filter?.parentTaskId) params.set('parentTaskId', filter.parentTaskId);
  if (filter?.departmentId) params.set('departmentId', filter.departmentId);
  if (filter?.assigneeId) params.set('assigneeId', filter.assigneeId);
  if (filter?.ownerId) params.set('ownerId', filter.ownerId);
  if (filter?.q) params.set('q', filter.q);
  if (filter?.page) params.set('page', String(filter.page));
  if (filter?.pageSize) params.set('pageSize', String(filter.pageSize));
  const qs = params.toString();
  const res = await apiFetch<TaskListResponse | ApiTaskRow[]>(`/api/org/tasks${qs ? `?${qs}` : ''}`);
  if (Array.isArray(res)) {
    return { items: res.map(normalizeTask), total: res.length, page: filter?.page ?? 1, pageSize: filter?.pageSize ?? res.length };
  }
  return {
    items: (res.items ?? []).map(normalizeTask),
    total: res.total,
    page: res.page,
    pageSize: res.pageSize,
  };
}

export async function listTasks(filter?: TaskFilter): Promise<Task[]> {
  return (await listTasksPage(filter)).items;
}

export async function createTask(input: TaskInput): Promise<Task> {
  const payload = TaskPayload4WSchema.parse(toPayload(input));
  const apiPriority = toApiPriority(input.priority);
  const res = await apiFetch<{ ok: true; task: ApiTaskRow }>('/api/org/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...payload,
      title: input.title,
      assigneeId: input.assigneeId,
      assigneeName: input.assigneeName,
      dueDate: input.dueDate,
      departmentId: input.departmentId ?? null,
      ...(input.status ? { status: input.status, action: input.status } : {}),
      ...(input.parentTaskId ? { parentTaskId: input.parentTaskId } : {}),
      ...(apiPriority ? { priority: apiPriority } : {}),
      ...(input.project ? { project: input.project } : {}),
      ...(input.workPackageId ? { workPackageId: input.workPackageId } : {}),
      ...(input.description ? { description: input.description } : {}),
    }),
  });
  return normalizeTask(res.task);
}

export async function updateTaskStatus(id: string, status: TaskStatus, version?: number): Promise<Task> {
  const res = await apiFetch<{ ok: true; task: ApiTaskRow }>(`/api/org/tasks/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, action: status, ...(version !== undefined ? { version } : {}) }),
  });
  return normalizeTask(res.task);
}

export function completeTask(id: string): Promise<Task> {
  return updateTaskStatus(id, 'Hoàn thành');
}

export async function listTaskChecklist(taskId: string): Promise<TaskChecklistItem[]> {
  const res = await apiFetch<TaskChecklistItem[]>(
    `/api/org/tasks/${encodeURIComponent(taskId)}/checklist`,
  );
  return Array.isArray(res) ? res : [];
}

export async function addTaskChecklistItem(
  taskId: string,
  title: string,
  position?: number,
): Promise<{
  ok: true;
  item: TaskChecklistItem;
  checklistDone: number;
  checklistTotal: number;
  progress: number;
}> {
  const trimmed = title.trim();
  if (!trimmed) {
    throw new Error('Tiêu đề mục kiểm tra không được để trống.');
  }
  return apiFetch<{
    ok: true;
    item: TaskChecklistItem;
    checklistDone: number;
    checklistTotal: number;
    progress: number;
  }>(`/api/org/tasks/${encodeURIComponent(taskId)}/checklist`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: trimmed,
      ...(position !== undefined ? { position } : {}),
    }),
  });
}

export async function updateTaskChecklistItem(
  taskId: string,
  itemId: string,
  patch: { title?: string; isDone?: boolean; position?: number },
): Promise<{
  ok: true;
  item: TaskChecklistItem;
  checklistDone: number;
  checklistTotal: number;
  progress: number;
}> {
  return apiFetch<{
    ok: true;
    item: TaskChecklistItem;
    checklistDone: number;
    checklistTotal: number;
    progress: number;
  }>(`/api/org/tasks/${encodeURIComponent(taskId)}/checklist/${encodeURIComponent(itemId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export async function deleteTaskChecklistItem(
  taskId: string,
  itemId: string,
): Promise<{
  ok: true;
  id: string;
  checklistDone: number;
  checklistTotal: number;
  progress: number;
}> {
  return apiFetch<{
    ok: true;
    id: string;
    checklistDone: number;
    checklistTotal: number;
    progress: number;
  }>(`/api/org/tasks/${encodeURIComponent(taskId)}/checklist/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
  });
}

export async function convertChecklistItemToSubtask(
  taskId: string,
  itemId: string,
  input?: {
    assigneeId?: string;
    assigneeName?: string;
    dueDate?: string;
    priority?: TaskPriorityLabel;
  },
): Promise<{
  ok: true;
  item: TaskChecklistItem;
  subtask: Task;
  checklistDone: number;
  checklistTotal: number;
  progress: number;
}> {
  const apiPriority = toApiPriority(input?.priority);
  const res = await apiFetch<{
    ok: true;
    item: TaskChecklistItem;
    subtask: ApiTaskRow;
    checklistDone: number;
    checklistTotal: number;
    progress: number;
  }>(
    `/api/org/tasks/${encodeURIComponent(taskId)}/checklist/${encodeURIComponent(itemId)}/convert`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(input?.assigneeId ? { assigneeId: input.assigneeId } : {}),
        ...(input?.assigneeName ? { assigneeName: input.assigneeName } : {}),
        ...(input?.dueDate ? { dueDate: input.dueDate } : {}),
        ...(apiPriority ? { priority: apiPriority } : {}),
      }),
    },
  );
  return {
    ...res,
    subtask: normalizeTask(res.subtask),
  };
}

export async function listTaskSubtasks(taskId: string): Promise<Task[]> {
  const res = await apiFetch<ApiTaskRow[]>(
    `/api/org/tasks/${encodeURIComponent(taskId)}/subtasks`,
  );
  return Array.isArray(res) ? res.map(normalizeTask) : [];
}
