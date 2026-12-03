import type { ProjectMilestoneSchema, ProjectMethodologySchema } from '@qsystem/contracts';
import { apiFetch, invalidateApiCache } from '../../../lib/api/client';
export type Milestone = ReturnType<typeof ProjectMilestoneSchema.parse>;
export type Methodology = ReturnType<typeof ProjectMethodologySchema.parse>;
export type ScheduledTask = { id: string; title: string; status: string; startDate: string | null; dueDate: string; estimatedHours: number | null; assigneeId: string | null; assigneeName: string; version: number; workPackageId?: string | null };
export interface OperationsSnapshot {
  generatedAt: string;
  project: { id: string; name: string; version: number; methodology: Methodology; archived: boolean; milestones: Milestone[]; workPackages: { id: string; name: string }[] };
  canManage: boolean; tasks: ScheduledTask[];
  materials: { id: string; code: string; title: string; status: string; requesterId: string | null; estimatedVnd: number; items: {productId:string;sku?:string;name:string;quantity:number;unitCostVnd:number}[]; purchaseOrders: { id: string; status: string }[] }[];
  consolidatedMaterials: { productId: string; name: string; quantity: number; requests: number }[];
  finance: null | { budgetVnd: number; receipts: number; expenses: number; netCash: number; remaining: number; vouchers: { id: string; code: string; description: string; status: string; type: string; amountVnd: number; taskId: string | null; date: string }[] };
}
export interface WorkloadSnapshot {
  from: string; to: string; dailyCapacity: number; generatedAt: string;
  people: { userId: string; name: string; status: string; plannedHours: number; capacityHours: number; activeTasks: number; daily: { day: string; hours: number; capacity: number }[]; unscheduled: string[]; conflicts: string[]; overloaded: boolean; taskIds: string[] }[];
  tasks: ScheduledTask[];
}
export const loadProjectOperations = (id: string) => apiFetch<OperationsSnapshot>(`/api/org/projects/${encodeURIComponent(id)}/operations`);
export const loadWorkload = (from: string, to: string) => apiFetch<WorkloadSnapshot>(`/api/org/workload?from=${from}&to=${to}`);
export async function mutateOperation(path: string, body: unknown, method = 'PATCH') {
  await apiFetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  invalidateApiCache('/api/org/projects');
  invalidateApiCache('/api/org/tasks');
}
