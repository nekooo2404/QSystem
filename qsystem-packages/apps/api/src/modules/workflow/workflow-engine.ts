import { randomUUID } from 'node:crypto';
import type { Role } from '@prisma/client';

export type WorkflowType =
  | 'LEAVE_REQUEST'
  | 'EXPENSE_CLAIM'
  | 'PAYROLL_APPROVAL'
  | 'CONTRACT_APPROVAL';

export type WorkflowStatus = 'PENDING' | 'IN_PROGRESS' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type WorkflowDecisionAction = 'APPROVE' | 'REJECT' | 'CANCEL';

export interface WorkflowStepTemplate {
  stepIndex: number;
  name: string;
  requiredRole: Role;
  /** Optional monetary threshold (VND); step is skipped when amountVnd < minAmountVnd. */
  minAmountVnd?: number;
  /** Optional duration threshold (days); step is skipped when durationDays < minDays. */
  minDays?: number;
  allowDelegation: boolean;
}

export interface WorkflowTemplate {
  type: WorkflowType;
  label: string;
  description: string;
  allowSelfApproval: boolean;
  steps: WorkflowStepTemplate[];
}

export interface WorkflowStepDecision {
  stepIndex: number;
  stepName: string;
  actorId: string;
  actorRole: Role;
  actingForUserId?: string;
  decision: WorkflowDecisionAction;
  comment?: string;
  decidedAt: string;
}

export interface WorkflowInstance {
  id: string;
  type: WorkflowType;
  entityId: string;
  requesterId: string;
  departmentId: string | null;
  amountVnd?: number;
  durationDays?: number;
  status: WorkflowStatus;
  currentStepIndex: number;
  activeSteps: WorkflowStepTemplate[];
  history: WorkflowStepDecision[];
  createdAt: string;
  updatedAt: string;
}

export interface DecideStepInput {
  actorId: string;
  actorRole: Role;
  decision: WorkflowDecisionAction;
  comment?: string;
  /** Set when acting as an authorized delegate for an absent approver. */
  actingForUserId?: string;
  hasActiveDelegation?: boolean;
  now?: Date;
}

const ROLE_RANK: Record<Role, number> = {
  EMPLOYEE: 1,
  HR: 1,
  ACCOUNTANT: 1,
  WAREHOUSE: 1,
  BUYER: 1,
  ASSET_MANAGER: 1,
  MARKETER: 1,
  MANAGER: 2,
  DIRECTOR: 3,
};

export const WORKFLOW_TEMPLATES: Record<WorkflowType, WorkflowTemplate> = {
  LEAVE_REQUEST: {
    type: 'LEAVE_REQUEST',
    label: 'Phê duyệt nghỉ phép',
    description: 'Quản lý trực tiếp duyệt; nghỉ từ 4 ngày trở lên cần thêm Ban Giám đốc phê duyệt.',
    allowSelfApproval: false,
    steps: [
      { stepIndex: 0, name: 'Quản lý trực tiếp duyệt', requiredRole: 'MANAGER', allowDelegation: true },
      { stepIndex: 1, name: 'Giám đốc duyệt nghỉ dài ngày', requiredRole: 'DIRECTOR', minDays: 4, allowDelegation: true },
    ],
  },
  EXPENSE_CLAIM: {
    type: 'EXPENSE_CLAIM',
    label: 'Phê duyệt đề nghị thanh toán / chi phí',
    description: 'Quản lý phòng ban duyệt; khoản chi từ 10.000.000 đ trở lên cần Giám đốc phê duyệt.',
    allowSelfApproval: false,
    steps: [
      { stepIndex: 0, name: 'Trưởng phòng xác nhận', requiredRole: 'MANAGER', allowDelegation: true },
      { stepIndex: 1, name: 'Giám đốc phê duyệt hạn mức cao', requiredRole: 'DIRECTOR', minAmountVnd: 10_000_000, allowDelegation: true },
    ],
  },
  PAYROLL_APPROVAL: {
    type: 'PAYROLL_APPROVAL',
    label: 'Chốt & phê duyệt bảng lương toàn công ty',
    description: 'Bắt buộc Giám đốc phê duyệt cuối; không cho phép ủy quyền ngang cấp.',
    allowSelfApproval: false,
    steps: [
      { stepIndex: 0, name: 'Giám đốc chốt bảng lương', requiredRole: 'DIRECTOR', allowDelegation: false },
    ],
  },
  CONTRACT_APPROVAL: {
    type: 'CONTRACT_APPROVAL',
    label: 'Phê duyệt hợp đồng khách hàng / nhân sự',
    description: 'Trưởng bộ phận thẩm định trước khi Giám đốc phê duyệt ký kết.',
    allowSelfApproval: false,
    steps: [
      { stepIndex: 0, name: 'Trưởng phòng thẩm định', requiredRole: 'MANAGER', allowDelegation: true },
      { stepIndex: 1, name: 'Giám đốc phê duyệt ký kết', requiredRole: 'DIRECTOR', allowDelegation: false },
    ],
  },
};

