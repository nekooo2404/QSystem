import { HttpException, HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import type { CashVoucherStatus, CashVoucherType, Prisma } from '@prisma/client';
import {
  CreateCashAccountSchema,
  CreateCashVoucherSchema,
  CreateLinkedVoucherSchema,
} from '@qsystem/contracts';
import { AuditService } from '../../common/audit.service';
import { OutboxService } from '../../infrastructure/queue/outbox.service';
import { DEFAULT_TENANT_ID, PrismaService, type ScopeViewer } from '../../prisma/prisma.service';

const FINANCE_READ_ROLES = new Set(['DIRECTOR', 'MANAGER', 'ACCOUNTANT']);
const FINANCE_WRITE_ROLES = new Set(['DIRECTOR', 'ACCOUNTANT']);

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

@Injectable()
export class FinanceService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Optional() @Inject(OutboxService) private readonly outbox?: OutboxService,
  ) {}

  private tenantIdOf(viewer: ScopeViewer): string {
    return viewer.tenantId ?? DEFAULT_TENANT_ID;
  }

  private assertFinanceReadRole(viewer: ScopeViewer) {
    if (!FINANCE_READ_ROLES.has(viewer.role)) {
      throw error(
        'FORBIDDEN',
        'Chỉ Giám đốc, Quản lý hoặc Kế toán mới có quyền truy cập Sổ quỹ (QFinance).',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  private assertFinanceWriteRole(viewer: ScopeViewer) {
    if (!FINANCE_WRITE_ROLES.has(viewer.role)) {
      throw error(
        'FORBIDDEN',
        'Chỉ Giám đốc hoặc Kế toán mới được lập, duyệt hoặc ghi sổ chứng từ quỹ.',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  private async ensureDefaultAccountsInTx(tx: Prisma.TransactionClient, viewer: ScopeViewer) {
    const existing = await tx.cashAccount.findMany({
      where: { isActive: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
    if (existing.length > 0) return existing;
    if (!FINANCE_WRITE_ROLES.has(viewer.role)) return [];

    const tenantId = this.tenantIdOf(viewer);
    const cash = await tx.cashAccount.create({
      data: {
        tenantId,
        code: 'TM-VND',
        name: 'Quỹ tiền mặt công ty',
        type: 'CASH',
        openingBalanceVnd: BigInt(0),
        currentBalanceVnd: BigInt(0),
        isDefault: true,
      },
    });
    const bank = await tx.cashAccount.create({
      data: {
        tenantId,
        code: 'NH-CHINH',
        name: 'Tài khoản ngân hàng chính',
        type: 'BANK',
        bankName: 'Vietcombank',
        openingBalanceVnd: BigInt(0),
        currentBalanceVnd: BigInt(0),
        isDefault: false,
      },
    });
    return [cash, bank];
  }

  private serializeAccount(a: {
    id: string;
    code: string;
    name: string;
    type: 'CASH' | 'BANK';
    bankName: string | null;
    accountNumber: string | null;
    openingBalanceVnd: bigint;
    currentBalanceVnd: bigint;
    isDefault: boolean;
    createdAt: Date;
  }) {
    return {
      id: a.id,
      code: a.code,
      name: a.name,
      type: a.type,
      bankName: a.bankName,
      accountNumber: a.accountNumber,
      openingBalanceVnd: Number(a.openingBalanceVnd),
      currentBalanceVnd: Number(a.currentBalanceVnd),
      isDefault: a.isDefault,
      createdAt: a.createdAt.toISOString(),
    };
  }

  private serializeVoucher(v: {
    id: string;
    code: string;
    type: CashVoucherType;
    status: CashVoucherStatus;
    accountId: string;
    amountVnd: bigint;
    category: string;
    counterpartyName: string | null;
    description: string;
    voucherDate: Date;
    referenceType: string | null;
    referenceId: string | null;
    referenceCode: string | null;
    balanceAfterVnd: bigint | null;
    approvedAt: Date | null;
    postedAt: Date | null;
    notes: string | null;
    createdAt: Date;
    account?: { code: string; name: string; type: 'CASH' | 'BANK' };
  }) {
    return {
      id: v.id,
      code: v.code,
      type: v.type,
      status: v.status,
      accountId: v.accountId,
      accountCode: v.account?.code ?? '',
      accountName: v.account?.name ?? '',
      accountType: v.account?.type ?? 'CASH',
      amountVnd: Number(v.amountVnd),
      category: v.category,
      counterpartyName: v.counterpartyName,
      description: v.description,
      voucherDate: v.voucherDate.toISOString(),
      referenceType: v.referenceType,
      referenceId: v.referenceId,
      referenceCode: v.referenceCode,
      balanceAfterVnd: v.balanceAfterVnd != null ? Number(v.balanceAfterVnd) : null,
      approvedAt: v.approvedAt?.toISOString() ?? null,
      postedAt: v.postedAt?.toISOString() ?? null,
      notes: v.notes,
      createdAt: v.createdAt.toISOString(),
    };
  }

  async listAccounts(viewer: ScopeViewer) {
    this.assertFinanceReadRole(viewer);
    const rows = await this.prisma.runAsUser(viewer, (tx) => this.ensureDefaultAccountsInTx(tx, viewer));
    const items = rows.map((a) => this.serializeAccount(a));
    const totalBalanceVnd = items.reduce((s, a) => s + a.currentBalanceVnd, 0);
    const cashBalanceVnd = items.filter((a) => a.type === 'CASH').reduce((s, a) => s + a.currentBalanceVnd, 0);
    const bankBalanceVnd = items.filter((a) => a.type === 'BANK').reduce((s, a) => s + a.currentBalanceVnd, 0);
    return {
      items,
      summary: { totalBalanceVnd, cashBalanceVnd, bankBalanceVnd },
    };
  }

  async createAccount(viewer: ScopeViewer, raw: unknown) {
    this.assertFinanceWriteRole(viewer);
    const input = parseOrBadRequest(CreateCashAccountSchema, raw);
    const tenantId = this.tenantIdOf(viewer);

    const created = await this.prisma.runAsUser(viewer, async (tx) => {
      if (input.isDefault) {
        await tx.cashAccount.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
      }
      const row = await tx.cashAccount.create({
        data: {
          tenantId,
          code: input.code?.trim().toUpperCase() || generateCode(input.type === 'BANK' ? 'NH' : 'TM'),
          name: input.name,
          type: input.type,
          bankName: input.bankName ?? null,
          accountNumber: input.accountNumber ?? null,
          openingBalanceVnd: BigInt(input.openingBalanceVnd),
          currentBalanceVnd: BigInt(input.openingBalanceVnd),
          isDefault: Boolean(input.isDefault),
        },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'CashAccount',
        entityId: row.id,
        newData: { code: row.code, name: row.name, openingBalanceVnd: input.openingBalanceVnd },
      });
      return row;
    });

    return { ok: true as const, account: this.serializeAccount(created) };
  }

  async listVouchers(viewer: ScopeViewer, type?: CashVoucherType, status?: CashVoucherStatus) {
    this.assertFinanceReadRole(viewer);
    const rows = await this.prisma.runAsUser(viewer, (tx) =>
      tx.cashVoucher.findMany({
        where: {
          ...(type ? { type } : {}),
          ...(status ? { status } : {}),
        },
        include: { account: { select: { code: true, name: true, type: true } } },
        orderBy: [{ voucherDate: 'desc' }, { createdAt: 'desc' }],
        take: 200,
      }),
    );

    const items = rows.map((v) => this.serializeVoucher(v));
    const postedReceiptsVnd = items
      .filter((v) => v.status === 'POSTED' && v.type === 'RECEIPT')
      .reduce((s, v) => s + v.amountVnd, 0);
    const postedPaymentsVnd = items
      .filter((v) => v.status === 'POSTED' && v.type === 'PAYMENT')
      .reduce((s, v) => s + v.amountVnd, 0);
    const pendingCount = items.filter((v) => v.status === 'DRAFT' || v.status === 'APPROVED').length;

    return {
      items,
      summary: {
        postedReceiptsVnd,
        postedPaymentsVnd,
        netCashflowVnd: postedReceiptsVnd - postedPaymentsVnd,
        pendingCount,
      },
    };
  }

  private async resolveAccountIdInTx(
    tx: Prisma.TransactionClient,
    viewer: ScopeViewer,
    requestedId?: string,
  ): Promise<string> {
    if (requestedId) {
      const acc = await tx.cashAccount.findUnique({ where: { id: requestedId } });
      if (!acc) throw error('NOT_FOUND', 'Không tìm thấy tài khoản/quỹ đã chọn.', HttpStatus.NOT_FOUND);
      return acc.id;
    }
    const defaults = await this.ensureDefaultAccountsInTx(tx, viewer);
    if (defaults.length === 0) {
      throw error('BAD_REQUEST', 'Chưa có sổ quỹ nào được thiết lập.', HttpStatus.BAD_REQUEST);
    }
    return defaults[0].id;
  }

  private async postVoucherInTx(
    tx: Prisma.TransactionClient,
    viewer: ScopeViewer,
    voucherId: string,
  ) {
    const voucher = await tx.cashVoucher.findUnique({
      where: { id: voucherId },
      include: { account: true },
    });
    if (!voucher) throw error('NOT_FOUND', 'Không tìm thấy chứng từ thu/chi.', HttpStatus.NOT_FOUND);
    if (voucher.status === 'POSTED') {
      throw error('CONFLICT', 'Chứng từ này đã được ghi sổ trước đó.', HttpStatus.CONFLICT);
    }
    if (voucher.status === 'CANCELLED') {
      throw error('CONFLICT', 'Không thể ghi sổ chứng từ đã hủy.', HttpStatus.CONFLICT);
    }

    const currentBal = Number(voucher.account.currentBalanceVnd);
    const amount = Number(voucher.amountVnd);
    const nextBal = voucher.type === 'RECEIPT' ? currentBal + amount : currentBal - amount;

    if (voucher.type === 'PAYMENT' && voucher.account.type === 'CASH' && nextBal < 0) {
      throw error(
        'INSUFFICIENT_FUNDS',
        `Số dư quỹ tiền mặt (${currentBal.toLocaleString('vi-VN')} ₫) không đủ để chi ${amount.toLocaleString('vi-VN')} ₫.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    await tx.cashAccount.update({
      where: { id: voucher.accountId },
      data: { currentBalanceVnd: BigInt(nextBal) },
    });

    const now = new Date();
    const updated = await tx.cashVoucher.update({
      where: { id: voucher.id },
      data: {
        status: 'POSTED',
        approvedById: voucher.approvedById ?? viewer.id,
        approvedAt: voucher.approvedAt ?? now,
        postedById: viewer.id,
        postedAt: now,
        balanceAfterVnd: BigInt(nextBal),
      },
      include: { account: { select: { code: true, name: true, type: true } } },
    });

    await this.audit.writeAuditInTx(tx, {
      actorId: viewer.id,
      action: 'POST_VOUCHER',
      entity: 'CashVoucher',
      entityId: updated.id,
      newData: {
        code: updated.code,
        type: updated.type,
        amountVnd: amount,
        balanceAfterVnd: nextBal,
        referenceType: updated.referenceType,
        referenceCode: updated.referenceCode,
      },
    });

    if (this.outbox) {
      await this.outbox.publishInTx(tx, 'CashVoucherPosted.v1', {
        aggregateType: 'CashVoucher',
        aggregateId: updated.id,
        actorId: viewer.id,
        payload: {
          voucherId: updated.id,
          code: updated.code,
          type: updated.type,
          accountId: updated.accountId,
          amountVnd: amount,
          balanceAfterVnd: nextBal,
          referenceType: updated.referenceType,
          referenceId: updated.referenceId,
          actorId: viewer.id,
        },
      });
    }

    return updated;
  }

  async createVoucher(viewer: ScopeViewer, raw: unknown) {
    this.assertFinanceWriteRole(viewer);
    const input = parseOrBadRequest(CreateCashVoucherSchema, raw);
    const tenantId = this.tenantIdOf(viewer);

    const result = await this.prisma.runAsUser(viewer, async (tx) => {
      if (input.projectId && !await tx.project.findUnique({ where: { id: input.projectId } })) {
        throw error('NOT_FOUND', 'Không tìm thấy dự án', HttpStatus.NOT_FOUND);
      }
      if (input.taskId && (!input.projectId || !await tx.task.findFirst({ where: { id: input.taskId, projectId: input.projectId } }))) {
        throw error('INVALID_INPUT', 'Công việc không thuộc dự án đã chọn', HttpStatus.BAD_REQUEST);
      }
      const accountId = await this.resolveAccountIdInTx(tx, viewer, input.accountId);
      const created = await tx.cashVoucher.create({
        data: {
          tenantId,
          code: generateCode(input.type === 'RECEIPT' ? 'PT' : 'PC'),
          type: input.type,
          status: 'DRAFT',
          accountId,
          amountVnd: BigInt(input.amountVnd),
          category: input.category,
          counterpartyName: input.counterpartyName ?? null,
          description: input.description,
          voucherDate: input.voucherDate ? new Date(input.voucherDate) : new Date(),
          projectId: input.projectId ?? null,
          taskId: input.taskId ?? null,
          referenceType: input.referenceType ?? 'MANUAL',
          referenceId: input.referenceId ?? null,
          referenceCode: input.referenceCode ?? null,
          createdById: viewer.id,
          notes: input.notes ?? null,
        },
        include: { account: { select: { code: true, name: true, type: true } } },
      });

      if (input.autoPost) {
        return this.postVoucherInTx(tx, viewer, created.id);
      }

      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'CashVoucher',
        entityId: created.id,
        newData: { code: created.code, type: created.type, amountVnd: input.amountVnd },
      });
      return created;
    });

    return { ok: true as const, voucher: this.serializeVoucher(result) };
  }

  async approveVoucher(viewer: ScopeViewer, voucherId: string) {
    this.assertFinanceWriteRole(viewer);
    const updated = await this.prisma.runAsUser(viewer, async (tx) => {
      const v = await tx.cashVoucher.findUnique({ where: { id: voucherId } });
      if (!v) throw error('NOT_FOUND', 'Không tìm thấy chứng từ.', HttpStatus.NOT_FOUND);
      if (v.status !== 'DRAFT') {
        throw error('CONFLICT', 'Chỉ chứng từ ở trạng thái Nháp mới có thể phê duyệt.', HttpStatus.CONFLICT);
      }
      const next = await tx.cashVoucher.update({
        where: { id: voucherId },
        data: { status: 'APPROVED', approvedById: viewer.id, approvedAt: new Date() },
        include: { account: { select: { code: true, name: true, type: true } } },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'APPROVE',
        entity: 'CashVoucher',
        entityId: next.id,
        newData: { code: next.code },
      });
      return next;
    });
    return { ok: true as const, voucher: this.serializeVoucher(updated) };
  }

  async postVoucher(viewer: ScopeViewer, voucherId: string) {
    this.assertFinanceWriteRole(viewer);
    const updated = await this.prisma.runAsUser(viewer, (tx) => this.postVoucherInTx(tx, viewer, voucherId));
    return { ok: true as const, voucher: this.serializeVoucher(updated) };
  }

  async cancelVoucher(viewer: ScopeViewer, voucherId: string) {
    this.assertFinanceWriteRole(viewer);
    const updated = await this.prisma.runAsUser(viewer, async (tx) => {
      const v = await tx.cashVoucher.findUnique({ where: { id: voucherId } });
      if (!v) throw error('NOT_FOUND', 'Không tìm thấy chứng từ.', HttpStatus.NOT_FOUND);
      if (v.status === 'POSTED') {
        throw error('CONFLICT', 'Không thể hủy chứng từ đã ghi sổ.', HttpStatus.CONFLICT);
      }
      const next = await tx.cashVoucher.update({
        where: { id: voucherId },
        data: { status: 'CANCELLED' },
        include: { account: { select: { code: true, name: true, type: true } } },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CANCEL',
        entity: 'CashVoucher',
        entityId: next.id,
        newData: { code: next.code },
      });
      return next;
    });
    return { ok: true as const, voucher: this.serializeVoucher(updated) };
  }

  // =========================================================================
  // CROSS-MODULE 1-CLICK LINKS (QFlow, QCRM, QSupply, QHRM -> CashVoucher)
  // =========================================================================

  async listLinkableSources(viewer: ScopeViewer) {
    this.assertFinanceReadRole(viewer);
    return this.prisma.runAsUser(viewer, async (tx) => {
      const existingRefs = await tx.cashVoucher.findMany({
        where: { status: { not: 'CANCELLED' }, referenceId: { not: null } },
        select: { referenceType: true, referenceId: true },
      });
      const linkedSet = new Set(existingRefs.map((r) => `${r.referenceType}:${r.referenceId}`));

      const [flowRequests, salesInvoices, purchaseOrders, payrollPeriods] = await Promise.all([
        tx.flowRequest.findMany({
          where: { status: 'APPROVED', amountVnd: { gt: BigInt(0) } },
          include: {
            requester: { select: { name: true } },
            definition: { select: { category: true, name: true } },
          },
          orderBy: { updatedAt: 'desc' },
          take: 30,
        }),
        tx.salesInvoice.findMany({
          where: { status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] } },
          include: { customer: { select: { name: true } } },
          orderBy: { createdAt: 'desc' },
          take: 30,
        }),
        tx.purchaseOrder.findMany({
          where: { status: { in: ['ORDERED', 'RECEIVED'] } },
          include: { supplier: { select: { name: true } } },
          orderBy: { createdAt: 'desc' },
          take: 30,
        }),
        tx.hrmPayrollPeriod.findMany({
          where: { status: 'FINALIZED' },
          orderBy: { month: 'desc' },
          take: 12,
        }),
      ]);

      return {
        flowRequests: flowRequests
          .filter((r) => !linkedSet.has(`FLOW_REQUEST:${r.id}`))
          .map((r) => ({
            id: r.id,
            code: r.code,
            title: r.title,
            categoryName: r.definition.name,
            requesterName: r.requester.name,
            amountVnd: r.amountVnd ? Number(r.amountVnd) : 0,
            updatedAt: r.updatedAt.toISOString(),
          })),
        salesInvoices: salesInvoices.map((inv) => {
          const totalVnd = Number(inv.totalVnd);
          const paidVnd = Number(inv.paidVnd);
          return {
            id: inv.id,
            code: inv.code,
            customerName: inv.customer.name,
            totalVnd,
            paidVnd,
            remainingVnd: Math.max(0, totalVnd - paidVnd),
            status: inv.status,
            createdAt: inv.createdAt.toISOString(),
          };
        }),
        purchaseOrders: purchaseOrders
          .filter((po) => !linkedSet.has(`PURCHASE_ORDER:${po.id}`))
          .map((po) => ({
            id: po.id,
            code: po.code,
            title: po.title,
            supplierName: po.supplier.name,
            totalVnd: Number(po.totalVnd),
            status: po.status,
            createdAt: po.createdAt.toISOString(),
          })),
        payrollPeriods: payrollPeriods
          .filter((p) => !linkedSet.has(`PAYROLL_PERIOD:${p.id}`))
          .map((p) => ({
            id: p.id,
            month: p.month,
            totalNetVnd: Number(p.totalNetVnd),
            totalGrossVnd: Number(p.totalGrossVnd),
            status: p.status,
          })),
      };
    });
  }

  async createVoucherFromFlowRequest(viewer: ScopeViewer, requestId: string, raw: unknown) {
    this.assertFinanceWriteRole(viewer);
    const input = parseOrBadRequest(CreateLinkedVoucherSchema, raw ?? {});
    const tenantId = this.tenantIdOf(viewer);

    const voucher = await this.prisma.runAsUser(viewer, async (tx) => {
      const req = await tx.flowRequest.findUnique({
        where: { id: requestId },
        include: { requester: { select: { name: true } }, definition: { select: { name: true } } },
      });
      if (!req) throw error('NOT_FOUND', 'Không tìm thấy đơn phê duyệt QFlow.', HttpStatus.NOT_FOUND);
      if (req.status !== 'APPROVED') {
        throw error('CONFLICT', 'Chỉ đơn QFlow đã được duyệt mới có thể tạo phiếu chi.', HttpStatus.CONFLICT);
      }

      const amountVnd = input.amountVnd ?? (req.amountVnd ? Number(req.amountVnd) : 0);
      if (amountVnd <= 0) {
        throw error('VALIDATION_ERROR', 'Số tiền đề nghị thanh toán phải lớn hơn 0.', HttpStatus.BAD_REQUEST);
      }

      const accountId = await this.resolveAccountIdInTx(tx, viewer, input.accountId);
      const created = await tx.cashVoucher.create({
        data: {
          tenantId,
          code: generateCode('PC'),
          type: 'PAYMENT',
          status: 'DRAFT',
          accountId,
          amountVnd: BigInt(amountVnd),
          category: 'Chi phí nội bộ (QFlow)',
          counterpartyName: req.requester.name,
          description: `Chi thanh toán đơn ${req.code}: ${req.title}`,
          referenceType: 'FLOW_REQUEST',
          referenceId: req.id,
          referenceCode: req.code,
          createdById: viewer.id,
          notes: input.notes ?? `Liên thông từ ${req.definition.name} (${req.code})`,
        },
        include: { account: { select: { code: true, name: true, type: true } } },
      });

      return input.autoPost ? this.postVoucherInTx(tx, viewer, created.id) : created;
    });

    return { ok: true as const, voucher: this.serializeVoucher(voucher) };
  }

  async createVoucherFromSalesInvoice(viewer: ScopeViewer, invoiceId: string, raw: unknown) {
    this.assertFinanceWriteRole(viewer);
    const input = parseOrBadRequest(CreateLinkedVoucherSchema, raw ?? {});
    const tenantId = this.tenantIdOf(viewer);

    const voucher = await this.prisma.runAsUser(viewer, async (tx) => {
      const inv = await tx.salesInvoice.findUnique({
        where: { id: invoiceId },
        include: { customer: { select: { name: true } } },
      });
      if (!inv) throw error('NOT_FOUND', 'Không tìm thấy hóa đơn bán hàng QCRM.', HttpStatus.NOT_FOUND);
      const remaining = Math.max(0, Number(inv.totalVnd) - Number(inv.paidVnd));
      const amountVnd = input.amountVnd ?? remaining;
      if (amountVnd <= 0) {
        throw error('CONFLICT', 'Hóa đơn này đã được thanh toán đủ.', HttpStatus.CONFLICT);
      }

      const accountId = await this.resolveAccountIdInTx(tx, viewer, input.accountId);
      const created = await tx.cashVoucher.create({
        data: {
          tenantId,
          code: generateCode('PT'),
          type: 'RECEIPT',
          status: 'DRAFT',
          accountId,
          amountVnd: BigInt(amountVnd),
          category: 'Thu tiền bán hàng (QCRM)',
          counterpartyName: inv.customer.name,
          description: `Thu tiền hóa đơn ${inv.code} — ${inv.customer.name}`,
          referenceType: 'SALES_INVOICE',
          referenceId: inv.id,
          referenceCode: inv.code,
          createdById: viewer.id,
          notes: input.notes ?? null,
        },
        include: { account: { select: { code: true, name: true, type: true } } },
      });

      if (input.autoPost) {
        const posted = await this.postVoucherInTx(tx, viewer, created.id);
        const nextPaid = Math.min(Number(inv.totalVnd), Number(inv.paidVnd) + amountVnd);
        await tx.salesInvoice.update({
          where: { id: inv.id },
          data: {
            paidVnd: BigInt(nextPaid),
            status: nextPaid >= Number(inv.totalVnd) ? 'PAID' : 'PARTIAL',
          },
        });
        return posted;
      }

      return created;
    });

    return { ok: true as const, voucher: this.serializeVoucher(voucher) };
  }

  async createVoucherFromPurchaseOrder(viewer: ScopeViewer, poId: string, raw: unknown) {
    this.assertFinanceWriteRole(viewer);
    const input = parseOrBadRequest(CreateLinkedVoucherSchema, raw ?? {});
    const tenantId = this.tenantIdOf(viewer);

    const voucher = await this.prisma.runAsUser(viewer, async (tx) => {
      const po = await tx.purchaseOrder.findUnique({
        where: { id: poId },
        include: { supplier: { select: { name: true } },purchaseRequest:{select:{projectId:true}} },
      });
      if (!po) throw error('NOT_FOUND', 'Không tìm thấy đơn mua hàng QSupply.', HttpStatus.NOT_FOUND);
      if (po.status === 'CANCELLED') {
        throw error('CONFLICT', 'Không thể chi tiền cho đơn mua hàng đã hủy.', HttpStatus.CONFLICT);
      }

      const amountVnd = input.amountVnd ?? Number(po.totalVnd);
      if (amountVnd <= 0) {
        throw error('VALIDATION_ERROR', 'Giá trị đơn mua hàng phải lớn hơn 0.', HttpStatus.BAD_REQUEST);
      }

      const accountId = await this.resolveAccountIdInTx(tx, viewer, input.accountId);
      const created = await tx.cashVoucher.create({
        data: {
          tenantId,
          code: generateCode('PC'),
          type: 'PAYMENT',
          status: 'DRAFT',
          accountId,
          amountVnd: BigInt(amountVnd),
          category: 'Thanh toán NCC (QSupply)',
          counterpartyName: po.supplier.name,
          description: `Thanh toán đơn mua hàng ${po.code} — ${po.supplier.name}`,
          projectId: po.purchaseRequest?.projectId ?? null,
          referenceType: 'PURCHASE_ORDER',
          referenceId: po.id,
          referenceCode: po.code,
          createdById: viewer.id,
          notes: input.notes ?? null,
        },
        include: { account: { select: { code: true, name: true, type: true } } },
      });

      return input.autoPost ? this.postVoucherInTx(tx, viewer, created.id) : created;
    });

    return { ok: true as const, voucher: this.serializeVoucher(voucher) };
  }

  async createVoucherFromPayrollPeriod(viewer: ScopeViewer, periodId: string, raw: unknown) {
    this.assertFinanceWriteRole(viewer);
    const input = parseOrBadRequest(CreateLinkedVoucherSchema, raw ?? {});
    const tenantId = this.tenantIdOf(viewer);

    const voucher = await this.prisma.runAsUser(viewer, async (tx) => {
      const period = await tx.hrmPayrollPeriod.findUnique({ where: { id: periodId } });
      if (!period) throw error('NOT_FOUND', 'Không tìm thấy kỳ bảng lương QHRM.', HttpStatus.NOT_FOUND);
      if (period.status === 'DRAFT') {
        throw error('CONFLICT', 'Bảng lương chưa chốt (FINALIZED), chưa thể lập phiếu chi lương.', HttpStatus.CONFLICT);
      }

      const amountVnd = input.amountVnd ?? Number(period.totalNetVnd);
      if (amountVnd <= 0) {
        throw error('VALIDATION_ERROR', 'Tổng thực lĩnh bảng lương phải lớn hơn 0.', HttpStatus.BAD_REQUEST);
      }

      const accountId = await this.resolveAccountIdInTx(tx, viewer, input.accountId);
      const created = await tx.cashVoucher.create({
        data: {
          tenantId,
          code: generateCode('PC'),
          type: 'PAYMENT',
          status: 'DRAFT',
          accountId,
          amountVnd: BigInt(amountVnd),
          category: 'Chi trả lương (QHRM)',
          counterpartyName: 'Tập thể nhân sự công ty',
          description: `Chi trả lương kỳ ${period.month}`,
          referenceType: 'PAYROLL_PERIOD',
          referenceId: period.id,
          referenceCode: `LUONG-${period.month}`,
          createdById: viewer.id,
          notes: input.notes ?? null,
        },
        include: { account: { select: { code: true, name: true, type: true } } },
      });

      return input.autoPost ? this.postVoucherInTx(tx, viewer, created.id) : created;
    });

    return { ok: true as const, voucher: this.serializeVoucher(voucher) };
  }
}
