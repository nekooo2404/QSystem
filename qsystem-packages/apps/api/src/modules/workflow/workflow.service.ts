import { HttpException, HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import type { FlowCategory, FlowRequestStatus, Prisma, Role } from '@prisma/client';
import {
  CreateFlowRequestSchema,
  CreateWorkflowDefinitionSchema,
  DecideFlowRequestSchema,
  UpdateWorkflowDefinitionSchema,
} from '@qsystem/contracts';
import { AuditService } from '../../common/audit.service';
import { OutboxService } from '../../infrastructure/queue/outbox.service';
import { DEFAULT_TENANT_ID, PrismaService, type ScopeViewer } from '../../prisma/prisma.service';

function error(code: string, message: string, status: HttpStatus, details?: unknown): HttpException {
  return new HttpException(details !== undefined ? { code, message, details } : { code, message }, status);
}

function parseOrBadRequest<T>(
  schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { issues: unknown } } },
  raw: unknown,
): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw error('INVALID_INPUT', 'Dữ liệu đầu vào không hợp lệ', HttpStatus.BAD_REQUEST, result.error.issues);
  }
  return result.data;
}

const DEFAULT_WORKFLOW_DEFINITIONS: Array<{
  code: string;
  name: string;
  category: FlowCategory;
  description: string;
  allowSelfApproval: boolean;
  steps: Array<{
    name: string;
    requiredRole: Role;
    minAmountVnd?: number | null;
    allowDelegation: boolean;
  }>;
}> = [
  {
    code: 'EXPENSE_CLAIM',
    name: 'Đề nghị thanh toán chi phí',
    category: 'EXPENSE_CLAIM',
    description: 'Trưởng phòng xác nhận, Kế toán kiểm tra chứng từ; khoản từ 10.000.000 ₫ cần Giám đốc phê duyệt.',
    allowSelfApproval: false,
    steps: [
      { name: 'Trưởng phòng xác nhận', requiredRole: 'MANAGER', minAmountVnd: null, allowDelegation: true },
      { name: 'Kế toán kiểm tra chứng từ', requiredRole: 'ACCOUNTANT', minAmountVnd: null, allowDelegation: true },
      { name: 'Giám đốc duyệt hạn mức cao', requiredRole: 'DIRECTOR', minAmountVnd: 10_000_000, allowDelegation: true },
    ],
  },
  {
    code: 'ADVANCE_PAYMENT',
    name: 'Đề nghị tạm ứng',
    category: 'ADVANCE_PAYMENT',
    description: 'Đề nghị tạm ứng công tác hoặc chi phí dự án có xác nhận trưởng bộ phận và kế toán.',
    allowSelfApproval: false,
    steps: [
      { name: 'Trưởng phòng phê duyệt', requiredRole: 'MANAGER', minAmountVnd: null, allowDelegation: true },
      { name: 'Kế toán duyệt giải ngân tạm ứng', requiredRole: 'ACCOUNTANT', minAmountVnd: null, allowDelegation: true },
    ],
  },
  {
    code: 'BUSINESS_TRIP',
    name: 'Đơn đăng ký công tác',
    category: 'BUSINESS_TRIP',
    description: 'Đăng ký lịch công tác ngoài văn phòng, đồng bộ ghi nhận với phòng Nhân sự.',
    allowSelfApproval: false,
    steps: [
      { name: 'Quản lý trực tiếp duyệt', requiredRole: 'MANAGER', minAmountVnd: null, allowDelegation: true },
      { name: 'Nhân sự (HR) ghi nhận công tác', requiredRole: 'HR', minAmountVnd: null, allowDelegation: true },
    ],
  },
  {
    code: 'PROCUREMENT_REQUEST',
    name: 'Yêu cầu mua sắm vật tư / hàng hóa',
    category: 'PROCUREMENT_REQUEST',
    description: 'Bộ phận Mua hàng thẩm định nhà cung cấp; giá trị từ 5.000.000 ₫ cần Giám đốc phê duyệt.',
    allowSelfApproval: false,
    steps: [
      { name: 'Bộ phận Mua hàng thẩm định', requiredRole: 'BUYER', minAmountVnd: null, allowDelegation: true },
      { name: 'Giám đốc duyệt ngân sách mua sắm', requiredRole: 'DIRECTOR', minAmountVnd: 5_000_000, allowDelegation: false },
    ],
  },
  {
    code: 'ASSET_REQUEST',
    name: 'Đề xuất cấp phát / bảo trì tài sản',
    category: 'ASSET_REQUEST',
    description: 'Xin cấp phát mới, thay thế hoặc sửa chữa máy tính, thiết bị làm việc.',
    allowSelfApproval: false,
    steps: [
      { name: 'Quản lý tài sản kiểm tra tồn thiết bị', requiredRole: 'ASSET_MANAGER', minAmountVnd: null, allowDelegation: true },
      { name: 'Quản lý phòng ban xác nhận', requiredRole: 'MANAGER', minAmountVnd: null, allowDelegation: true },
    ],
  },
];

