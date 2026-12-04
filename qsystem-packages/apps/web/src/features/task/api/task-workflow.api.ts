import { apiFetch } from '../../../lib/api/client';
import type { TaskStatus } from '../../../lib/adapters/tasks.adapter';

export interface WorkflowTaskItem {
  id: string;
  code: string;
  title: string;
  status: TaskStatus;
  priority?: string | null;
  dueDate?: string | null;
  assigneeId?: string | null;
  assigneeName: string;
  departmentId?: string | null;
  departmentName: string;
  projectId?: string | null;
  projectName?: string | null;
  parentTaskId?: string | null;
  recurrenceRule?: string | null;
  isOverdue?: boolean;
  blockedByCount?: number;
  blockingCount?: number;
  checklistTotal?: number;
  checklistDone?: number;
  subtaskCount?: number;
  subtaskDoneCount?: number;
  progress?: number;
  checklistItems?: Array<{ id: string; title: string; isDone: boolean }>;
  subtaskItems?: Array<{ id: string; code: string; title: string; status: string; dueDate?: string | null }>;
}

export interface WorkflowDependencyLink {
  id: string;
  fromTaskId: string;
  toTaskId: string;
}

export interface WorkflowGraphResponse {
  tasks: WorkflowTaskItem[];
  dependencies: WorkflowDependencyLink[];
  projects: Array<{ id: string; name: string }>;
  departments: Array<{ id: string; name: string }>;
  generatedAt: string;
}

export async function fetchTaskWorkflowGraph(filters?: {
  projectId?: string;
  departmentId?: string;
  status?: string;
}): Promise<WorkflowGraphResponse> {
  const params = new URLSearchParams();
  if (filters?.projectId) params.set('projectId', filters.projectId);
  if (filters?.departmentId) params.set('departmentId', filters.departmentId);
  if (filters?.status) params.set('status', filters.status);
  const qs = params.toString();
  return apiFetch<WorkflowGraphResponse>(`/api/v1/tasks/workflow-graph${qs ? `?${qs}` : ''}`, {
    useCache: false,
  });
}

export async function createTaskWorkflowDependency(
  toTaskId: string,
  fromTaskId: string,
): Promise<{ ok: true }> {
  return apiFetch<{ ok: true }>(`/api/v1/tasks/${encodeURIComponent(toTaskId)}/dependencies`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dependsOnTaskId: fromTaskId }),
  });
}

export async function deleteTaskWorkflowDependency(
  toTaskId: string,
  fromTaskId: string,
): Promise<{ ok: true }> {
  return apiFetch<{ ok: true }>(
    `/api/v1/tasks/${encodeURIComponent(toTaskId)}/dependencies/${encodeURIComponent(fromTaskId)}`,
    { method: 'DELETE' },
  );
}

export async function updateWorkflowTaskStatus(
  taskId: string,
  status: TaskStatus,
): Promise<{ ok: true }> {
  return apiFetch<{ ok: true }>(`/api/v1/tasks/${encodeURIComponent(taskId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
}
