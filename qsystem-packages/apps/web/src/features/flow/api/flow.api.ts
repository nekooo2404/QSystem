import type {
  CreateFlowRequestInput,
  CreateWorkflowDefinitionInput,
  DecideFlowRequestInput,
  FlowCategory,
  FlowRequestStatus,
  FlowStepStatus,
  Role,
  UpdateWorkflowDefinitionInput,
} from '@qsystem/contracts';
import { apiFetch } from '../../../lib/api/client';

export interface WorkflowDefinitionStepDto {
  id: string;
  stepIndex: number;
  name: string;
  requiredRole: Role;
  minAmountVnd: number | null;
  allowDelegation: boolean;
}

export interface WorkflowDefinitionDto {
  id: string;
  code: string;
  name: string;
  category: FlowCategory;
  description: string | null;
  allowSelfApproval: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  steps: WorkflowDefinitionStepDto[];
}

export interface FlowApprovalStepDto {
  id: string;
  stepIndex: number;
  name: string;
  requiredRole: Role;
  allowDelegation: boolean;
  status: FlowStepStatus;
  actorId: string | null;
  actorName: string | null;
  actingForUserId: string | null;
  comment: string | null;
  decidedAt: string | null;
}

export interface FlowRequestDto {
  id: string;
  code: string;
  definitionId: string;
  definitionCode: string;
  definitionName: string;
  category: FlowCategory;
  title: string;
  description: string | null;
  amountVnd: number | null;
  dueDate: string | null;
  metadata: Record<string, unknown> | null;
  requesterId: string;
  requesterName: string;
  requesterEmail: string;
  requesterRole: Role;
  departmentId: string | null;
  departmentName: string | null;
  status: FlowRequestStatus;
  currentStepIndex: number;
  canAct: boolean;
  canCancel: boolean;
  actingForUserId: string | null;
  decidedAt: string | null;
  createdAt: string;
  updatedAt: string;
  steps: FlowApprovalStepDto[];
}

export interface ApprovalDelegationDto {
  id: string;
  fromUserId: string;
  toUserId: string;
  startsAt: string;
  endsAt: string;
  moduleScope: string | null;
  createdAt: string;
  from: { id: string; name: string; email: string; role?: Role };
  to: { id: string; name: string; email: string; role?: Role };
}

export const FLOW_CATEGORY_LABELS: Record<FlowCategory, string> = {
  EXPENSE_CLAIM: 'Thanh toán chi phí',
  ADVANCE_PAYMENT: 'Tạm ứng',
  BUSINESS_TRIP: 'Công tác',
  PROCUREMENT_REQUEST: 'Yêu cầu mua sắm',
  ASSET_REQUEST: 'Cấp phát / Bảo trì tài sản',
  LEAVE_REQUEST: 'Nghỉ phép',
  CONTRACT_APPROVAL: 'Phê duyệt hợp đồng',
  GENERAL_ADMIN: 'Đơn hành chính',
};

export const FLOW_STATUS_LABELS: Record<FlowRequestStatus, string> = {
  DRAFT: 'Bản nháp',
  PENDING: 'Chờ duyệt',
  IN_PROGRESS: 'Đang xử lý',
  APPROVED: 'Đã duyệt',
  REJECTED: 'Từ chối',
  CANCELLED: 'Đã hủy',
};

export const FLOW_STEP_STATUS_LABELS: Record<FlowStepStatus, string> = {
  PENDING: 'Đang chờ',
  APPROVED: 'Đã duyệt',
  REJECTED: 'Từ chối',
  SKIPPED: 'Bỏ qua',
};

export function formatFlowVnd(amount: number | null | undefined): string {
  if (amount == null) return '—';
  return `${new Intl.NumberFormat('vi-VN').format(amount)} ₫`;
}

export async function listWorkflowDefinitions(activeOnly = false): Promise<{ items: WorkflowDefinitionDto[] }> {
  const qs = activeOnly ? '?activeOnly=true' : '';
  return apiFetch<{ items: WorkflowDefinitionDto[] }>(`/api/v1/flow/definitions${qs}`, { useCache: false });
}

export async function createWorkflowDefinition(
  input: CreateWorkflowDefinitionInput,
): Promise<{ ok: true; definition: WorkflowDefinitionDto }> {
  return apiFetch<{ ok: true; definition: WorkflowDefinitionDto }>('/api/v1/flow/definitions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function updateWorkflowDefinition(
  id: string,
  input: UpdateWorkflowDefinitionInput,
): Promise<{ ok: true; definition: WorkflowDefinitionDto }> {
  return apiFetch<{ ok: true; definition: WorkflowDefinitionDto }>(
    `/api/v1/flow/definitions/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

export async function deleteWorkflowDefinition(
  id: string,
): Promise<{ ok: true; deactivated: boolean }> {
  return apiFetch<{ ok: true; deactivated: boolean }>(
    `/api/v1/flow/definitions/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

export async function listFlowRequests(params?: {
  scope?: 'mine' | 'pending_approval' | 'all';
  status?: FlowRequestStatus;
  category?: FlowCategory;
  q?: string;
}): Promise<{ items: FlowRequestDto[] }> {
  const sp = new URLSearchParams();
  if (params?.scope) sp.set('scope', params.scope);
  if (params?.status) sp.set('status', params.status);
  if (params?.category) sp.set('category', params.category);
  if (params?.q?.trim()) sp.set('q', params.q.trim());
  const qs = sp.toString() ? `?${sp.toString()}` : '';
  return apiFetch<{ items: FlowRequestDto[] }>(`/api/v1/flow/requests${qs}`, { useCache: false });
}

export async function createFlowRequest(
  input: CreateFlowRequestInput,
): Promise<{ ok: true; request: FlowRequestDto }> {
  return apiFetch<{ ok: true; request: FlowRequestDto }>('/api/v1/flow/requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function decideFlowRequest(
  id: string,
  input: DecideFlowRequestInput,
): Promise<{ ok: true; request: FlowRequestDto }> {
  return apiFetch<{ ok: true; request: FlowRequestDto }>(
    `/api/v1/flow/requests/${encodeURIComponent(id)}/decide`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

export async function listApprovalDelegations(): Promise<ApprovalDelegationDto[]> {
  return apiFetch<ApprovalDelegationDto[]>('/api/v1/flow/delegations', { useCache: false });
}

export async function createApprovalDelegation(input: {
  toUserId: string;
  startsAt: string;
  endsAt: string;
  moduleScope?: string | null;
}): Promise<{ ok: true; delegation: ApprovalDelegationDto }> {
  return apiFetch<{ ok: true; delegation: ApprovalDelegationDto }>('/api/v1/flow/delegations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function deleteApprovalDelegation(id: string): Promise<{ ok: true }> {
  return apiFetch<{ ok: true }>(`/api/v1/flow/delegations/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