function serializeDefinition(
  row: Prisma.WorkflowDefinitionGetPayload<{ include: { steps: true } }>,
) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    category: row.category,
    description: row.description,
    allowSelfApproval: row.allowSelfApproval,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    steps: [...row.steps]
      .sort((a, b) => a.stepIndex - b.stepIndex)
      .map((s) => ({
        id: s.id,
        stepIndex: s.stepIndex,
        name: s.name,
        requiredRole: s.requiredRole,
        minAmountVnd: s.minAmountVnd != null ? Number(s.minAmountVnd) : null,
        allowDelegation: s.allowDelegation,
      })),
  };
}

type FullFlowRequestRow = Prisma.FlowRequestGetPayload<{
  include: {
    definition: { select: { id: true; code: true; name: true; allowSelfApproval: true } };
    requester: { select: { id: true; name: true; email: true; role: true; reportsToId: true } };
    department: { select: { id: true; name: true } };
    steps: {
      include: {
        actor: { select: { id: true; name: true; email: true; role: true } };
      };
    };
  };
}>;

interface ActiveDelegationEntry {
  fromUserId: string;
  fromRole: Role;
  moduleScope: string | null;
}

function evaluateViewerActPermission(
  viewer: ScopeViewer,
  request: FullFlowRequestRow,
  delegations: ActiveDelegationEntry[],
): { canAct: boolean; actingForUserId: string | null; canCancel: boolean } {
  const isOpen = request.status === 'PENDING' || request.status === 'IN_PROGRESS';
  const canCancel = isOpen && (request.requesterId === viewer.id || viewer.role === 'DIRECTOR');
  if (!isOpen) {
    return { canAct: false, actingForUserId: null, canCancel };
  }

  const orderedSteps = [...request.steps].sort((a, b) => a.stepIndex - b.stepIndex);
  const currentStep = orderedSteps.find(
    (s) => s.stepIndex === request.currentStepIndex && s.status === 'PENDING',
  );
  if (!currentStep) {
    return { canAct: false, actingForUserId: null, canCancel };
  }

  if (!request.definition.allowSelfApproval && request.requesterId === viewer.id) {
    return { canAct: false, actingForUserId: null, canCancel };
  }

  // Direct authority: DIRECTOR can approve any step; exact role match approves its step.
  if (viewer.role === 'DIRECTOR') {
    return { canAct: true, actingForUserId: null, canCancel };
  }

  if (viewer.role === currentStep.requiredRole) {
    if (currentStep.requiredRole === 'MANAGER') {
      const managesDept =
        Boolean(request.departmentId) &&
        viewer.managedDepartmentIds.includes(request.departmentId!);
      const directReports = request.requester.reportsToId === viewer.id;
      const noDeptAssigned = !request.departmentId && !request.requester.reportsToId;
      if (managesDept || directReports || noDeptAssigned) {
        return { canAct: true, actingForUserId: null, canCancel };
      }
    } else {
      return { canAct: true, actingForUserId: null, canCancel };
    }
  }

  // Active delegation match
  if (currentStep.allowDelegation) {
    const matching = delegations.find(
      (d) =>
        (d.fromRole === currentStep.requiredRole || d.fromRole === 'DIRECTOR') &&
        (!d.moduleScope || d.moduleScope === 'QFLOW' || d.moduleScope === request.category),
    );
    if (matching) {
      return { canAct: true, actingForUserId: matching.fromUserId, canCancel };
    }
  }

  return { canAct: false, actingForUserId: null, canCancel };
}

