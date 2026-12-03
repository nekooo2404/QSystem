import { HttpException, HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import type { Prisma, PurchaseOrderStatus, StockMovementType } from '@prisma/client';
import {
  CreateProductCatalogItemSchema,
  CreatePurchaseOrderSchema,
  CreatePurchaseRequestSchema,
  PurchaseLineItemSchema,
  CreateStockMovementSchema,
  CreateSupplierSchema,
  CreateWarehouseSchema,
  IssueSalesOrderStockSchema,
  type PurchaseLineItemInput,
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
  const res = schema.safeParse(raw);
  if (!res.success) {
    throw error('INVALID_INPUT', 'Dữ liệu đầu vào không hợp lệ', HttpStatus.BAD_REQUEST, res.error.issues);
  }
  return res.data;
}

function generateCode(prefix: string): string {
  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const suffix = String(Math.floor(1000 + Math.random() * 9000));
  return `${prefix}-${ym}-${suffix}`;
}

function parseOptionalDate(raw: string | null | undefined): Date | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  const d = new Date(trimmed.length === 10 ? `${trimmed}T00:00:00.000Z` : trimmed);
  return Number.isNaN(d.getTime()) ? null : d;
}

@Injectable()
export class SupplyService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Optional() @Inject(OutboxService) private readonly outbox?: OutboxService,
  ) {}

  private tenantIdOf(viewer: ScopeViewer): string {
    return viewer.tenantId ?? DEFAULT_TENANT_ID;
  }

  private assertSupplyReadRole(viewer: ScopeViewer) {
    if (
      viewer.role !== 'DIRECTOR' &&
      viewer.role !== 'MANAGER' &&
      viewer.role !== 'WAREHOUSE' &&
      viewer.role !== 'BUYER' &&
      viewer.role !== 'ACCOUNTANT'
    ) {
      throw error('FORBIDDEN', 'Bạn không có quyền truy cập phân hệ Kho & Mua hàng', HttpStatus.FORBIDDEN);
    }
  }

  private assertWarehouseWriteRole(viewer: ScopeViewer) {
    if (viewer.role !== 'DIRECTOR' && viewer.role !== 'MANAGER' && viewer.role !== 'WAREHOUSE') {
      throw error('FORBIDDEN', 'Chỉ Thủ kho, Quản lý hoặc Giám đốc được thao tác xuất/nhập kho', HttpStatus.FORBIDDEN);
    }
  }

  private assertBuyerWriteRole(viewer: ScopeViewer) {
    if (viewer.role !== 'DIRECTOR' && viewer.role !== 'MANAGER' && viewer.role !== 'BUYER') {
      throw error('FORBIDDEN', 'Chỉ Bộ phận Mua hàng, Quản lý hoặc Giám đốc được quản lý nhà cung cấp và PO', HttpStatus.FORBIDDEN);
    }
  }

  async ensureDefaultWarehouse(viewer: ScopeViewer): Promise<string | null> {
    const tenantId = this.tenantIdOf(viewer);
    return this.prisma.runAsUser(viewer, async (tx) => {
      const existing = await tx.warehouse.findFirst({
        where: { tenantId, isActive: true },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
        select: { id: true },
      });
      if (existing) return existing.id;

      if (viewer.role !== 'DIRECTOR' && viewer.role !== 'MANAGER' && viewer.role !== 'WAREHOUSE') {
        return null;
      }

      const created = await tx.warehouse.upsert({
        where: { tenantId_code: { tenantId, code: 'KHO-CHINH' } },
        update: {},
        create: {
          tenantId,
          code: 'KHO-CHINH',
          name: 'Kho trung tâm',
          location: 'Trụ sở chính',
          isDefault: true,
          isActive: true,
        },
        select: { id: true },
      });
      return created.id;
    });
  }

  /**
   * Core Atomic Weighted Average Cost (Bình quân gia quyền) engine.
   * Guarantees non-negative stock and consistent moving average cost in VND.
   */
  private async postStockMovementInTx(
    tx: Prisma.TransactionClient,
    viewer: ScopeViewer,
    input: {
      type: StockMovementType;
      warehouseId: string;
      productId: string;
      quantity: number;
      unitCostVnd?: number;
      referenceType?: string | null;
      referenceId?: string | null;
      referenceCode?: string | null;
      notes?: string | null;
    },
  ) {
    const tenantId = this.tenantIdOf(viewer);
    const existingBalance = await tx.inventoryBalance.findUnique({
      where: {
        warehouseId_productId: {
          warehouseId: input.warehouseId,
          productId: input.productId,
        },
      },
    });

    const curQty = existingBalance?.quantityOnHand ?? 0;
    const curAvg = existingBalance ? Number(existingBalance.avgUnitCostVnd) : 0;

    let delta = 0;
    let appliedUnitCost = 0;
    let nextQty = curQty;
    let nextAvg = curAvg;

    if (input.type === 'RECEIPT') {
      const qtyIn = Math.abs(input.quantity);
      if (qtyIn <= 0) {
        throw error('INVALID_INPUT', 'Số lượng nhập kho phải lớn hơn 0', HttpStatus.BAD_REQUEST);
      }
      delta = qtyIn;
      appliedUnitCost = input.unitCostVnd ?? curAvg;
      nextQty = curQty + qtyIn;
      nextAvg = Math.round((curQty * curAvg + qtyIn * appliedUnitCost) / nextQty);
    } else if (input.type === 'ISSUE') {
      const qtyOut = Math.abs(input.quantity);
      if (qtyOut <= 0) {
        throw error('INVALID_INPUT', 'Số lượng xuất kho phải lớn hơn 0', HttpStatus.BAD_REQUEST);
      }
      if (curQty < qtyOut) {
        throw error(
          'INSUFFICIENT_STOCK',
          `Tồn kho không đủ để xuất (hiện có ${curQty}, yêu cầu xuất ${qtyOut})`,
          HttpStatus.BAD_REQUEST,
        );
      }
      delta = -qtyOut;
      appliedUnitCost = curAvg;
      nextQty = curQty - qtyOut;
      nextAvg = curAvg;
    } else {
      // ADJUSTMENT (positive or negative)
      delta = input.quantity;
      nextQty = curQty + delta;
      if (nextQty < 0) {
        throw error(
          'INSUFFICIENT_STOCK',
          `Điều chỉnh làm tồn kho âm (hiện có ${curQty}, điều chỉnh ${delta})`,
          HttpStatus.BAD_REQUEST,
        );
      }
      appliedUnitCost = delta > 0 ? (input.unitCostVnd ?? curAvg) : curAvg;
      if (delta > 0 && nextQty > 0) {
        nextAvg = Math.round((curQty * curAvg + delta * appliedUnitCost) / nextQty);
      }
    }

    const totalCostVnd = Math.abs(delta) * appliedUnitCost;
    const prefix = input.type === 'RECEIPT' ? 'PNK' : input.type === 'ISSUE' ? 'PXK' : 'PKK';

    await tx.inventoryBalance.upsert({
      where: {
        warehouseId_productId: {
          warehouseId: input.warehouseId,
          productId: input.productId,
        },
      },
      update: {
        quantityOnHand: nextQty,
        avgUnitCostVnd: BigInt(nextAvg),
      },
      create: {
        tenantId,
        warehouseId: input.warehouseId,
        productId: input.productId,
        quantityOnHand: nextQty,
        avgUnitCostVnd: BigInt(nextAvg),
      },
    });

    const movement = await tx.stockMovement.create({
      data: {
        tenantId,
        code: generateCode(prefix),
        type: input.type,
        warehouseId: input.warehouseId,
        productId: input.productId,
        quantityDelta: delta,
        unitCostVnd: BigInt(appliedUnitCost),
        totalCostVnd: BigInt(totalCostVnd),
        balanceAfter: nextQty,
        avgCostAfter: BigInt(nextAvg),
        referenceType: input.referenceType ?? null,
        referenceId: input.referenceId ?? null,
        referenceCode: input.referenceCode ?? null,
        notes: input.notes ?? null,
        actorId: viewer.id,
      },
      include: {
        warehouse: { select: { id: true, code: true, name: true } },
        product: { select: { id: true, sku: true, name: true, unit: true } },
      },
    });

    await this.audit.writeAuditInTx(tx, {
      actorId: viewer.id,
      action: `STOCK_${input.type}`,
      entity: 'StockMovement',
      entityId: movement.id,
      newData: {
        code: movement.code,
        productId: input.productId,
        delta,
        balanceAfter: nextQty,
        avgCostAfter: nextAvg,
      },
    });

    if (this.outbox) {
      await this.outbox.publishInTx(tx, 'StockMovementPosted.v1', {
        aggregateType: 'StockMovement',
        aggregateId: movement.id,
        actorId: viewer.id,
        payload: {
          movementId: movement.id,
          code: movement.code,
          type: movement.type,
          warehouseId: movement.warehouseId,
          productId: movement.productId,
          quantityDelta: delta,
          balanceAfter: nextQty,
          avgCostAfter: nextAvg,
          referenceType: movement.referenceType,
          referenceId: movement.referenceId,
          actorId: viewer.id,
        },
      });
    }

    return {
      id: movement.id,
      code: movement.code,
      type: movement.type,
      warehouseId: movement.warehouseId,
      warehouseName: movement.warehouse.name,
      productId: movement.productId,
      productSku: movement.product.sku,
      productName: movement.product.name,
      unit: movement.product.unit,
      quantityDelta: movement.quantityDelta,
      unitCostVnd: Number(movement.unitCostVnd),
      totalCostVnd: Number(movement.totalCostVnd),
      balanceAfter: movement.balanceAfter,
      avgCostAfter: Number(movement.avgCostAfter),
      referenceType: movement.referenceType,
      referenceId: movement.referenceId,
      referenceCode: movement.referenceCode,
      notes: movement.notes,
      createdAt: movement.createdAt.toISOString(),
    };
  }

  // =========================================================================
  // 1. WAREHOUSES, PRODUCTS & INVENTORY BALANCES
  // =========================================================================

  async listWarehouses(viewer: ScopeViewer) {
    this.assertSupplyReadRole(viewer);
    await this.ensureDefaultWarehouse(viewer);

    const rows = await this.prisma.runAsUser(viewer, (tx) =>
      tx.warehouse.findMany({
        where: { isActive: true },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      }),
    );
    return { items: rows };
  }

  async createWarehouse(viewer: ScopeViewer, raw: unknown) {
    this.assertWarehouseWriteRole(viewer);
    const input = parseOrBadRequest(CreateWarehouseSchema, raw);
    const tenantId = this.tenantIdOf(viewer);

    const created = await this.prisma.runAsUser(viewer, async (tx) => {
      const row = await tx.warehouse.create({
        data: {
          tenantId,
          code: input.code.toUpperCase(),
          name: input.name,
          location: input.location ?? null,
          isDefault: input.isDefault,
        },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'Warehouse',
        entityId: row.id,
        newData: { code: row.code, name: row.name },
      });
      return row;
    });
    return { ok: true as const, warehouse: created };
  }

  async listProducts(viewer: ScopeViewer, q?: string) {
    this.assertSupplyReadRole(viewer);
    await this.ensureDefaultWarehouse(viewer);
    const trimmed = q?.trim();

    const rows = await this.prisma.runAsUser(viewer, (tx) =>
      tx.productCatalogItem.findMany({
        where: {
          isActive: true,
          ...(trimmed
            ? {
                OR: [
                  { sku: { contains: trimmed, mode: 'insensitive' } },
                  { name: { contains: trimmed, mode: 'insensitive' } },
                  { category: { contains: trimmed, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        include: {
          balances: {
            include: { warehouse: { select: { id: true, code: true, name: true } } },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 150,
      }),
    );

    return {
      items: rows.map((p) => {
        const totalQty = p.balances.reduce((sum, b) => sum + b.quantityOnHand, 0);
        const totalValueVnd = p.balances.reduce(
          (sum, b) => sum + b.quantityOnHand * Number(b.avgUnitCostVnd),
          0,
        );
        const avgUnitCostVnd = totalQty > 0 ? Math.round(totalValueVnd / totalQty) : 0;
        return {
          id: p.id,
          sku: p.sku,
          name: p.name,
          category: p.category,
          unit: p.unit,
          salePriceVnd: Number(p.salePriceVnd),
          minStockQty: p.minStockQty,
          description: p.description,
          totalQty,
          avgUnitCostVnd,
          totalValueVnd,
          isLowStock: totalQty <= p.minStockQty && p.minStockQty > 0,
          balances: p.balances.map((b) => ({
            warehouseId: b.warehouseId,
            warehouseName: b.warehouse.name,
            quantityOnHand: b.quantityOnHand,
            avgUnitCostVnd: Number(b.avgUnitCostVnd),
          })),
          createdAt: p.createdAt.toISOString(),
        };
      }),
    };
  }

  async createProduct(viewer: ScopeViewer, raw: unknown) {
    if (
      viewer.role !== 'DIRECTOR' &&
      viewer.role !== 'MANAGER' &&
      viewer.role !== 'WAREHOUSE' &&
      viewer.role !== 'BUYER'
    ) {
      throw error('FORBIDDEN', 'Bạn không có quyền thêm hàng hóa / SKU', HttpStatus.FORBIDDEN);
    }
    const input = parseOrBadRequest(CreateProductCatalogItemSchema, raw);
    const tenantId = this.tenantIdOf(viewer);

    const created = await this.prisma.runAsUser(viewer, async (tx) => {
      const row = await tx.productCatalogItem.create({
        data: {
          tenantId,
          sku: input.sku.toUpperCase(),
          name: input.name,
          category: input.category,
          unit: input.unit,
          salePriceVnd: BigInt(input.salePriceVnd),
          minStockQty: input.minStockQty,
          description: input.description ?? null,
        },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'ProductCatalogItem',
        entityId: row.id,
        newData: { sku: row.sku, name: row.name },
      });
      return row;
    });

    return {
      ok: true as const,
      product: {
        id: created.id,
        sku: created.sku,
        name: created.name,
        category: created.category,
        unit: created.unit,
        salePriceVnd: Number(created.salePriceVnd),
        minStockQty: created.minStockQty,
        description: created.description,
        totalQty: 0,
        avgUnitCostVnd: 0,
        totalValueVnd: 0,
        isLowStock: false,
        balances: [],
        createdAt: created.createdAt.toISOString(),
      },
    };
  }

  async listStockMovements(viewer: ScopeViewer, query?: { type?: StockMovementType; q?: string }) {
    this.assertSupplyReadRole(viewer);
    const q = query?.q?.trim();

    const rows = await this.prisma.runAsUser(viewer, (tx) =>
      tx.stockMovement.findMany({
        where: {
          ...(query?.type ? { type: query.type } : {}),
          ...(q
            ? {
                OR: [
                  { code: { contains: q, mode: 'insensitive' } },
                  { referenceCode: { contains: q, mode: 'insensitive' } },
                  { product: { name: { contains: q, mode: 'insensitive' } } },
                  { product: { sku: { contains: q, mode: 'insensitive' } } },
                ],
              }
            : {}),
        },
        include: {
          warehouse: { select: { id: true, code: true, name: true } },
          product: { select: { id: true, sku: true, name: true, unit: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 120,
      }),
    );

    return {
      items: rows.map((m) => ({
        id: m.id,
        code: m.code,
        type: m.type,
        warehouseId: m.warehouseId,
        warehouseName: m.warehouse.name,
        productId: m.productId,
        productSku: m.product.sku,
        productName: m.product.name,
        unit: m.product.unit,
        quantityDelta: m.quantityDelta,
        unitCostVnd: Number(m.unitCostVnd),
        totalCostVnd: Number(m.totalCostVnd),
        balanceAfter: m.balanceAfter,
        avgCostAfter: Number(m.avgCostAfter),
        referenceType: m.referenceType,
        referenceId: m.referenceId,
        referenceCode: m.referenceCode,
        notes: m.notes,
        createdAt: m.createdAt.toISOString(),
      })),
    };
  }

  async createStockMovement(viewer: ScopeViewer, raw: unknown) {
    this.assertWarehouseWriteRole(viewer);
    const input = parseOrBadRequest(CreateStockMovementSchema, raw);

    const movement = await this.prisma.runAsUser(viewer, (tx) =>
      this.postStockMovementInTx(tx, viewer, {
        type: input.type,
        warehouseId: input.warehouseId,
        productId: input.productId,
        quantity: input.quantity,
        unitCostVnd: input.unitCostVnd,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        referenceCode: input.referenceCode,
        notes: input.notes,
      }),
    );

    return { ok: true as const, movement };
  }

  // =========================================================================
  // 2. SUPPLIERS & PROCUREMENT (PR / PO / 1-click PO Receive -> Stock Receipt)
  // =========================================================================

  async listSuppliers(viewer: ScopeViewer, q?: string) {
    this.assertSupplyReadRole(viewer);
    const trimmed = q?.trim();
    const rows = await this.prisma.runAsUser(viewer, (tx) =>
      tx.supplier.findMany({
        where: {
          isActive: true,
          ...(trimmed
            ? {
                OR: [
                  { code: { contains: trimmed, mode: 'insensitive' } },
                  { name: { contains: trimmed, mode: 'insensitive' } },
                  { taxCode: { contains: trimmed, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        include: { _count: { select: { purchaseOrders: true } } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    );

    return {
      items: rows.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        taxCode: s.taxCode,
        contactName: s.contactName,
        phone: s.phone,
        email: s.email,
        address: s.address,
        notes: s.notes,
        orderCount: s._count.purchaseOrders,
        createdAt: s.createdAt.toISOString(),
      })),
    };
  }

  async createSupplier(viewer: ScopeViewer, raw: unknown) {
    this.assertBuyerWriteRole(viewer);
    const input = parseOrBadRequest(CreateSupplierSchema, raw);
    const tenantId = this.tenantIdOf(viewer);

    const row = await this.prisma.runAsUser(viewer, async (tx) => {
      const created = await tx.supplier.create({
        data: {
          tenantId,
          code: input.code?.trim().toUpperCase() || generateCode('NCC'),
          name: input.name,
          taxCode: input.taxCode ?? null,
          contactName: input.contactName ?? null,
          phone: input.phone ?? null,
          email: input.email || null,
          address: input.address ?? null,
          notes: input.notes ?? null,
        },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'Supplier',
        entityId: created.id,
        newData: { code: created.code, name: created.name },
      });
      return created;
    });

    return {
      ok: true as const,
      supplier: {
        id: row.id,
        code: row.code,
        name: row.name,
        taxCode: row.taxCode,
        contactName: row.contactName,
        phone: row.phone,
        email: row.email,
        address: row.address,
        notes: row.notes,
        orderCount: 0,
        createdAt: row.createdAt.toISOString(),
      },
    };
  }

  async purchaseCatalog(viewer:ScopeViewer) {
    return this.prisma.withIdentity(viewer,async tx => ({items:await tx.$queryRaw<{id:string;sku:string;name:string;unit:string}[]>`SELECT * FROM app_purchase_catalog()`}));
  }

  async listPurchaseRequests(viewer: ScopeViewer) {
    this.assertSupplyReadRole(viewer);
    const rows = await this.prisma.runAsUser(viewer, (tx) =>
      tx.purchaseRequest.findMany({
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    );

    return {
      items: rows.map((r) => ({
        id: r.id,
        code: r.code,
        title: r.title,
        status: r.status,
        items: Array.isArray(r.items) ? r.items : [],
        estimatedVnd: Number(r.estimatedVnd),
        flowRequestId: r.flowRequestId,
        notes: r.notes,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  async createPurchaseRequest(viewer: ScopeViewer, raw: unknown) {
    const input = parseOrBadRequest(CreatePurchaseRequestSchema, raw);
    const tenantId = this.tenantIdOf(viewer);
    const estimatedVnd = input.items.reduce((sum, i) => sum + i.quantity * i.unitCostVnd, 0);
    if (!Number.isSafeInteger(estimatedVnd)) throw error('INVALID_INPUT','Giá trị dự toán vượt giới hạn',HttpStatus.BAD_REQUEST);

    const row = await this.prisma.withIdentity(viewer, async (tx) => {
      if(input.projectId){
        const catalog=await tx.$queryRaw<{id:string;sku:string;name:string}[]>`SELECT * FROM app_purchase_catalog()`;
        for(const line of input.items){
          const product=catalog.find(p=>p.id===line.productId);
          if(!product)throw error('INVALID_INPUT','Vật tư không tồn tại trong danh mục',HttpStatus.BAD_REQUEST);
          line.name=product.name;line.sku=product.sku;
        }
      }
      if (input.projectId && !await tx.project.findUnique({ where: { id: input.projectId, OR: [{tenantId:tenantId},...(tenantId===DEFAULT_TENANT_ID?[{tenantId:null}]:[])] } })) {
        throw error('NOT_FOUND', 'Không tìm thấy dự án', HttpStatus.NOT_FOUND);
      }
      const created = await tx.purchaseRequest.create({
        data: {
          tenantId,
          code: generateCode('PR'),
          title: input.title,
          status: 'SUBMITTED',
          items: input.items as unknown as Prisma.InputJsonValue,
          estimatedVnd: BigInt(estimatedVnd),
          flowRequestId: input.flowRequestId ?? null,
          requesterId: viewer.id,
          projectId: input.projectId ?? null,
          notes: input.notes ?? null,
        },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'PurchaseRequest',
        entityId: created.id,
        newData: { code: created.code, estimatedVnd },
      });
      return created;
    });

    return {
      ok: true as const,
      purchaseRequest: {
        id: row.id,
        code: row.code,
        title: row.title,
        status: row.status,
        items: input.items,
        estimatedVnd,
        flowRequestId: row.flowRequestId,
        notes: row.notes,
        createdAt: row.createdAt.toISOString(),
      },
    };
  }

  async approvePurchaseRequest(viewer: ScopeViewer, id: string, raw?: unknown) {
    this.assertBuyerWriteRole(viewer);
    const updated = await this.prisma.runAsUser(viewer, async (tx) => {
      const existing = await tx.purchaseRequest.findUnique({ where: { id, tenantId:this.tenantIdOf(viewer) } });
      if (!existing) throw error('NOT_FOUND', 'Không tìm thấy yêu cầu mua hàng', HttpStatus.NOT_FOUND);
      if (viewer.role === 'MANAGER' && (!existing.requesterId || !await tx.user.findFirst({where:{id:existing.requesterId,departmentId:{in:viewer.managedDepartmentIds}},select:{id:true}}))) {
        throw error('FORBIDDEN','Không thuộc phòng ban phụ trách',HttpStatus.FORBIDDEN);
      }
      if (existing.requesterId === viewer.id || existing.status !== 'SUBMITTED') {
        throw error('INVALID_TRANSITION', 'Đề xuất phải chờ duyệt và do người khác phê duyệt', HttpStatus.CONFLICT);
      }
      const input = raw && typeof raw === 'object' ? raw as {action?:unknown;items?:unknown} : {};
      if (input.action !== undefined && input.action !== 'APPROVE' && input.action !== 'REJECT') throw error('INVALID_INPUT','Thao tác không hợp lệ',HttpStatus.BAD_REQUEST);
      const status = input.action === 'REJECT' ? 'REJECTED' : 'APPROVED';
      let items: PurchaseLineItemInput[] | undefined;
      let estimatedVnd: bigint | undefined;
      if (input.items !== undefined) {
        if (!existing.projectId || status !== 'APPROVED') throw error('INVALID_INPUT','Chỉ chỉnh sửa đề xuất dự án trước khi duyệt',HttpStatus.BAD_REQUEST);
        items = parseOrBadRequest(PurchaseLineItemSchema.array().min(1).max(100),input.items);
        // The buyer may correct quantities/costs, but product identity is authoritative.
        const catalog = await tx.productCatalogItem.findMany({where:{tenantId:this.tenantIdOf(viewer),isActive:true},select:{id:true,sku:true,name:true}});
        for (const item of items) {
          const product=catalog.find(p=>p.id===item.productId);
          if (!product) throw error('INVALID_INPUT','Vật tư không hợp lệ',HttpStatus.BAD_REQUEST);
          item.name=product.name;item.sku=product.sku;
        }
        const amount=items.reduce((sum,i)=>sum+i.quantity*i.unitCostVnd,0);
        if (!Number.isSafeInteger(amount)) throw error('INVALID_INPUT','Giá trị dự toán vượt giới hạn',HttpStatus.BAD_REQUEST);
        estimatedVnd=BigInt(amount);
      }
      const claimed = await tx.purchaseRequest.updateMany({
        where: { id, status: 'SUBMITTED' }, data: { status, ...(items ? {items:items as unknown as Prisma.InputJsonValue,estimatedVnd} : {}) },
      });
      if (!claimed.count) throw error('CONFLICT', 'Đề xuất đã được xử lý', HttpStatus.CONFLICT);
      const row = await tx.purchaseRequest.findUniqueOrThrow({ where: { id } });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: status==='REJECTED'?'REJECT':'APPROVE',
        entity: 'PurchaseRequest',
        entityId: id,
        oldData: {status:existing.status,items:existing.items},
        newData: {status,items:row.items},
      });
      return row;
    });
    return { ok: true as const, purchaseRequest: { id: updated.id, code: updated.code, status: updated.status } };
  }

  async listPurchaseOrders(viewer: ScopeViewer, status?: PurchaseOrderStatus) {
    this.assertSupplyReadRole(viewer);
    const rows = await this.prisma.runAsUser(viewer, (tx) =>
      tx.purchaseOrder.findMany({
        where: status ? { status } : undefined,
        include: {
          supplier: { select: { id: true, code: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    );

    return {
      items: rows.map((po) => ({
        id: po.id,
        code: po.code,
        supplierId: po.supplierId,
        supplierName: po.supplier.name,
        purchaseRequestId: po.purchaseRequestId,
        warehouseId: po.warehouseId,
        title: po.title,
        status: po.status,
        items: Array.isArray(po.items) ? po.items : [],
        totalVnd: Number(po.totalVnd),
        expectedDate: po.expectedDate ? po.expectedDate.toISOString() : null,
        receivedAt: po.receivedAt ? po.receivedAt.toISOString() : null,
        notes: po.notes,
        createdAt: po.createdAt.toISOString(),
      })),
    };
  }

  async createPurchaseOrder(viewer: ScopeViewer, raw: unknown) {
    this.assertBuyerWriteRole(viewer);
    const input = parseOrBadRequest(CreatePurchaseOrderSchema, raw);
    const tenantId = this.tenantIdOf(viewer);
    const defaultWarehouseId = input.warehouseId ?? (await this.ensureDefaultWarehouse(viewer));
    const totalVnd = input.items.reduce((sum, i) => sum + i.quantity * i.unitCostVnd, 0);

    const row = await this.prisma.runAsUser(viewer, async (tx) => {
      if (input.purchaseRequestId) {
        const claimed = await tx.purchaseRequest.updateMany({
          where: { id: input.purchaseRequestId, status: 'APPROVED' },
          data: { status: 'CONVERTED' },
        });
        if (!claimed.count) throw error('CONFLICT', 'Chỉ chuyển đề xuất đã duyệt thành đơn mua', HttpStatus.CONFLICT);
      }
      const created = await tx.purchaseOrder.create({
        data: {
          tenantId,
          code: generateCode('PO'),
          supplierId: input.supplierId,
          purchaseRequestId: input.purchaseRequestId ?? null,
          warehouseId: defaultWarehouseId,
          title: input.title,
          status: 'ORDERED',
          items: input.items as unknown as Prisma.InputJsonValue,
          totalVnd: BigInt(totalVnd),
          expectedDate: parseOptionalDate(input.expectedDate),
          notes: input.notes ?? null,
          ownerId: viewer.id,
        },
        include: { supplier: { select: { id: true, code: true, name: true } } },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'PurchaseOrder',
        entityId: created.id,
        newData: { code: created.code, supplierId: created.supplierId, totalVnd },
      });
      return created;
    });

    return {
      ok: true as const,
      purchaseOrder: {
        id: row.id,
        code: row.code,
        supplierId: row.supplierId,
        supplierName: row.supplier.name,
        purchaseRequestId: row.purchaseRequestId,
        warehouseId: row.warehouseId,
        title: row.title,
        status: row.status,
        items: input.items,
        totalVnd,
        expectedDate: row.expectedDate ? row.expectedDate.toISOString() : null,
        receivedAt: null,
        notes: row.notes,
        createdAt: row.createdAt.toISOString(),
      },
    };
  }

  /** 1-click PO Receive -> Atomic Stock Receipts (Weighted Average Cost) + Outbox Event */
  async receivePurchaseOrder(viewer: ScopeViewer, poId: string, body?: { warehouseId?: string }) {
    if (
      viewer.role !== 'DIRECTOR' &&
      viewer.role !== 'MANAGER' &&
      viewer.role !== 'WAREHOUSE' &&
      viewer.role !== 'BUYER'
    ) {
      throw error('FORBIDDEN', 'Bạn không có quyền xác nhận nhận hàng nhập kho', HttpStatus.FORBIDDEN);
    }
    const fallbackWarehouseId = await this.ensureDefaultWarehouse(viewer);

    const result = await this.prisma.runAsUser(viewer, async (tx) => {
      const po = await tx.purchaseOrder.findUnique({ where: { id: poId } });
      if (!po) throw error('NOT_FOUND', 'Không tìm thấy đơn mua hàng (PO)', HttpStatus.NOT_FOUND);
      if (po.status === 'RECEIVED') {
        throw error('CONFLICT', 'Đơn mua hàng này đã được nhập kho trước đó', HttpStatus.CONFLICT);
      }
      if (po.status === 'CANCELLED') {
        throw error('CONFLICT', 'Không thể nhận hàng cho đơn mua hàng đã hủy', HttpStatus.CONFLICT);
      }

      const targetWarehouseId = body?.warehouseId || po.warehouseId || fallbackWarehouseId;
      if (!targetWarehouseId) {
        throw error('BAD_REQUEST', 'Chưa có kho nhập hàng khả dụng', HttpStatus.BAD_REQUEST);
      }
      const items = (Array.isArray(po.items) ? po.items : []) as unknown as PurchaseLineItemInput[];
      const movements = [];

      for (const line of items) {
        if (!line?.productId || !line?.quantity) continue;
        const mv = await this.postStockMovementInTx(tx, viewer, {
          type: 'RECEIPT',
          warehouseId: targetWarehouseId,
          productId: line.productId,
          quantity: Number(line.quantity),
          unitCostVnd: Number(line.unitCostVnd) || 0,
          referenceType: 'PURCHASE_ORDER',
          referenceId: po.id,
          referenceCode: po.code,
          notes: `Nhập kho từ đơn mua hàng ${po.code}`,
        });
        movements.push(mv);
      }

      const now = new Date();
      const updated = await tx.purchaseOrder.update({
        where: { id: poId },
        data: { status: 'RECEIVED', receivedAt: now, warehouseId: targetWarehouseId },
      });

      if (this.outbox) {
        await this.outbox.publishInTx(tx, 'PurchaseOrderReceived.v1', {
          aggregateType: 'PurchaseOrder',
          aggregateId: po.id,
          actorId: viewer.id,
          payload: {
            purchaseOrderId: po.id,
            code: po.code,
            supplierId: po.supplierId,
            warehouseId: targetWarehouseId,
            totalVnd: Number(po.totalVnd),
            actorId: viewer.id,
          },
        });
      }

      return { updated, movements };
    });

    return {
      ok: true as const,
      purchaseOrder: {
        id: result.updated.id,
        code: result.updated.code,
        status: result.updated.status,
        receivedAt: result.updated.receivedAt?.toISOString() ?? null,
      },
      movements: result.movements,
    };
  }

  /** 1-click Sales Order -> Atomic Stock Issue (QCRM -> QSupply link) */
  async issueStockForSalesOrder(viewer: ScopeViewer, orderId: string, raw: unknown) {
    this.assertWarehouseWriteRole(viewer);
    const input = parseOrBadRequest(IssueSalesOrderStockSchema, raw);

    const result = await this.prisma.runAsUser(viewer, async (tx) => {
      const order = await tx.salesOrder.findUnique({ where: { id: orderId } });
      if (!order) {
        throw error('NOT_FOUND', 'Không tìm thấy đơn bán hàng', HttpStatus.NOT_FOUND);
      }
      if (order.status === 'CANCELLED') {
        throw error('CONFLICT', 'Không thể xuất kho cho đơn bán hàng đã hủy', HttpStatus.CONFLICT);
      }

      const movements = [];
      for (const item of input.items) {
        const mv = await this.postStockMovementInTx(tx, viewer, {
          type: 'ISSUE',
          warehouseId: input.warehouseId,
          productId: item.productId,
          quantity: item.quantity,
          referenceType: 'SALES_ORDER',
          referenceId: order.id,
          referenceCode: order.code,
          notes: input.notes ?? `Xuất kho giao đơn bán hàng ${order.code}`,
        });
        movements.push(mv);
      }

      await tx.salesOrder.update({
        where: { id: order.id },
        data: { status: 'DELIVERED' },
      });

      return { orderCode: order.code, movements };
    });

    return {
      ok: true as const,
      orderCode: result.orderCode,
      movements: result.movements,
    };
  }
}
