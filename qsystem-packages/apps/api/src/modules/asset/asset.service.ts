import { HttpException, HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import type { AssetStatus } from '@prisma/client';
import {
  AssignAssetSchema,
  CreateAssetMaintenanceSchema,
  CreateAssetSchema,
  ReturnAssetSchema,
  RunMonthlyDepreciationSchema,
} from '@qsystem/contracts';
import { AuditService } from '../../common/audit.service';
import { OutboxService } from '../../infrastructure/queue/outbox.service';
import { DEFAULT_TENANT_ID, PrismaService, type ScopeViewer } from '../../prisma/prisma.service';

const ASSET_MANAGER_ROLES = new Set(['DIRECTOR', 'MANAGER', 'ASSET_MANAGER']);
const ASSET_READ_ALL_ROLES = new Set(['DIRECTOR', 'MANAGER', 'ASSET_MANAGER', 'ACCOUNTANT']);
const ASSET_DEPRECIATION_ROLES = new Set(['DIRECTOR', 'ASSET_MANAGER', 'ACCOUNTANT']);

function error(code: string, message: string, status: HttpStatus, details?: unknown): HttpException {
  return new HttpException(details !== undefined ? { code, message, details } : { code, message }, status);
}

function parseOrBadRequest<T>(
  schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { issues: unknown } } },
  raw: unknown,
): T {
  const res = schema.safeParse(raw);
  if (!res.success) {
    throw error('VALIDATION_ERROR', 'Dữ liệu đầu vào không hợp lệ', HttpStatus.BAD_REQUEST, res.error.issues);
  }
  return res.data;
}

function generateCode(prefix: string): string {
  const ts = Date.now().toString(36).toUpperCase().slice(-5);
  const rnd = Math.random().toString(36).toUpperCase().slice(2, 5);
  return `${prefix}-${ts}${rnd}`;
}

export function computeStraightLineMonthlyVnd(
  purchaseCostVnd: number,
  salvageValueVnd: number,
  usefulLifeMonths: number,
): number {
  const depreciable = Math.max(0, purchaseCostVnd - salvageValueVnd);
  const months = Math.max(1, usefulLifeMonths);
  return Math.round(depreciable / months);
}