function serializeRequest(
  row: FullFlowRequestRow,
  viewer: ScopeViewer,
  delegations: ActiveDelegationEntry[],
) {
  const perm = evaluateViewerActPermission(viewer, row, delegations);
  return {
    id: row.id,
    code: row.code,
    definitionId: row.definitionId,
    definitionCode: row.definition.code,
    definitionName: row.definition.name,
    category: row.category,
    title: row.title,
    description: row.description,
    amountVnd: row.amountVnd != null ? Number(row.amountVnd) : null,
    dueDate: row.dueDate ? row.dueDate.toISOString() : null,
    metadata: row.metadata ?? null,
    requesterId: row.requesterId,
    requesterName: row.requester.name,
    requesterEmail: row.requester.email,
    requesterRole: row.requester.role,
    departmentId: row.departmentId,
    departmentName: row.department?.name ?? null,
    status: row.status,
    currentStepIndex: row.currentStepIndex,
    canAct: perm.canAct,
    canCancel: perm.canCancel,
    actingForUserId: perm.actingForUserId,
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    steps: [...row.steps]
      .sort((a, b) => a.stepIndex - b.stepIndex)
      .map((s) => ({
        id: s.id,
        stepIndex: s.stepIndex,
        name: s.name,
        requiredRole: s.requiredRole,
        allowDelegation: s.allowDelegation,
        status: s.status,
        actorId: s.actorId,
        actorName: s.actor?.name ?? null,
        actingForUserId: s.actingForUserId,
        comment: s.comment,
        decidedAt: s.decidedAt ? s.decidedAt.toISOString() : null,
      })),
  };
}

/**
 * QFlow / Workflow domain module:
 * - Configurable multi-step approval workflow definitions (persisted + RLS)
 * - Generic enterprise approval requests (`FlowRequest` + `FlowApprovalStep`)
 * - Approval delegations (`ApprovalDelegation`) & transactional Outbox events
 */
