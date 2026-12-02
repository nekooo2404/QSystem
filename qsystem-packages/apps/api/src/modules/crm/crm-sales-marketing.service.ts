import { HttpException, HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import type {
  MarketingCampaignStatus,
  Prisma,
  SalesInvoiceStatus,
  SalesOrderStatus,
  SalesQuoteStatus,
} from '@prisma/client';
import {
  CreateMarketingCampaignSchema,
  CreateSalesInvoiceSchema,
  CreateSalesOrderSchema,
  CreateSalesQuoteSchema,
  RecordSalesInvoicePaymentSchema,
  UpdateMarketingCampaignSchema,
  UpdateSalesOrderStatusSchema,
  UpdateSalesQuoteSchema,
  type SalesLineItemInput,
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

function parseOptionalDate(raw: string | null | undefined): Date | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  const d = new Date(trimmed.length === 10 ? `${trimmed}T00:00:00.000Z` : trimmed);
  return Number.isNaN(d.getTime()) ? null : d;
}

function generateCode(prefix: string): string {
  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const suffix = String(Math.floor(1000 + Math.random() * 9000));
  return `${prefix}-${ym}-${suffix}`;
}

function computeLineTotals(items: SalesLineItemInput[], taxRatePercent: number) {
  const normalized = items.map((item) => {
    const gross = Math.round(item.quantity * item.unitPriceVnd);
    const discount = Math.min(gross, Math.max(0, item.discountVnd ?? 0));
    const totalVnd = Math.max(0, gross - discount);
    return {
      name: item.name,
      sku: item.sku ?? null,
      quantity: item.quantity,
      unitPriceVnd: item.unitPriceVnd,
      discountVnd: discount,
      totalVnd,
    };
  });
  const subtotalVnd = normalized.reduce((acc, item) => acc + item.totalVnd, 0);
  const taxVnd = Math.round((subtotalVnd * Math.max(0, taxRatePercent)) / 100);
  const totalVnd = subtotalVnd + taxVnd;
  return { normalized, subtotalVnd, taxVnd, totalVnd };
}

@Injectable()
export class CrmSalesMarketingService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Optional() @Inject(OutboxService) private readonly outbox?: OutboxService,
  ) {}

  private tenantIdOf(viewer: ScopeViewer): string {
    return viewer.tenantId ?? DEFAULT_TENANT_ID;
  }

  private assertMarketingRole(viewer: ScopeViewer) {
    if (viewer.role !== 'DIRECTOR' && viewer.role !== 'MANAGER' && viewer.role !== 'MARKETER') {
      throw error('FORBIDDEN', 'Chỉ Giám đốc, Quản lý hoặc Marketing được phép truy cập chiến dịch', HttpStatus.FORBIDDEN);
    }
  }

  private assertSalesReadRole(viewer: ScopeViewer) {
    if (
      viewer.role !== 'DIRECTOR' &&
      viewer.role !== 'MANAGER' &&
      viewer.role !== 'ACCOUNTANT' &&
      viewer.role !== 'WAREHOUSE'
    ) {
      throw error('FORBIDDEN', 'Bạn không có quyền xem chứng từ bán hàng', HttpStatus.FORBIDDEN);
    }
  }

  private assertSalesWriteRole(viewer: ScopeViewer) {
    if (viewer.role !== 'DIRECTOR' && viewer.role !== 'MANAGER') {
      throw error('FORBIDDEN', 'Chỉ Giám đốc hoặc Quản lý được phép lập và chỉnh sửa báo giá/đơn hàng', HttpStatus.FORBIDDEN);
    }
  }

  private assertInvoiceWriteRole(viewer: ScopeViewer) {
    if (viewer.role !== 'DIRECTOR' && viewer.role !== 'MANAGER' && viewer.role !== 'ACCOUNTANT') {
      throw error('FORBIDDEN', 'Chỉ Giám đốc, Quản lý hoặc Kế toán được quản lý hóa đơn bán hàng', HttpStatus.FORBIDDEN);
    }
  }

  // =========================================================================
  // 1. MARKETING CAMPAIGNS (with live Lead, Deal & ROI calculation)
  // =========================================================================

  async listCampaigns(viewer: ScopeViewer, query?: { status?: MarketingCampaignStatus; q?: string }) {
    this.assertMarketingRole(viewer);
    const q = query?.q?.trim();

    const rows = await this.prisma.runAsUser(viewer, (tx) =>
      tx.marketingCampaign.findMany({
        where: {
          ...(query?.status ? { status: query.status } : {}),
          ...(q
            ? {
                OR: [
                  { code: { contains: q, mode: 'insensitive' } },
                  { name: { contains: q, mode: 'insensitive' } },
                  { utmCampaign: { contains: q, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        include: {
          customers: { select: { id: true } },
          deals: { select: { id: true, stage: true, amountCents: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    );

    const items = rows.map((row) => {
      const budgetVnd = Number(row.budgetVnd);
      const spentVnd = Number(row.spentVnd);
      const leadsCount = row.customers.length;
      const dealsCount = row.deals.length;
      const wonDeals = row.deals.filter((d) => d.stage === 'Chốt thành công');
      const wonDealsCount = wonDeals.length;
      const wonRevenueVnd = wonDeals.reduce((sum, d) => sum + Math.round(Number(d.amountCents) / 100), 0);
      const roiPercent =
        spentVnd > 0 ? Math.round(((wonRevenueVnd - spentVnd) / spentVnd) * 100) : null;

      return {
        id: row.id,
        code: row.code,
        name: row.name,
        channel: row.channel,
        status: row.status,
        budgetVnd,
        spentVnd,
        startDate: row.startDate ? row.startDate.toISOString() : null,
        endDate: row.endDate ? row.endDate.toISOString() : null,
        utmCampaign: row.utmCampaign,
        description: row.description,
        ownerId: row.ownerId,
        leadsCount,
        dealsCount,
        wonDealsCount,
        wonRevenueVnd,
        roiPercent,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });

    return { items };
  }

  async createCampaign(viewer: ScopeViewer, raw: unknown) {
    this.assertMarketingRole(viewer);
    const input = parseOrBadRequest(CreateMarketingCampaignSchema, raw);
    const tenantId = this.tenantIdOf(viewer);
    const code = input.code?.trim().toUpperCase() || generateCode('MKT');

    const created = await this.prisma.runAsUser(viewer, async (tx) => {
      const row = await tx.marketingCampaign.create({
        data: {
          tenantId,
          code,
          name: input.name,
          channel: input.channel,
          status: input.status,
          budgetVnd: BigInt(input.budgetVnd),
          spentVnd: BigInt(input.spentVnd),
          startDate: parseOptionalDate(input.startDate),
          endDate: parseOptionalDate(input.endDate),
          utmCampaign: input.utmCampaign ?? null,
          description: input.description ?? null,
          ownerId: viewer.id,
        },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'MarketingCampaign',
        entityId: row.id,
        newData: { code: row.code, name: row.name, channel: row.channel, budgetVnd: input.budgetVnd },
      });
      return row;
    });

    return {
      ok: true as const,
      campaign: {
        id: created.id,
        code: created.code,
        name: created.name,
        channel: created.channel,
        status: created.status,
        budgetVnd: Number(created.budgetVnd),
        spentVnd: Number(created.spentVnd),
        startDate: created.startDate ? created.startDate.toISOString() : null,
        endDate: created.endDate ? created.endDate.toISOString() : null,
        utmCampaign: created.utmCampaign,
        description: created.description,
        ownerId: created.ownerId,
        leadsCount: 0,
        dealsCount: 0,
        wonDealsCount: 0,
        wonRevenueVnd: 0,
        roiPercent: null,
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
      },
    };
  }

  async updateCampaign(viewer: ScopeViewer, id: string, raw: unknown) {
    this.assertMarketingRole(viewer);
    const input = parseOrBadRequest(UpdateMarketingCampaignSchema, raw);

    const updated = await this.prisma.runAsUser(viewer, async (tx) => {
      const existing = await tx.marketingCampaign.findUnique({ where: { id } });
      if (!existing) {
        throw error('NOT_FOUND', 'Không tìm thấy chiến dịch marketing', HttpStatus.NOT_FOUND);
      }
      const row = await tx.marketingCampaign.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.channel !== undefined ? { channel: input.channel } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.budgetVnd !== undefined ? { budgetVnd: BigInt(input.budgetVnd) } : {}),
          ...(input.spentVnd !== undefined ? { spentVnd: BigInt(input.spentVnd) } : {}),
          ...(input.startDate !== undefined ? { startDate: parseOptionalDate(input.startDate) } : {}),
          ...(input.endDate !== undefined ? { endDate: parseOptionalDate(input.endDate) } : {}),
          ...(input.utmCampaign !== undefined ? { utmCampaign: input.utmCampaign } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
        },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'UPDATE',
        entity: 'MarketingCampaign',
        entityId: row.id,
        newData: { status: row.status, spentVnd: Number(row.spentVnd) },
      });
      return row;
    });

    return {
      ok: true as const,
      campaign: {
        id: updated.id,
        code: updated.code,
        name: updated.name,
        channel: updated.channel,
        status: updated.status,
        budgetVnd: Number(updated.budgetVnd),
        spentVnd: Number(updated.spentVnd),
        startDate: updated.startDate ? updated.startDate.toISOString() : null,
        endDate: updated.endDate ? updated.endDate.toISOString() : null,
        utmCampaign: updated.utmCampaign,
        description: updated.description,
      },
    };
  }

  async deleteCampaign(viewer: ScopeViewer, id: string) {
    this.assertMarketingRole(viewer);
    await this.prisma.runAsUser(viewer, async (tx) => {
      const existing = await tx.marketingCampaign.findUnique({ where: { id } });
      if (!existing) {
        throw error('NOT_FOUND', 'Không tìm thấy chiến dịch marketing', HttpStatus.NOT_FOUND);
      }
      await tx.marketingCampaign.delete({ where: { id } });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'DELETE',
        entity: 'MarketingCampaign',
        entityId: id,
        oldData: { code: existing.code, name: existing.name },
      });
    });
    return { ok: true as const };
  }

  // =========================================================================
  // 2. SALES QUOTES (Báo giá)
  // =========================================================================

  async listQuotes(viewer: ScopeViewer, query?: { status?: SalesQuoteStatus; q?: string }) {
    this.assertSalesReadRole(viewer);
    const q = query?.q?.trim();

    const rows = await this.prisma.runAsUser(viewer, (tx) =>
      tx.salesQuote.findMany({
        where: {
          ...(query?.status ? { status: query.status } : {}),
          ...(q
            ? {
                OR: [
                  { code: { contains: q, mode: 'insensitive' } },
                  { title: { contains: q, mode: 'insensitive' } },
                  { customer: { name: { contains: q, mode: 'insensitive' } } },
                ],
              }
            : {}),
        },
        include: {
          customer: { select: { id: true, code: true, name: true } },
          deal: { select: { id: true, code: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    );

    return {
      items: rows.map((row) => ({
        id: row.id,
        code: row.code,
        customerId: row.customerId,
        customerName: row.customer.name,
        dealId: row.dealId,
        dealName: row.deal?.name ?? null,
        title: row.title,
        status: row.status,
        items: Array.isArray(row.items) ? row.items : [],
        subtotalVnd: Number(row.subtotalVnd),
        taxVnd: Number(row.taxVnd),
        totalVnd: Number(row.totalVnd),
        validUntil: row.validUntil ? row.validUntil.toISOString() : null,
        notes: row.notes,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
    };
  }

  async createQuote(viewer: ScopeViewer, raw: unknown) {
    this.assertSalesWriteRole(viewer);
    const input = parseOrBadRequest(CreateSalesQuoteSchema, raw);
    const tenantId = this.tenantIdOf(viewer);
    const { normalized, subtotalVnd, taxVnd, totalVnd } = computeLineTotals(
      input.items,
      input.taxRatePercent,
    );

    const row = await this.prisma.runAsUser(viewer, async (tx) => {
      const created = await tx.salesQuote.create({
        data: {
          tenantId,
          code: generateCode('BG'),
          customerId: input.customerId,
          dealId: input.dealId ?? null,
          title: input.title,
          status: input.status,
          items: normalized as unknown as Prisma.InputJsonValue,
          subtotalVnd: BigInt(subtotalVnd),
          taxVnd: BigInt(taxVnd),
          totalVnd: BigInt(totalVnd),
          validUntil: parseOptionalDate(input.validUntil),
          notes: input.notes ?? null,
          ownerId: viewer.id,
        },
        include: {
          customer: { select: { id: true, code: true, name: true } },
          deal: { select: { id: true, code: true, name: true } },
        },
      });

      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'SalesQuote',
        entityId: created.id,
        newData: { code: created.code, customerId: created.customerId, totalVnd },
      });
      return created;
    });

    return {
      ok: true as const,
      quote: {
        id: row.id,
        code: row.code,
        customerId: row.customerId,
        customerName: row.customer.name,
        dealId: row.dealId,
        dealName: row.deal?.name ?? null,
        title: row.title,
        status: row.status,
        items: normalized,
        subtotalVnd,
        taxVnd,
        totalVnd,
        validUntil: row.validUntil ? row.validUntil.toISOString() : null,
        notes: row.notes,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      },
    };
  }

  async updateQuote(viewer: ScopeViewer, id: string, raw: unknown) {
    this.assertSalesWriteRole(viewer);
    const input = parseOrBadRequest(UpdateSalesQuoteSchema, raw);

    const row = await this.prisma.runAsUser(viewer, async (tx) => {
      const existing = await tx.salesQuote.findUnique({ where: { id } });
      if (!existing) {
        throw error('NOT_FOUND', 'Không tìm thấy báo giá', HttpStatus.NOT_FOUND);
      }

      let totals: ReturnType<typeof computeLineTotals> | null = null;
      if (input.items) {
        totals = computeLineTotals(input.items, input.taxRatePercent ?? 10);
      }

      const updated = await tx.salesQuote.update({
        where: { id },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.validUntil !== undefined ? { validUntil: parseOptionalDate(input.validUntil) } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          ...(totals
            ? {
                items: totals.normalized as unknown as Prisma.InputJsonValue,
                subtotalVnd: BigInt(totals.subtotalVnd),
                taxVnd: BigInt(totals.taxVnd),
                totalVnd: BigInt(totals.totalVnd),
              }
            : {}),
        },
        include: {
          customer: { select: { id: true, code: true, name: true } },
          deal: { select: { id: true, code: true, name: true } },
        },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'UPDATE',
        entity: 'SalesQuote',
        entityId: updated.id,
        newData: { status: updated.status, totalVnd: Number(updated.totalVnd) },
      });
      return updated;
    });

    return {
      ok: true as const,
      quote: {
        id: row.id,
        code: row.code,
        customerId: row.customerId,
        customerName: row.customer.name,
        dealId: row.dealId,
        dealName: row.deal?.name ?? null,
        title: row.title,
        status: row.status,
        items: Array.isArray(row.items) ? row.items : [],
        subtotalVnd: Number(row.subtotalVnd),
        taxVnd: Number(row.taxVnd),
        totalVnd: Number(row.totalVnd),
        validUntil: row.validUntil ? row.validUntil.toISOString() : null,
        notes: row.notes,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      },
    };
  }

  /** 1-click conversion: Quote -> Confirmed Sales Order */
  async convertQuoteToOrder(viewer: ScopeViewer, quoteId: string) {
    this.assertSalesWriteRole(viewer);
    const tenantId = this.tenantIdOf(viewer);

    const order = await this.prisma.runAsUser(viewer, async (tx) => {
      const quote = await tx.salesQuote.findUnique({
        where: { id: quoteId },
      });
      if (!quote) {
        throw error('NOT_FOUND', 'Không tìm thấy báo giá để chuyển đổi', HttpStatus.NOT_FOUND);
      }
      if (quote.status === 'REJECTED' || quote.status === 'EXPIRED') {
        throw error('CONFLICT', 'Báo giá đã bị từ chối hoặc hết hạn', HttpStatus.CONFLICT);
      }

      await tx.salesQuote.update({
        where: { id: quoteId },
        data: { status: 'ACCEPTED' },
      });

      const created = await tx.salesOrder.create({
        data: {
          tenantId,
          code: generateCode('DH'),
          customerId: quote.customerId,
          dealId: quote.dealId,
          quoteId: quote.id,
          title: quote.title,
          status: 'CONFIRMED',
          items: quote.items as Prisma.InputJsonValue,
          subtotalVnd: quote.subtotalVnd,
          taxVnd: quote.taxVnd,
          totalVnd: quote.totalVnd,
          notes: quote.notes,
          ownerId: viewer.id,
        },
        include: {
          customer: { select: { id: true, code: true, name: true } },
          quote: { select: { id: true, code: true } },
        },
      });

      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CONVERT_QUOTE_TO_ORDER',
        entity: 'SalesOrder',
        entityId: created.id,
        newData: { orderCode: created.code, quoteId, totalVnd: Number(created.totalVnd) },
      });

      if (this.outbox) {
        await this.outbox.publishInTx(tx, 'SalesOrderConfirmed.v1', {
          aggregateType: 'SalesOrder',
          aggregateId: created.id,
          actorId: viewer.id,
          payload: {
            orderId: created.id,
            code: created.code,
            customerId: created.customerId,
            totalVnd: Number(created.totalVnd),
            actorId: viewer.id,
          },
        });
      }

      return created;
    });

    return {
      ok: true as const,
      order: {
        id: order.id,
        code: order.code,
        customerId: order.customerId,
        customerName: order.customer.name,
        dealId: order.dealId,
        quoteId: order.quoteId,
        quoteCode: order.quote?.code ?? null,
        title: order.title,
        status: order.status,
        items: Array.isArray(order.items) ? order.items : [],
        subtotalVnd: Number(order.subtotalVnd),
        taxVnd: Number(order.taxVnd),
        totalVnd: Number(order.totalVnd),
        orderDate: order.orderDate.toISOString(),
        expectedDeliveryDate: order.expectedDeliveryDate ? order.expectedDeliveryDate.toISOString() : null,
        notes: order.notes,
        createdAt: order.createdAt.toISOString(),
      },
    };
  }

  // =========================================================================
  // 3. SALES ORDERS (Đơn bán hàng)
  // =========================================================================

  async listOrders(viewer: ScopeViewer, query?: { status?: SalesOrderStatus; q?: string }) {
    this.assertSalesReadRole(viewer);
    const q = query?.q?.trim();

    const rows = await this.prisma.runAsUser(viewer, (tx) =>
      tx.salesOrder.findMany({
        where: {
          ...(query?.status ? { status: query.status } : {}),
          ...(q
            ? {
                OR: [
                  { code: { contains: q, mode: 'insensitive' } },
                  { title: { contains: q, mode: 'insensitive' } },
                  { customer: { name: { contains: q, mode: 'insensitive' } } },
                ],
              }
            : {}),
        },
        include: {
          customer: { select: { id: true, code: true, name: true } },
          quote: { select: { id: true, code: true } },
          invoices: { select: { id: true, code: true, status: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    );

    return {
      items: rows.map((row) => ({
        id: row.id,
        code: row.code,
        customerId: row.customerId,
        customerName: row.customer.name,
        dealId: row.dealId,
        quoteId: row.quoteId,
        quoteCode: row.quote?.code ?? null,
        title: row.title,
        status: row.status,
        items: Array.isArray(row.items) ? row.items : [],
        subtotalVnd: Number(row.subtotalVnd),
        taxVnd: Number(row.taxVnd),
        totalVnd: Number(row.totalVnd),
        orderDate: row.orderDate.toISOString(),
        expectedDeliveryDate: row.expectedDeliveryDate ? row.expectedDeliveryDate.toISOString() : null,
        notes: row.notes,
        invoiceCount: row.invoices.length,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  async createOrder(viewer: ScopeViewer, raw: unknown) {
    this.assertSalesWriteRole(viewer);
    const input = parseOrBadRequest(CreateSalesOrderSchema, raw);
    const tenantId = this.tenantIdOf(viewer);
    const { normalized, subtotalVnd, taxVnd, totalVnd } = computeLineTotals(
      input.items,
      input.taxRatePercent,
    );

    const row = await this.prisma.runAsUser(viewer, async (tx) => {
      const created = await tx.salesOrder.create({
        data: {
          tenantId,
          code: generateCode('DH'),
          customerId: input.customerId,
          dealId: input.dealId ?? null,
          quoteId: input.quoteId ?? null,
          title: input.title,
          status: input.status,
          items: normalized as unknown as Prisma.InputJsonValue,
          subtotalVnd: BigInt(subtotalVnd),
          taxVnd: BigInt(taxVnd),
          totalVnd: BigInt(totalVnd),
          expectedDeliveryDate: parseOptionalDate(input.expectedDeliveryDate),
          notes: input.notes ?? null,
          ownerId: viewer.id,
        },
        include: {
          customer: { select: { id: true, code: true, name: true } },
        },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'SalesOrder',
        entityId: created.id,
        newData: { code: created.code, totalVnd },
      });
      if (created.status === 'CONFIRMED' && this.outbox) {
        await this.outbox.publishInTx(tx, 'SalesOrderConfirmed.v1', {
          aggregateType: 'SalesOrder',
          aggregateId: created.id,
          actorId: viewer.id,
          payload: {
            orderId: created.id,
            code: created.code,
            customerId: created.customerId,
            totalVnd,
            actorId: viewer.id,
          },
        });
      }
      return created;
    });

    return {
      ok: true as const,
      order: {
        id: row.id,
        code: row.code,
        customerId: row.customerId,
        customerName: row.customer.name,
        dealId: row.dealId,
        quoteId: row.quoteId,
        quoteCode: null,
        title: row.title,
        status: row.status,
        items: normalized,
        subtotalVnd,
        taxVnd,
        totalVnd,
        orderDate: row.orderDate.toISOString(),
        expectedDeliveryDate: row.expectedDeliveryDate ? row.expectedDeliveryDate.toISOString() : null,
        notes: row.notes,
        invoiceCount: 0,
        createdAt: row.createdAt.toISOString(),
      },
    };
  }

  async updateOrderStatus(viewer: ScopeViewer, id: string, raw: unknown) {
    this.assertSalesWriteRole(viewer);
    const input = parseOrBadRequest(UpdateSalesOrderStatusSchema, raw);

    const updated = await this.prisma.runAsUser(viewer, async (tx) => {
      const existing = await tx.salesOrder.findUnique({ where: { id } });
      if (!existing) {
        throw error('NOT_FOUND', 'Không tìm thấy đơn bán hàng', HttpStatus.NOT_FOUND);
      }
      const row = await tx.salesOrder.update({
        where: { id },
        data: {
          status: input.status,
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
        },
        include: {
          customer: { select: { id: true, code: true, name: true } },
        },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'UPDATE_STATUS',
        entity: 'SalesOrder',
        entityId: row.id,
        oldData: { status: existing.status },
        newData: { status: row.status },
      });
      if (existing.status !== 'CONFIRMED' && row.status === 'CONFIRMED' && this.outbox) {
        await this.outbox.publishInTx(tx, 'SalesOrderConfirmed.v1', {
          aggregateType: 'SalesOrder',
          aggregateId: row.id,
          actorId: viewer.id,
          payload: {
            orderId: row.id,
            code: row.code,
            customerId: row.customerId,
            totalVnd: Number(row.totalVnd),
            actorId: viewer.id,
          },
        });
      }
      return row;
    });

    return {
      ok: true as const,
      order: {
        id: updated.id,
        code: updated.code,
        status: updated.status,
        totalVnd: Number(updated.totalVnd),
      },
    };
  }

  /** 1-click conversion: Sales Order -> Sales Invoice */
  async createInvoiceFromOrder(viewer: ScopeViewer, orderId: string, raw?: { dueAt?: string | null }) {
    this.assertInvoiceWriteRole(viewer);
    const tenantId = this.tenantIdOf(viewer);

    const inv = await this.prisma.runAsUser(viewer, async (tx) => {
      const order = await tx.salesOrder.findUnique({ where: { id: orderId } });
      if (!order) {
        throw error('NOT_FOUND', 'Không tìm thấy đơn bán hàng', HttpStatus.NOT_FOUND);
      }
      if (order.status === 'CANCELLED') {
        throw error('CONFLICT', 'Không thể xuất hóa đơn cho đơn hàng đã hủy', HttpStatus.CONFLICT);
      }

      const created = await tx.salesInvoice.create({
        data: {
          tenantId,
          code: generateCode('HD'),
          customerId: order.customerId,
          orderId: order.id,
          title: `Hóa đơn cho ${order.code} · ${order.title}`,
          status: 'UNPAID',
          totalVnd: order.totalVnd,
          paidVnd: BigInt(0),
          dueAt: parseOptionalDate(raw?.dueAt) ?? new Date(Date.now() + 14 * 86_400_000),
          ownerId: viewer.id,
        },
        include: {
          customer: { select: { id: true, code: true, name: true } },
          order: { select: { id: true, code: true } },
        },
      });

      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE_FROM_ORDER',
        entity: 'SalesInvoice',
        entityId: created.id,
        newData: { invoiceCode: created.code, orderId, totalVnd: Number(created.totalVnd) },
      });
      return created;
    });

    return {
      ok: true as const,
      invoice: {
        id: inv.id,
        code: inv.code,
        customerId: inv.customerId,
        customerName: inv.customer.name,
        orderId: inv.orderId,
        orderCode: inv.order?.code ?? null,
        title: inv.title,
        status: inv.status,
        totalVnd: Number(inv.totalVnd),
        paidVnd: Number(inv.paidVnd),
        remainingVnd: Number(inv.totalVnd - inv.paidVnd),
        issuedAt: inv.issuedAt.toISOString(),
        dueAt: inv.dueAt ? inv.dueAt.toISOString() : null,
        paidAt: inv.paidAt ? inv.paidAt.toISOString() : null,
        notes: inv.notes,
      },
    };
  }

  // =========================================================================
  // 4. SALES INVOICES & PAYMENTS (Hóa đơn & Thu tiền công nợ)
  // =========================================================================

  async listInvoices(viewer: ScopeViewer, query?: { status?: SalesInvoiceStatus; q?: string }) {
    this.assertSalesReadRole(viewer);
    const q = query?.q?.trim();

    const rows = await this.prisma.runAsUser(viewer, (tx) =>
      tx.salesInvoice.findMany({
        where: {
          ...(query?.status ? { status: query.status } : {}),
          ...(q
            ? {
                OR: [
                  { code: { contains: q, mode: 'insensitive' } },
                  { title: { contains: q, mode: 'insensitive' } },
                  { customer: { name: { contains: q, mode: 'insensitive' } } },
                ],
              }
            : {}),
        },
        include: {
          customer: { select: { id: true, code: true, name: true } },
          order: { select: { id: true, code: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    );

    return {
      items: rows.map((row) => ({
        id: row.id,
        code: row.code,
        customerId: row.customerId,
        customerName: row.customer.name,
        orderId: row.orderId,
        orderCode: row.order?.code ?? null,
        title: row.title,
        status: row.status,
        totalVnd: Number(row.totalVnd),
        paidVnd: Number(row.paidVnd),
        remainingVnd: Math.max(0, Number(row.totalVnd - row.paidVnd)),
        issuedAt: row.issuedAt.toISOString(),
        dueAt: row.dueAt ? row.dueAt.toISOString() : null,
        paidAt: row.paidAt ? row.paidAt.toISOString() : null,
        notes: row.notes,
      })),
    };
  }

  async createInvoice(viewer: ScopeViewer, raw: unknown) {
    this.assertInvoiceWriteRole(viewer);
    const input = parseOrBadRequest(CreateSalesInvoiceSchema, raw);
    const tenantId = this.tenantIdOf(viewer);

    const inv = await this.prisma.runAsUser(viewer, async (tx) => {
      const created = await tx.salesInvoice.create({
        data: {
          tenantId,
          code: generateCode('HD'),
          customerId: input.customerId,
          orderId: input.orderId ?? null,
          title: input.title,
          status: 'UNPAID',
          totalVnd: BigInt(input.totalVnd),
          paidVnd: BigInt(0),
          dueAt: parseOptionalDate(input.dueAt),
          notes: input.notes ?? null,
          ownerId: viewer.id,
        },
        include: {
          customer: { select: { id: true, code: true, name: true } },
          order: { select: { id: true, code: true } },
        },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'SalesInvoice',
        entityId: created.id,
        newData: { code: created.code, totalVnd: input.totalVnd },
      });
      return created;
    });

    return {
      ok: true as const,
      invoice: {
        id: inv.id,
        code: inv.code,
        customerId: inv.customerId,
        customerName: inv.customer.name,
        orderId: inv.orderId,
        orderCode: inv.order?.code ?? null,
        title: inv.title,
        status: inv.status,
        totalVnd: Number(inv.totalVnd),
        paidVnd: 0,
        remainingVnd: Number(inv.totalVnd),
        issuedAt: inv.issuedAt.toISOString(),
        dueAt: inv.dueAt ? inv.dueAt.toISOString() : null,
        paidAt: null,
        notes: inv.notes,
      },
    };
  }

  async recordInvoicePayment(viewer: ScopeViewer, id: string, raw: unknown) {
    this.assertInvoiceWriteRole(viewer);
    const input = parseOrBadRequest(RecordSalesInvoicePaymentSchema, raw);

    const updated = await this.prisma.runAsUser(viewer, async (tx) => {
      const existing = await tx.salesInvoice.findUnique({ where: { id } });
      if (!existing) {
        throw error('NOT_FOUND', 'Không tìm thấy hóa đơn bán hàng', HttpStatus.NOT_FOUND);
      }
      if (existing.status === 'CANCELLED' || existing.status === 'PAID') {
        throw error('CONFLICT', 'Hóa đơn đã thanh toán đủ hoặc đã hủy', HttpStatus.CONFLICT);
      }

      const nextPaid = existing.paidVnd + BigInt(input.amountVnd);
      if (nextPaid > existing.totalVnd) {
        throw error(
          'INVALID_INPUT',
          `Số tiền thanh toán vượt quá công nợ còn lại (${Number(existing.totalVnd - existing.paidVnd)} ₫)`,
          HttpStatus.BAD_REQUEST,
        );
      }

      const isFullyPaid = nextPaid >= existing.totalVnd;
      const nextStatus: 'PARTIAL' | 'PAID' = isFullyPaid ? 'PAID' : 'PARTIAL';
      const now = new Date();

      const row = await tx.salesInvoice.update({
        where: { id },
        data: {
          paidVnd: nextPaid,
          status: nextStatus,
          ...(isFullyPaid ? { paidAt: now } : {}),
          ...(input.notes ? { notes: input.notes } : {}),
        },
        include: {
          customer: { select: { id: true, code: true, name: true } },
          order: { select: { id: true, code: true } },
        },
      });

      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'RECORD_PAYMENT',
        entity: 'SalesInvoice',
        entityId: row.id,
        newData: { amountPaidVnd: input.amountVnd, paidVnd: Number(nextPaid), status: nextStatus },
      });

      if (this.outbox) {
        await this.outbox.publishInTx(tx, 'SalesInvoicePaid.v1', {
          aggregateType: 'SalesInvoice',
          aggregateId: row.id,
          actorId: viewer.id,
          payload: {
            invoiceId: row.id,
            code: row.code,
            customerId: row.customerId,
            amountPaidVnd: input.amountVnd,
            totalPaidVnd: Number(nextPaid),
            totalVnd: Number(row.totalVnd),
            status: nextStatus,
            actorId: viewer.id,
          },
        });
      }

      return row;
    });

    return {
      ok: true as const,
      invoice: {
        id: updated.id,
        code: updated.code,
        customerId: updated.customerId,
        customerName: updated.customer.name,
        orderId: updated.orderId,
        orderCode: updated.order?.code ?? null,
        title: updated.title,
        status: updated.status,
        totalVnd: Number(updated.totalVnd),
        paidVnd: Number(updated.paidVnd),
        remainingVnd: Math.max(0, Number(updated.totalVnd - updated.paidVnd)),
        issuedAt: updated.issuedAt.toISOString(),
        dueAt: updated.dueAt ? updated.dueAt.toISOString() : null,
        paidAt: updated.paidAt ? updated.paidAt.toISOString() : null,
        notes: updated.notes,
      },
    };
  }
}