@Injectable()
export class AssetService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Optional() @Inject(OutboxService) private readonly outbox?: OutboxService,
  ) {}

  private tenantIdOf(viewer: ScopeViewer): string {
    return viewer.tenantId ?? DEFAULT_TENANT_ID;
  }

  private assertAssetWriteRole(viewer: ScopeViewer) {
    if (!ASSET_MANAGER_ROLES.has(viewer.role)) {
      throw error(
        'FORBIDDEN',
        'Chỉ Giám đốc, Quản lý hoặc Quản lý tài sản mới có quyền thao tác tài sản.',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  private assertDepreciationRole(viewer: ScopeViewer) {
    if (!ASSET_DEPRECIATION_ROLES.has(viewer.role)) {
      throw error(
        'FORBIDDEN',
        'Chỉ Giám đốc, Kế toán hoặc Quản lý tài sản mới được chạy khấu hao hàng tháng.',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  private serializeAsset(a: {
    id: string;
    code: string;
    name: string;
    category: string;
    serialNumber: string | null;
    status: AssetStatus;
    purchaseDate: Date;
    purchaseCostVnd: bigint;
    salvageValueVnd: bigint;
    usefulLifeMonths: number;
    accumulatedDepreciationVnd: bigint;
    lastDepreciationMonth: string | null;
    assignedUserId: string | null;
    assignedUserName: string | null;
    assignedDepartmentName: string | null;
    location: string | null;
    flowRequestId: string | null;
    purchaseOrderId: string | null;
    notes: string | null;
    createdAt: Date;
    assignments?: Array<{
      id: string;
      assigneeUserId: string | null;
      assigneeName: string;
      departmentName: string | null;
      assignedAt: Date;
      returnedAt: Date | null;
      conditionNote: string | null;
    }>;
    maintenanceLogs?: Array<{
      id: string;
      title: string;
      vendorName: string | null;
      costVnd: bigint;
      maintenanceDate: Date;
      status: string;
      notes: string | null;
    }>;
  }) {
    const purchaseCostVnd = Number(a.purchaseCostVnd);
    const salvageValueVnd = Number(a.salvageValueVnd);
    const accumulatedDepreciationVnd = Number(a.accumulatedDepreciationVnd);
    const monthlyDepreciationVnd = computeStraightLineMonthlyVnd(
      purchaseCostVnd,
      salvageValueVnd,
      a.usefulLifeMonths,
    );
    const netBookValueVnd = Math.max(salvageValueVnd, purchaseCostVnd - accumulatedDepreciationVnd);

    return {
      id: a.id,
      code: a.code,
      name: a.name,
      category: a.category,
      serialNumber: a.serialNumber,
      status: a.status,
      purchaseDate: a.purchaseDate.toISOString().slice(0, 10),
      purchaseCostVnd,
      salvageValueVnd,
      usefulLifeMonths: a.usefulLifeMonths,
      monthlyDepreciationVnd,
      accumulatedDepreciationVnd,
      netBookValueVnd,
      lastDepreciationMonth: a.lastDepreciationMonth,
      assignedUserId: a.assignedUserId,
      assignedUserName: a.assignedUserName,
      assignedDepartmentName: a.assignedDepartmentName,
      location: a.location,
      flowRequestId: a.flowRequestId,
      purchaseOrderId: a.purchaseOrderId,
      notes: a.notes,
      assignments: (a.assignments ?? []).map((asg) => ({
        id: asg.id,
        assigneeUserId: asg.assigneeUserId,
        assigneeName: asg.assigneeName,
        departmentName: asg.departmentName,
        assignedAt: asg.assignedAt.toISOString(),
        returnedAt: asg.returnedAt?.toISOString() ?? null,
        conditionNote: asg.conditionNote,
      })),
      maintenanceLogs: (a.maintenanceLogs ?? []).map((log) => ({
        id: log.id,
        title: log.title,
        vendorName: log.vendorName,
        costVnd: Number(log.costVnd),
        maintenanceDate: log.maintenanceDate.toISOString().slice(0, 10),
        status: log.status,
        notes: log.notes,
      })),
      createdAt: a.createdAt.toISOString(),
    };
  }

  async listAssets(viewer: ScopeViewer, q?: string, status?: AssetStatus) {
    const trimmed = q?.trim();
    const canReadAll = ASSET_READ_ALL_ROLES.has(viewer.role);
    const rows = await this.prisma.runAsUser(viewer, (tx) =>
      tx.asset.findMany({
        where: {
          ...(!canReadAll ? { assignedUserId: viewer.id } : {}),
          ...(status ? { status } : {}),
          ...(trimmed
            ? {
                OR: [
                  { code: { contains: trimmed, mode: 'insensitive' } },
                  { name: { contains: trimmed, mode: 'insensitive' } },
                  { serialNumber: { contains: trimmed, mode: 'insensitive' } },
                  { assignedUserName: { contains: trimmed, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        include: {
          assignments: { orderBy: { assignedAt: 'desc' }, take: 5 },
          maintenanceLogs: { orderBy: { maintenanceDate: 'desc' }, take: 5 },
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
    );

    const items = rows.map((a) => this.serializeAsset(a));
    const totalCostVnd = items.reduce((s, x) => s + x.purchaseCostVnd, 0);
    const totalAccumulatedDepreciationVnd = items.reduce((s, x) => s + x.accumulatedDepreciationVnd, 0);
    const totalNetBookValueVnd = items.reduce((s, x) => s + x.netBookValueVnd, 0);

    return {
      items,
      summary: {
        totalCount: items.length,
        assignedCount: items.filter((x) => x.status === 'ASSIGNED').length,
        availableCount: items.filter((x) => x.status === 'AVAILABLE').length,
        maintenanceCount: items.filter((x) => x.status === 'MAINTENANCE').length,
        totalCostVnd,
        totalAccumulatedDepreciationVnd,
        totalNetBookValueVnd,
      },
    };
  }

  async listLinkableSources(viewer: ScopeViewer) {
    this.assertAssetWriteRole(viewer);
    return this.prisma.runAsUser(viewer, async (tx) => {
      const flowRequests = await tx.flowRequest.findMany({
        where: {
          status: 'APPROVED',
          definition: { category: 'ASSET_REQUEST' },
        },
        include: {
          requester: { select: { id: true, name: true, department: { select: { name: true } } } },
        },
        orderBy: { updatedAt: 'desc' },
        take: 30,
      });

      return {
        flowRequests: flowRequests.map((r) => ({
          id: r.id,
          code: r.code,
          title: r.title,
          amountVnd: r.amountVnd ? Number(r.amountVnd) : 0,
          requesterId: r.requesterId,
          requesterName: r.requester.name,
          departmentName: r.requester.department?.name ?? null,
          updatedAt: r.updatedAt.toISOString(),
        })),
      };
    });
  }

  async createAsset(viewer: ScopeViewer, raw: unknown) {
    this.assertAssetWriteRole(viewer);
    const input = parseOrBadRequest(CreateAssetSchema, raw);
    const tenantId = this.tenantIdOf(viewer);

    if (input.salvageValueVnd > input.purchaseCostVnd) {
      throw error(
        'VALIDATION_ERROR',
        'Giá trị thu hồi ước tính không được lớn hơn nguyên giá tài sản.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const created = await this.prisma.runAsUser(viewer, async (tx) => {
      const row = await tx.asset.create({
        data: {
          tenantId,
          code: input.code?.trim().toUpperCase() || generateCode('TS'),
          name: input.name,
          category: input.category,
          serialNumber: input.serialNumber ?? null,
          status: 'AVAILABLE',
          purchaseDate: new Date(`${input.purchaseDate}T00:00:00.000Z`),
          purchaseCostVnd: BigInt(input.purchaseCostVnd),
          salvageValueVnd: BigInt(input.salvageValueVnd),
          usefulLifeMonths: input.usefulLifeMonths,
          location: input.location ?? null,
          flowRequestId: input.flowRequestId ?? null,
          purchaseOrderId: input.purchaseOrderId ?? null,
          notes: input.notes ?? null,
        },
        include: { assignments: true, maintenanceLogs: true },
      });

      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'Asset',
        entityId: row.id,
        newData: {
          code: row.code,
          name: row.name,
          purchaseCostVnd: input.purchaseCostVnd,
          usefulLifeMonths: input.usefulLifeMonths,
        },
      });

      return row;
    });

    return { ok: true as const, asset: this.serializeAsset(created) };
  }

  async assignAsset(viewer: ScopeViewer, assetId: string, raw: unknown) {
    this.assertAssetWriteRole(viewer);
    const input = parseOrBadRequest(AssignAssetSchema, raw);
    const tenantId = this.tenantIdOf(viewer);

    const updated = await this.prisma.runAsUser(viewer, async (tx) => {
      const asset = await tx.asset.findUnique({ where: { id: assetId } });
      if (!asset) throw error('NOT_FOUND', 'Không tìm thấy tài sản.', HttpStatus.NOT_FOUND);
      if (asset.status === 'RETIRED') {
        throw error('CONFLICT', 'Không thể cấp phát tài sản đã thanh lý.', HttpStatus.CONFLICT);
      }

      const now = new Date();
      await tx.assetAssignment.updateMany({
        where: { assetId, returnedAt: null },
        data: { returnedAt: now },
      });

      await tx.assetAssignment.create({
        data: {
          tenantId,
          assetId,
          assigneeUserId: input.assigneeUserId ?? null,
          assigneeName: input.assigneeName,
          departmentName: input.departmentName ?? null,
          assignedAt: now,
          conditionNote: input.conditionNote ?? null,
          assignedById: viewer.id,
        },
      });

      const next = await tx.asset.update({
        where: { id: assetId },
        data: {
          status: 'ASSIGNED',
          assignedUserId: input.assigneeUserId ?? null,
          assignedUserName: input.assigneeName,
          assignedDepartmentName: input.departmentName ?? null,
          ...(input.location ? { location: input.location } : {}),
        },
        include: {
          assignments: { orderBy: { assignedAt: 'desc' }, take: 5 },
          maintenanceLogs: { orderBy: { maintenanceDate: 'desc' }, take: 5 },
        },
      });

      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'ASSIGN',
        entity: 'Asset',
        entityId: assetId,
        newData: { code: asset.code, assigneeName: input.assigneeName, departmentName: input.departmentName },
      });

      if (this.outbox) {
        await this.outbox.publishInTx(tx, 'AssetAssigned.v1', {
          aggregateType: 'Asset',
          aggregateId: asset.id,
          actorId: viewer.id,
          payload: {
            assetId: asset.id,
            code: asset.code,
            name: asset.name,
            assigneeUserId: input.assigneeUserId ?? null,
            assigneeName: input.assigneeName,
            actorId: viewer.id,
          },
        });
      }

      return next;
    });

    return { ok: true as const, asset: this.serializeAsset(updated) };
  }

  async returnAsset(viewer: ScopeViewer, assetId: string, raw: unknown) {
    this.assertAssetWriteRole(viewer);
    const input = parseOrBadRequest(ReturnAssetSchema, raw ?? {});

    const updated = await this.prisma.runAsUser(viewer, async (tx) => {
      const asset = await tx.asset.findUnique({ where: { id: assetId } });
      if (!asset) throw error('NOT_FOUND', 'Không tìm thấy tài sản.', HttpStatus.NOT_FOUND);

      const now = new Date();
      await tx.assetAssignment.updateMany({
        where: { assetId, returnedAt: null },
        data: {
          returnedAt: now,
          ...(input.conditionNote ? { conditionNote: input.conditionNote } : {}),
        },
      });

      const next = await tx.asset.update({
        where: { id: assetId },
        data: {
          status: 'AVAILABLE',
          assignedUserId: null,
          assignedUserName: null,
          assignedDepartmentName: null,
          ...(input.location ? { location: input.location } : {}),
        },
        include: {
          assignments: { orderBy: { assignedAt: 'desc' }, take: 5 },
          maintenanceLogs: { orderBy: { maintenanceDate: 'desc' }, take: 5 },
        },
      });

      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'RETURN',
        entity: 'Asset',
        entityId: assetId,
        newData: { code: asset.code, conditionNote: input.conditionNote ?? null },
      });

      return next;
    });

    return { ok: true as const, asset: this.serializeAsset(updated) };
  }

  async addMaintenanceLog(viewer: ScopeViewer, assetId: string, raw: unknown) {
    this.assertAssetWriteRole(viewer);
    const input = parseOrBadRequest(CreateAssetMaintenanceSchema, raw);
    const tenantId = this.tenantIdOf(viewer);

    const updated = await this.prisma.runAsUser(viewer, async (tx) => {
      const asset = await tx.asset.findUnique({ where: { id: assetId } });
      if (!asset) throw error('NOT_FOUND', 'Không tìm thấy tài sản.', HttpStatus.NOT_FOUND);

      await tx.assetMaintenanceLog.create({
        data: {
          tenantId,
          assetId,
          title: input.title,
          vendorName: input.vendorName ?? null,
          costVnd: BigInt(input.costVnd),
          maintenanceDate: new Date(`${input.maintenanceDate}T00:00:00.000Z`),
          status: input.status,
          notes: input.notes ?? null,
          actorId: viewer.id,
        },
      });

      const nextStatus: AssetStatus =
        input.status === 'IN_PROGRESS'
          ? 'MAINTENANCE'
          : asset.status === 'MAINTENANCE'
            ? asset.assignedUserName
              ? 'ASSIGNED'
              : 'AVAILABLE'
            : asset.status;

      const next = await tx.asset.update({
        where: { id: assetId },
        data: { status: nextStatus },
        include: {
          assignments: { orderBy: { assignedAt: 'desc' }, take: 5 },
          maintenanceLogs: { orderBy: { maintenanceDate: 'desc' }, take: 5 },
        },
      });

      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'MAINTENANCE',
        entity: 'Asset',
        entityId: assetId,
        newData: { code: asset.code, title: input.title, costVnd: input.costVnd, status: input.status },
      });

      return next;
    });

    return { ok: true as const, asset: this.serializeAsset(updated) };
  }

  /** Run straight-line monthly depreciation across active tenant assets (idempotent per YYYY-MM) */
  async runMonthlyDepreciation(viewer: ScopeViewer, raw: unknown) {
    this.assertDepreciationRole(viewer);
    const input = parseOrBadRequest(RunMonthlyDepreciationSchema, raw);

    const summary = await this.prisma.runAsUser(viewer, async (tx) => {
      const assets = await tx.asset.findMany({
        where: { status: { not: 'RETIRED' } },
      });

      let processedCount = 0;
      let totalDepreciatedVnd = 0;

      for (const asset of assets) {
        if (asset.lastDepreciationMonth === input.month) continue;
        const cost = Number(asset.purchaseCostVnd);
        const salvage = Number(asset.salvageValueVnd);
        const maxDepreciable = Math.max(0, cost - salvage);
        const currentAcc = Number(asset.accumulatedDepreciationVnd);
        if (currentAcc >= maxDepreciable) continue;

        const monthly = computeStraightLineMonthlyVnd(cost, salvage, asset.usefulLifeMonths);
        const delta = Math.min(monthly, maxDepreciable - currentAcc);
        if (delta <= 0) continue;

        await tx.asset.update({
          where: { id: asset.id },
          data: {
            accumulatedDepreciationVnd: BigInt(currentAcc + delta),
            lastDepreciationMonth: input.month,
          },
        });

        processedCount += 1;
        totalDepreciatedVnd += delta;
      }

      if (processedCount > 0) {
        await this.audit.writeAuditInTx(tx, {
          actorId: viewer.id,
          action: 'RUN_DEPRECIATION',
          entity: 'Asset',
          entityId: input.month,
          newData: { month: input.month, processedCount, totalDepreciatedVnd },
        });
      }

      return { month: input.month, processedCount, totalDepreciatedVnd };
    });

    return { ok: true as const, ...summary };
  }
}