@Injectable()
export class WorkflowService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Optional() @Inject(OutboxService) private readonly outbox?: OutboxService,
  ) {}

  private client(viewer: ScopeViewer) {
    return this.prisma.forUser(viewer);
  }

  private tenantIdOf(viewer: ScopeViewer): string {
    return viewer.tenantId ?? DEFAULT_TENANT_ID;
  }

  /** Lazily bootstrap the 5 standard Vietnamese enterprise workflows if a tenant has none. */
  async ensureDefaultDefinitions(viewer: ScopeViewer): Promise<void> {
    const tenantId = this.tenantIdOf(viewer);
    await this.prisma.runAsUser(viewer, async (tx) => {
      const count = await tx.workflowDefinition.count({ where: { tenantId } });
      if (count > 0 || viewer.role !== 'DIRECTOR') return;

      for (const tpl of DEFAULT_WORKFLOW_DEFINITIONS) {
        await tx.workflowDefinition.upsert({
          where: { tenantId_code: { tenantId, code: tpl.code } },
          update: {},
          create: {
            tenantId,
            code: tpl.code,
            name: tpl.name,
            category: tpl.category,
            description: tpl.description,
            allowSelfApproval: tpl.allowSelfApproval,
            isActive: true,
            steps: {
              create: tpl.steps.map((s, idx) => ({
                stepIndex: idx,
                name: s.name,
                requiredRole: s.requiredRole,
                minAmountVnd: s.minAmountVnd != null ? BigInt(s.minAmountVnd) : null,
                allowDelegation: s.allowDelegation,
              })),
            },
          },
        });
      }
    });
  }

  private async loadActiveDelegationsTo(
    tx: Prisma.TransactionClient,
    viewerId: string,
  ): Promise<ActiveDelegationEntry[]> {
    const now = new Date();
    const rows = await tx.approvalDelegation.findMany({
      where: {
        toUserId: viewerId,
        startsAt: { lte: now },
        endsAt: { gte: now },
      },
      include: {
        from: { select: { role: true } },
      },
    });
    return rows.map((r) => ({
      fromUserId: r.fromUserId,
      fromRole: r.from.role,
      moduleScope: r.moduleScope,
    }));
  }

  // ---- Dynamic Workflow Definitions ----

  async listDefinitions(viewer: ScopeViewer, activeOnly = false) {
    const tenantId = this.tenantIdOf(viewer);
    await this.ensureDefaultDefinitions(viewer);

    const rows = await this.prisma.runAsUser(viewer, (tx) =>
      tx.workflowDefinition.findMany({
        where: activeOnly ? { isActive: true } : undefined,
        include: { steps: true },
        orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
      }),
    );
    return { items: rows.map(serializeDefinition) };
  }

  async createDefinition(viewer: ScopeViewer, raw: unknown) {
    if (viewer.role !== 'DIRECTOR') {
      throw error('FORBIDDEN', 'Chỉ Giám đốc mới được tạo quy trình phê duyệt', HttpStatus.FORBIDDEN);
    }
    const input = parseOrBadRequest(CreateWorkflowDefinitionSchema, raw);
    const tenantId = this.tenantIdOf(viewer);

    const created = await this.prisma.runAsUser(viewer, async (tx) => {
      const existing = await tx.workflowDefinition.findUnique({
        where: { tenantId_code: { tenantId, code: input.code } },
      });
      if (existing) {
        throw error('CONFLICT', `Mã quy trình ${input.code} đã tồn tại`, HttpStatus.CONFLICT);
      }

      const row = await tx.workflowDefinition.create({
        data: {
          tenantId,
          code: input.code,
          name: input.name,
          category: input.category,
          description: input.description ?? null,
          allowSelfApproval: input.allowSelfApproval,
          isActive: input.isActive,
          createdById: viewer.id,
          steps: {
            create: input.steps.map((s, idx) => ({
              stepIndex: idx,
              name: s.name,
              requiredRole: s.requiredRole,
              minAmountVnd: s.minAmountVnd != null ? BigInt(s.minAmountVnd) : null,
              allowDelegation: s.allowDelegation,
            })),
          },
        },
        include: { steps: true },
      });

      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'WorkflowDefinition',
        entityId: row.id,
        newData: { code: row.code, name: row.name, stepCount: input.steps.length },
      });
      return row;
    });

    return { ok: true as const, definition: serializeDefinition(created) };
  }

  async updateDefinition(viewer: ScopeViewer, id: string, raw: unknown) {
    if (viewer.role !== 'DIRECTOR') {
      throw error('FORBIDDEN', 'Chỉ Giám đốc mới được chỉnh sửa quy trình phê duyệt', HttpStatus.FORBIDDEN);
    }
    const input = parseOrBadRequest(UpdateWorkflowDefinitionSchema, raw);

    const updated = await this.prisma.runAsUser(viewer, async (tx) => {
      const existing = await tx.workflowDefinition.findUnique({ where: { id } });
      if (!existing) {
        throw error('NOT_FOUND', 'Không tìm thấy quy trình phê duyệt', HttpStatus.NOT_FOUND);
      }

      if (input.steps) {
        await tx.workflowDefinitionStep.deleteMany({ where: { definitionId: id } });
      }

      const row = await tx.workflowDefinition.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.category !== undefined ? { category: input.category } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.allowSelfApproval !== undefined ? { allowSelfApproval: input.allowSelfApproval } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          ...(input.steps
            ? {
                steps: {
                  create: input.steps.map((s, idx) => ({
                    stepIndex: idx,
                    name: s.name,
                    requiredRole: s.requiredRole,
                    minAmountVnd: s.minAmountVnd != null ? BigInt(s.minAmountVnd) : null,
                    allowDelegation: s.allowDelegation,
                  })),
                },
              }
            : {}),
        },
        include: { steps: true },
      });

      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'UPDATE',
        entity: 'WorkflowDefinition',
        entityId: row.id,
        newData: { name: row.name, isActive: row.isActive, stepCount: row.steps.length },
      });
      return row;
    });

    return { ok: true as const, definition: serializeDefinition(updated) };
  }

  async deleteDefinition(viewer: ScopeViewer, id: string) {
    if (viewer.role !== 'DIRECTOR') {
      throw error('FORBIDDEN', 'Chỉ Giám đốc mới được xóa hoặc vô hiệu hóa quy trình', HttpStatus.FORBIDDEN);
    }

    const result = await this.prisma.runAsUser(viewer, async (tx) => {
      const existing = await tx.workflowDefinition.findUnique({
        where: { id },
        include: { _count: { select: { requests: true } } },
      });
      if (!existing) {
        throw error('NOT_FOUND', 'Không tìm thấy quy trình phê duyệt', HttpStatus.NOT_FOUND);
      }

      if (existing._count.requests > 0) {
        await tx.workflowDefinition.update({
          where: { id },
          data: { isActive: false },
        });
        await this.audit.writeAuditInTx(tx, {
          actorId: viewer.id,
          action: 'DEACTIVATE',
          entity: 'WorkflowDefinition',
          entityId: id,
          oldData: { code: existing.code, isActive: existing.isActive },
        });
        return { ok: true as const, deactivated: true };
      }

      await tx.workflowDefinition.delete({ where: { id } });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'DELETE',
        entity: 'WorkflowDefinition',
        entityId: id,
        oldData: { code: existing.code, name: existing.name },
      });
      return { ok: true as const, deactivated: false };
    });

    return result;
  }

  // ---- Flow Requests (Portal & Multi-Step Approval) ----

  async listRequests(
    viewer: ScopeViewer,
    query?: {
      scope?: 'mine' | 'pending_approval' | 'all';
      status?: FlowRequestStatus;
      category?: FlowCategory;
      q?: string;
    },
  ) {
    const scope = query?.scope ?? 'all';
    const q = query?.q?.trim();

    const { rows, delegations } = await this.prisma.runAsUser(viewer, async (tx) => {
      const activeDelegations = await this.loadActiveDelegationsTo(tx, viewer.id);
      const where: Prisma.FlowRequestWhereInput = {};
      if (scope === 'mine') {
        where.requesterId = viewer.id;
      } else if (scope === 'pending_approval') {
        where.status = { in: ['PENDING', 'IN_PROGRESS'] };
      }
      if (query?.status) {
        where.status = query.status;
      }
      if (query?.category) {
        where.category = query.category;
      }
      if (q) {
        where.OR = [
          { code: { contains: q, mode: 'insensitive' } },
          { title: { contains: q, mode: 'insensitive' } },
          { requester: { name: { contains: q, mode: 'insensitive' } } },
        ];
      }

      const found = await tx.flowRequest.findMany({
        where,
        include: {
          definition: { select: { id: true, code: true, name: true, allowSelfApproval: true } },
          requester: { select: { id: true, name: true, email: true, role: true, reportsToId: true } },
          department: { select: { id: true, name: true } },
          steps: {
            include: {
              actor: { select: { id: true, name: true, email: true, role: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });

      return { rows: found, delegations: activeDelegations };
    });

    let serialized = rows.map((row) => serializeRequest(row, viewer, delegations));
    if (scope === 'pending_approval') {
      serialized = serialized.filter((item) => item.canAct);
    }

    return { items: serialized };
  }

  async getRequest(viewer: ScopeViewer, id: string) {
    const { row, delegations } = await this.prisma.runAsUser(viewer, async (tx) => {
      const activeDelegations = await this.loadActiveDelegationsTo(tx, viewer.id);
      const found = await tx.flowRequest.findUnique({
        where: { id },
        include: {
          definition: { select: { id: true, code: true, name: true, allowSelfApproval: true } },
          requester: { select: { id: true, name: true, email: true, role: true, reportsToId: true } },
          department: { select: { id: true, name: true } },
          steps: {
            include: {
              actor: { select: { id: true, name: true, email: true, role: true } },
            },
          },
        },
      });
      return { row: found, delegations: activeDelegations };
    });

    if (!row) {
      throw error('NOT_FOUND', 'Không tìm thấy đơn từ hoặc bạn không có quyền xem', HttpStatus.NOT_FOUND);
    }

    return { request: serializeRequest(row, viewer, delegations) };
  }

  async createRequest(viewer: ScopeViewer, raw: unknown) {
    const input = parseOrBadRequest(CreateFlowRequestSchema, raw);
    const tenantId = this.tenantIdOf(viewer);
    await this.ensureDefaultDefinitions(viewer);

    const { created, delegations } = await this.prisma.runAsUser(viewer, async (tx) => {
      const definition = await tx.workflowDefinition.findUnique({
        where: { id: input.definitionId },
        include: { steps: true },
      });
      if (!definition || !definition.isActive) {
        throw error('NOT_FOUND', 'Quy trình phê duyệt không tồn tại hoặc đã ngừng áp dụng', HttpStatus.NOT_FOUND);
      }

      const orderedSteps = [...definition.steps].sort((a, b) => a.stepIndex - b.stepIndex);
      if (orderedSteps.length === 0) {
        throw error('INVALID_INPUT', 'Quy trình chưa có bước phê duyệt nào', HttpStatus.BAD_REQUEST);
      }

      const amount = input.amountVnd ?? null;
      const applicable = orderedSteps.filter(
        (s) => s.minAmountVnd == null || (amount != null && BigInt(amount) >= s.minAmountVnd),
      );
      const activeSteps = applicable.length > 0 ? applicable : [orderedSteps[0]];

      const now = new Date();
      const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
      const suffix = String(Math.floor(1000 + Math.random() * 9000));
      const code = `FLW-${ym}-${suffix}`;

      const dueDate = input.dueDate
        ? new Date(input.dueDate.length === 10 ? `${input.dueDate}T00:00:00.000Z` : input.dueDate)
        : null;

      const row = await tx.flowRequest.create({
        data: {
          tenantId,
          code,
          definitionId: definition.id,
          category: definition.category,
          title: input.title,
          description: input.description ?? null,
          amountVnd: amount != null ? BigInt(amount) : null,
          dueDate,
          metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
          requesterId: viewer.id,
          departmentId: viewer.departmentId ?? null,
          status: 'PENDING',
          currentStepIndex: 0,
          steps: {
            create: activeSteps.map((s, idx) => ({
              tenantId,
              stepIndex: idx,
              name: s.name,
              requiredRole: s.requiredRole,
              allowDelegation: s.allowDelegation,
              status: 'PENDING',
            })),
          },
        },
        include: {
          definition: { select: { id: true, code: true, name: true, allowSelfApproval: true } },
          requester: { select: { id: true, name: true, email: true, role: true, reportsToId: true } },
          department: { select: { id: true, name: true } },
          steps: {
            include: {
              actor: { select: { id: true, name: true, email: true, role: true } },
            },
          },
        },
      });

      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'FlowRequest',
        entityId: row.id,
        newData: {
          code: row.code,
          definitionCode: definition.code,
          category: row.category,
          amountVnd: amount,
          steps: activeSteps.length,
        },
      });

      if (this.outbox) {
        await this.outbox.publishInTx(tx, 'FlowRequestCreated.v1', {
          aggregateType: 'FlowRequest',
          aggregateId: row.id,
          actorId: viewer.id,
          payload: {
            requestId: row.id,
            code: row.code,
            category: row.category,
            title: row.title,
            requesterId: viewer.id,
            amountVnd: amount,
          },
        });
      }

      const activeDelegations = await this.loadActiveDelegationsTo(tx, viewer.id);
      return { created: row, delegations: activeDelegations };
    });

    return { ok: true as const, request: serializeRequest(created, viewer, delegations) };
  }

  async decideRequest(viewer: ScopeViewer, id: string, raw: unknown) {
    const input = parseOrBadRequest(DecideFlowRequestSchema, raw);

    const { updated, delegations } = await this.prisma.runAsUser(viewer, async (tx) => {
      const existing = await tx.flowRequest.findUnique({
        where: { id },
        include: {
          definition: { select: { id: true, code: true, name: true, allowSelfApproval: true } },
          requester: { select: { id: true, name: true, email: true, role: true, reportsToId: true } },
          department: { select: { id: true, name: true } },
          steps: {
            include: {
              actor: { select: { id: true, name: true, email: true, role: true } },
            },
          },
        },
      });
      if (!existing) {
        throw error('NOT_FOUND', 'Không tìm thấy đơn từ', HttpStatus.NOT_FOUND);
      }

      const activeDelegations = await this.loadActiveDelegationsTo(tx, viewer.id);
      const perm = evaluateViewerActPermission(viewer, existing, activeDelegations);
      const now = new Date();

      if (input.action === 'CANCEL') {
        if (!perm.canCancel) {
          throw error('FORBIDDEN', 'Bạn không có quyền hủy đơn này', HttpStatus.FORBIDDEN);
        }
        const cancelled = await tx.flowRequest.update({
          where: { id },
          data: { status: 'CANCELLED', decidedAt: now },
          include: {
            definition: { select: { id: true, code: true, name: true, allowSelfApproval: true } },
            requester: { select: { id: true, name: true, email: true, role: true, reportsToId: true } },
            department: { select: { id: true, name: true } },
            steps: {
              include: {
                actor: { select: { id: true, name: true, email: true, role: true } },
              },
            },
          },
        });

        await this.audit.writeAuditInTx(tx, {
          actorId: viewer.id,
          action: 'CANCEL',
          entity: 'FlowRequest',
          entityId: id,
          newData: { status: 'CANCELLED', comment: input.comment ?? null },
        });
        if (this.outbox) {
          await this.outbox.publishInTx(tx, 'FlowRequestDecided.v1', {
            aggregateType: 'FlowRequest',
            aggregateId: id,
            actorId: viewer.id,
            payload: {
              requestId: id,
              code: existing.code,
              category: existing.category,
              requesterId: existing.requesterId,
              actorId: viewer.id,
              action: 'CANCEL',
              status: 'CANCELLED',
              amountVnd: existing.amountVnd != null ? Number(existing.amountVnd) : null,
            },
          });
        }
        return { updated: cancelled, delegations: activeDelegations };
      }

      // APPROVE / REJECT
      if (!perm.canAct) {
        throw error(
          'FORBIDDEN',
          'Bạn không có thẩm quyền phê duyệt bước hiện tại (hoặc không được tự duyệt đơn của chính mình)',
          HttpStatus.FORBIDDEN,
        );
      }

      const orderedSteps = [...existing.steps].sort((a, b) => a.stepIndex - b.stepIndex);
      const currentStep = orderedSteps.find(
        (s) => s.stepIndex === existing.currentStepIndex && s.status === 'PENDING',
      );
      if (!currentStep) {
        throw error('CONFLICT', 'Đơn từ đã được xử lý ở bước này', HttpStatus.CONFLICT);
      }

      await tx.flowApprovalStep.update({
        where: { id: currentStep.id },
        data: {
          status: input.action === 'APPROVE' ? 'APPROVED' : 'REJECTED',
          actorId: viewer.id,
          actingForUserId: perm.actingForUserId,
          comment: input.comment ?? null,
          decidedAt: now,
        },
      });

      const nextStep = orderedSteps.find(
        (s) => s.stepIndex > currentStep.stepIndex && s.status === 'PENDING',
      );

      let nextStatus: 'IN_PROGRESS' | 'APPROVED' | 'REJECTED';
      let nextIndex = existing.currentStepIndex;
      let decidedAt: Date | null = null;

      if (input.action === 'REJECT') {
        nextStatus = 'REJECTED';
        decidedAt = now;
      } else if (nextStep) {
        nextStatus = 'IN_PROGRESS';
        nextIndex = nextStep.stepIndex;
      } else {
        nextStatus = 'APPROVED';
        decidedAt = now;
      }

      const refreshed = await tx.flowRequest.update({
        where: { id },
        data: {
          status: nextStatus,
          currentStepIndex: nextIndex,
          ...(decidedAt ? { decidedAt } : {}),
        },
        include: {
          definition: { select: { id: true, code: true, name: true, allowSelfApproval: true } },
          requester: { select: { id: true, name: true, email: true, role: true, reportsToId: true } },
          department: { select: { id: true, name: true } },
          steps: {
            include: {
              actor: { select: { id: true, name: true, email: true, role: true } },
            },
          },
        },
      });

      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: input.action,
        entity: 'FlowRequest',
        entityId: id,
        newData: {
          stepIndex: currentStep.stepIndex,
          stepName: currentStep.name,
          actingForUserId: perm.actingForUserId,
          status: nextStatus,
          comment: input.comment ?? null,
        },
      });

      if (this.outbox) {
        await this.outbox.publishInTx(tx, 'FlowRequestDecided.v1', {
          aggregateType: 'FlowRequest',
          aggregateId: id,
          actorId: viewer.id,
          payload: {
            requestId: id,
            code: existing.code,
            category: existing.category,
            requesterId: existing.requesterId,
            actorId: viewer.id,
            action: input.action,
            status: nextStatus,
            amountVnd: existing.amountVnd != null ? Number(existing.amountVnd) : null,
          },
        });
      }

      return { updated: refreshed, delegations: activeDelegations };
    });

    return { ok: true as const, request: serializeRequest(updated, viewer, delegations) };
  }

  // ---- Approval Delegations (Preserved & 9-role aware) ----

  async listDelegations(viewer: ScopeViewer) {
    return this.client(viewer).approvalDelegation.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        from: { select: { id: true, name: true, email: true, role: true } },
        to: { select: { id: true, name: true, email: true, role: true } },
      },
    });
  }

  async createDelegation(viewer: ScopeViewer, raw: unknown) {
    if (viewer.role === 'EMPLOYEE') {
      throw error('FORBIDDEN', 'Nhân viên không có quyền tạo ủy quyền phê duyệt', HttpStatus.FORBIDDEN);
    }
    const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const toUserId = typeof payload.toUserId === 'string' ? payload.toUserId.trim() : '';
    const startsAtRaw = typeof payload.startsAt === 'string' ? payload.startsAt : '';
    const endsAtRaw = typeof payload.endsAt === 'string' ? payload.endsAt : '';
    const moduleScope =
      typeof payload.moduleScope === 'string' && payload.moduleScope.trim()
        ? payload.moduleScope.trim()
        : null;

    if (!toUserId || Number.isNaN(Date.parse(startsAtRaw)) || Number.isNaN(Date.parse(endsAtRaw))) {
      throw error('INVALID_INPUT', 'toUserId, startsAt, and endsAt are required', HttpStatus.BAD_REQUEST);
    }
    const startsAt = new Date(startsAtRaw);
    const endsAt = new Date(endsAtRaw);
    if (endsAt <= startsAt) {
      throw error('INVALID_INPUT', 'endsAt must be after startsAt', HttpStatus.BAD_REQUEST);
    }
    if (toUserId === viewer.id) {
      throw error('INVALID_INPUT', 'Cannot delegate approvals to yourself', HttpStatus.BAD_REQUEST);
    }

    const created = await this.prisma.runAsUser(viewer, async (tx) => {
      const row = await tx.approvalDelegation.create({
        data: {
          fromUserId: viewer.id,
          toUserId,
          startsAt,
          endsAt,
          moduleScope,
          tenantId: this.tenantIdOf(viewer),
        },
        include: {
          from: { select: { id: true, name: true, email: true, role: true } },
          to: { select: { id: true, name: true, email: true, role: true } },
        },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'ApprovalDelegation',
        entityId: row.id,
        newData: { toUserId, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), moduleScope },
      });
      return row;
    });
    return { ok: true as const, delegation: created };
  }

  async deleteDelegation(viewer: ScopeViewer, id: string) {
    const existing = await this.client(viewer).approvalDelegation.findUnique({ where: { id } });
    if (!existing) {
      throw error('NOT_FOUND', 'Approval delegation not found', HttpStatus.NOT_FOUND);
    }
    if (viewer.role !== 'DIRECTOR' && existing.fromUserId !== viewer.id) {
      throw error('FORBIDDEN', 'Only the delegator or DIRECTOR may revoke this delegation', HttpStatus.FORBIDDEN);
    }
    await this.prisma.runAsUser(viewer, async (tx) => {
      await tx.approvalDelegation.delete({ where: { id } });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'DELETE',
        entity: 'ApprovalDelegation',
        entityId: id,
        oldData: { fromUserId: existing.fromUserId, toUserId: existing.toUserId },
      });
    });
    return { ok: true as const };
  }

  async hasActiveDelegation(fromUserId: string, toUserId: string, moduleScope?: string, now = new Date()): Promise<boolean> {
    const row = await this.prisma.approvalDelegation.findFirst({
      where: {
        fromUserId,
        toUserId,
        startsAt: { lte: now },
        endsAt: { gte: now },
        ...(moduleScope ? { OR: [{ moduleScope: null }, { moduleScope }] } : {}),
      },
      select: { id: true },
    });
    return Boolean(row);
  }
}