export function listWorkflowTemplates(): WorkflowTemplate[] {
  return Object.values(WORKFLOW_TEMPLATES);
}

/**
 * Resolve applicable approval steps based on monetary/duration thresholds.
 */
export function resolveActiveSteps(
  template: WorkflowTemplate,
  context: { amountVnd?: number; durationDays?: number },
): WorkflowStepTemplate[] {
  const matched = template.steps.filter((step) => {
    if (step.minAmountVnd !== undefined && (context.amountVnd ?? 0) < step.minAmountVnd) {
      return false;
    }
    if (step.minDays !== undefined && (context.durationDays ?? 0) < step.minDays) {
      return false;
    }
    return true;
  });
  return matched.map((step, idx) => ({ ...step, stepIndex: idx }));
}

export function createWorkflowInstance(input: {
  type: WorkflowType;
  entityId: string;
  requesterId: string;
  departmentId: string | null;
  amountVnd?: number;
  durationDays?: number;
  now?: Date;
}): WorkflowInstance {
  const template = WORKFLOW_TEMPLATES[input.type];
  if (!template) {
    throw new Error(`WORKFLOW_TEMPLATE_NOT_FOUND:${input.type}`);
  }
  const activeSteps = resolveActiveSteps(template, {
    amountVnd: input.amountVnd,
    durationDays: input.durationDays,
  });
  const ts = (input.now ?? new Date()).toISOString();
  return {
    id: `wf_${randomUUID()}`,
    type: input.type,
    entityId: input.entityId,
    requesterId: input.requesterId,
    departmentId: input.departmentId,
    amountVnd: input.amountVnd,
    durationDays: input.durationDays,
    status: activeSteps.length === 0 ? 'APPROVED' : 'PENDING',
    currentStepIndex: 0,
    activeSteps,
    history: [],
    createdAt: ts,
    updatedAt: ts,
  };
}

/**
 * Pure deterministic multi-step approval transition with separation of duties
 * and delegation verification.
 */
export function decideWorkflowStep(
  instance: WorkflowInstance,
  input: DecideStepInput,
): WorkflowInstance {
  if (instance.status === 'APPROVED' || instance.status === 'REJECTED' || instance.status === 'CANCELLED') {
    throw new Error(`WORKFLOW_ALREADY_TERMINAL:${instance.status}`);
  }

  const ts = (input.now ?? new Date()).toISOString();

  if (input.decision === 'CANCEL') {
    if (input.actorId !== instance.requesterId && input.actorRole !== 'DIRECTOR') {
      throw new Error('WORKFLOW_CANCEL_FORBIDDEN');
    }
    return {
      ...instance,
      status: 'CANCELLED',
      history: [
        ...instance.history,
        {
          stepIndex: instance.currentStepIndex,
          stepName: 'Hủy yêu cầu',
          actorId: input.actorId,
          actorRole: input.actorRole,
          decision: 'CANCEL',
          comment: input.comment,
          decidedAt: ts,
        },
      ],
      updatedAt: ts,
    };
  }

  const template = WORKFLOW_TEMPLATES[instance.type];
  const step = instance.activeSteps[instance.currentStepIndex];
  if (!step) {
    throw new Error('WORKFLOW_NO_ACTIVE_STEP');
  }

  if (!template.allowSelfApproval && input.actorId === instance.requesterId) {
    throw new Error('WORKFLOW_SELF_APPROVAL_FORBIDDEN');
  }

  const hasRoleAuthority = ROLE_RANK[input.actorRole] >= ROLE_RANK[step.requiredRole];
  const hasDelegatedAuthority =
    step.allowDelegation && Boolean(input.actingForUserId) && Boolean(input.hasActiveDelegation);

  if (!hasRoleAuthority && !hasDelegatedAuthority) {
    throw new Error(`WORKFLOW_ROLE_FORBIDDEN:requires_${step.requiredRole}`);
  }

  const decisionRecord: WorkflowStepDecision = {
    stepIndex: step.stepIndex,
    stepName: step.name,
    actorId: input.actorId,
    actorRole: input.actorRole,
    ...(input.actingForUserId ? { actingForUserId: input.actingForUserId } : {}),
    decision: input.decision,
    ...(input.comment ? { comment: input.comment } : {}),
    decidedAt: ts,
  };

  if (input.decision === 'REJECT') {
    return {
      ...instance,
      status: 'REJECTED',
      history: [...instance.history, decisionRecord],
      updatedAt: ts,
    };
  }

  const nextStepIndex = instance.currentStepIndex + 1;
  const isFinal = nextStepIndex >= instance.activeSteps.length;

  return {
    ...instance,
    status: isFinal ? 'APPROVED' : 'IN_PROGRESS',
    currentStepIndex: nextStepIndex,
    history: [...instance.history, decisionRecord],
    updatedAt: ts,
  };
}
