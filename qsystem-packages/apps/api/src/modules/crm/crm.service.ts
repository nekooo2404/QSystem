import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  Prisma,
  type CrmCustomer as PrismaCrmCustomer,
} from '@prisma/client';
import { AuditService } from '../../common/audit.service';
import { buildCursorPage, parseCursorOrThrow } from '../../infrastructure/http/pagination.util';
import { OutboxService } from '../../infrastructure/queue/outbox.service';
import { PrismaService, type ScopeViewer } from '../../prisma/prisma.service';
import { assertIsoDate, todayIsoDate } from '../task';

function error(code: string, message: string, status: HttpStatus): HttpException {
  return new HttpException({ code, message }, status);
}

export type CrmSegment = 'enterprise' | 'individual';
export type CrmStage = 'Mới' | 'Tiềm năng' | 'Đàm phán' | 'Đang chăm sóc';
export type CrmOpportunityStage =
  | 'Tiếp cận'
  | 'Khảo sát'
  | 'Báo giá'
  | 'Đàm phán'
  | 'Chốt thành công'
  | 'Thất bại';
export type CrmContactRole =
  | 'Đầu mối chính'
  | 'Đầu mối kỹ thuật'
  | 'Đầu mối thanh toán'
  | 'Liên hệ phụ';
export type CrmContactChannel = 'Điện thoại' | 'Email' | 'Zalo' | 'Gặp trực tiếp';

export interface CrmCustomerRecord {
  id: string;
  code: string;
  name: string;
  email: string;
  industry: string;
  segment: CrmSegment;
  ownerInitials: string;
  ownerName: string;
  ownerTone: 'plum' | 'indigo' | 'slate' | 'teal' | 'cyan';
  stage: CrmStage;
  lastContact: string;
  version: number;
  createdById?: string;
  ownerId?: string;
  departmentId?: string | null;
}

export interface CrmOpportunityRecord {
  id: string;
  code: string;
  name: string;
  customerId: string;
  customerName: string;
  amountVnd: number;
  expectedCloseIso: string;
  stage: CrmOpportunityStage;
  probability: number;
  ownerName: string;
  ownerInitials: string;
  ownerTone: 'plum' | 'indigo' | 'slate' | 'teal' | 'cyan';
  createdAtIso: string;
  closedAtIso?: string;
  notes: string;
  version: number;
}

export interface CrmContactInteractionRecord {
  id: string;
  dateIso: string;
  channel: CrmContactChannel;
  note: string;
  by: string;
}

export interface CrmContactRecord {
  id: string;
  fullName: string;
  jobTitle: string;
  customerId: string;
  customerName: string;
  phone: string;
  email: string;
  contactRole: CrmContactRole;
  channel: CrmContactChannel;
  lastInteractionIso: string;
  ownerName: string;
  ownerInitials: string;
  ownerTone: 'plum' | 'indigo' | 'slate' | 'teal' | 'cyan';
  interactions: CrmContactInteractionRecord[];
  version: number;
}

const VALID_CRM_STAGES = new Set<CrmStage>(['Mới', 'Tiềm năng', 'Đàm phán', 'Đang chăm sóc']);
const VALID_CRM_OPPORTUNITY_STAGES = new Set<CrmOpportunityStage>([
  'Tiếp cận',
  'Khảo sát',
  'Báo giá',
  'Đàm phán',
  'Chốt thành công',
  'Thất bại',
]);
const VALID_CRM_CONTACT_ROLES = new Set<CrmContactRole>([
  'Đầu mối chính',
  'Đầu mối kỹ thuật',
  'Đầu mối thanh toán',
  'Liên hệ phụ',
]);
const VALID_CRM_CONTACT_CHANNELS = new Set<CrmContactChannel>([
  'Điện thoại',
  'Email',
  'Zalo',
  'Gặp trực tiếp',
]);
const CRM_STAGE_PROBABILITY: Record<CrmOpportunityStage, number> = {
  'Tiếp cận': 20,
  'Khảo sát': 35,
  'Báo giá': 55,
  'Đàm phán': 75,
  'Chốt thành công': 100,
  'Thất bại': 0,
};

function crmInitials(name: string, fallback: string): string {
  const letters = name.trim().replace(/[^a-zA-ZÀ-ỹ0-9]/g, '');
  return (letters.slice(0, 2) || fallback).toUpperCase();
}

function ownerInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'MK';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[parts.length - 2][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatTodayVi(): string {
  const now = new Date();
  return `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
}

function parseOptionalCrmDate(value: unknown, field = 'date'): Date | null | undefined {
  if (value === undefined || value === null || value === '') return value === null ? null : undefined;
  if (typeof value !== 'string') {
    throw error('INVALID_INPUT', `Invalid ${field}`, HttpStatus.BAD_REQUEST);
  }
  assertIsoDate(value);
  return new Date(`${value}T00:00:00.000Z`);
}

function formatCrmDate(value: Date | null | undefined): string {
  return value ? value.toISOString().slice(0, 10) : '';
}

function readJsonArray<T>(value: Prisma.JsonValue): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function parseExpectedVersion(rawVersion: unknown, fallback: number): number {
  if (rawVersion === undefined || rawVersion === null) return fallback;
  const parsed = Number(rawVersion);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw error('INVALID_INPUT', 'version must be a positive integer', HttpStatus.BAD_REQUEST);
  }
  return parsed;
}

@Injectable()
export class CrmService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  private client(viewer: ScopeViewer) {
    return this.prisma.forUser(viewer);
  }

  private crmRecord(row: PrismaCrmCustomer): CrmCustomerRecord {
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      email: row.email,
      industry: row.industry,
      segment: row.segment as CrmSegment,
      ownerInitials: row.ownerInitials,
      ownerName: row.ownerName,
      ownerTone: 'indigo',
      stage: row.stage as CrmStage,
      lastContact: row.lastContact,
      version: row.version,
      createdById: row.createdById,
    };
  }

  private async crmOwner(viewer: ScopeViewer, requestedOwnerId: string | undefined) {
    const ownerId = requestedOwnerId ?? viewer.id;
    if (viewer.role === 'EMPLOYEE' && ownerId !== viewer.id) {
      throw error('FORBIDDEN', 'Employees may only own their CRM records', HttpStatus.FORBIDDEN);
    }
    const owner = await this.client(viewer).user.findUnique({
      where: { id: ownerId },
      select: { id: true, name: true },
    });
    if (!owner) throw error('FORBIDDEN', 'CRM owner is outside your scope', HttpStatus.FORBIDDEN);
    return owner;
  }

  async listCustomers(
    viewer: ScopeViewer,
    query?: { q?: string; segment?: string; stage?: string; cursor?: string; limit?: string | number },
  ) {
    const q = typeof query?.q === 'string' ? query.q.trim().toLowerCase() : '';
    const segment = query?.segment === 'enterprise' || query?.segment === 'individual' ? query.segment : null;
    const stage = typeof query?.stage === 'string' && VALID_CRM_STAGES.has(query.stage as CrmStage) ? query.stage : null;

    const where: Prisma.CrmCustomerWhereInput = {
      ...(segment ? { segment } : {}),
      ...(stage ? { stage } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { email: { contains: q, mode: 'insensitive' } },
              { industry: { contains: q, mode: 'insensitive' } },
              { ownerName: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const limit = Math.max(1, Math.min(100, Number(query?.limit ?? 50) || 50));
    const decoded = parseCursorOrThrow(query?.cursor);
    const { rowsPlusOne, total } = await this.prisma.runAsUser(viewer, async (tx) => {
      const [rows, count] = await Promise.all([
        tx.crmCustomer.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: limit + 1,
          ...(decoded ? { cursor: { id: decoded.id }, skip: 1 } : {}),
        }),
        tx.crmCustomer.count({ where }),
      ]);
      return { rowsPlusOne: rows, total: count };
    });
    const page = buildCursorPage(rowsPlusOne, limit, (row) => row.createdAt);
    return {
      items: page.items.map((row) => this.crmRecord(row)),
      total,
      pageInfo: page.pageInfo,
    };
  }

  async createCustomer(viewer: ScopeViewer, raw: unknown) {
    const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const name = typeof payload.name === 'string' ? payload.name.trim() : '';
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw error('INVALID_INPUT', 'Valid customer name and email are required', HttpStatus.BAD_REQUEST);
    }
    const segment: CrmSegment = payload.segment === 'individual' ? 'individual' : 'enterprise';
    const stage: CrmStage =
      typeof payload.stage === 'string' && VALID_CRM_STAGES.has(payload.stage as CrmStage)
        ? (payload.stage as CrmStage)
        : 'Mới';
    const industry = typeof payload.industry === 'string' && payload.industry.trim() ? payload.industry.trim() : 'Dịch vụ';
    const lastContact =
      typeof payload.lastContact === 'string' && payload.lastContact.trim()
        ? payload.lastContact.trim()
        : formatTodayVi();
    const requestedOwnerId = typeof payload.ownerId === 'string' ? payload.ownerId : viewer.id;
    if (viewer.role === 'EMPLOYEE' && requestedOwnerId !== viewer.id) {
      throw error('FORBIDDEN', 'Employees may only own their customers', HttpStatus.FORBIDDEN);
    }
    const owner = await this.client(viewer).user.findUnique({
      where: { id: requestedOwnerId },
      select: { id: true, name: true, departmentId: true },
    });
    if (!owner) throw error('FORBIDDEN', 'Customer owner is outside your scope', HttpStatus.FORBIDDEN);
    const departmentId = typeof payload.departmentId === 'string' ? payload.departmentId : owner.departmentId;
    if (viewer.role === 'MANAGER' && departmentId && !viewer.managedDepartmentIds.includes(departmentId)) {
      throw error('FORBIDDEN', 'Customer department is outside your scope', HttpStatus.FORBIDDEN);
    }
    const verifiedOwnerName = owner.name;
    try {
      const created = await this.prisma.runAsUser(viewer, async (tx) => {
        const row = await tx.crmCustomer.create({
          data: {
            code: crmInitials(name, 'KH'),
            name,
            email,
            industry,
            segment,
            ownerInitials: ownerInitials(verifiedOwnerName),
            ownerName: verifiedOwnerName,
            ownerId: requestedOwnerId,
            stage,
            lastContact,
            createdById: viewer.id,
            departmentId,
            campaignId: typeof payload.campaignId === 'string' && payload.campaignId.trim() ? payload.campaignId.trim() : null,
            tenantId: null,
          },
        });
        await this.audit.writeAuditInTx(tx, {
          actorId: viewer.id,
          action: 'CREATE',
          entity: 'CrmCustomer',
          entityId: row.id,
          newData: { name: row.name, email: row.email, stage: row.stage },
        });
        await this.outbox.publishInTx(tx, 'CrmCustomerCreated.v1', {
          aggregateType: 'CrmCustomer',
          aggregateId: row.id,
          actorId: viewer.id,
          payload: {
            customerId: row.id,
            code: row.code,
            name: row.name,
            email: row.email,
            stage: row.stage,
            ownerId: row.ownerId,
            departmentId: row.departmentId,
          },
        });
        return row;
      });
      return { ok: true as const, customer: this.crmRecord(created) };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw error('CONFLICT', 'Customer email already exists', HttpStatus.CONFLICT);
      }
      throw err;
    }
  }

  async updateCustomer(viewer: ScopeViewer, id: string, raw: unknown) {
    const existing = await this.client(viewer).crmCustomer.findUnique({ where: { id } });
    if (!existing) {
      throw error('NOT_FOUND', 'Customer not found', HttpStatus.NOT_FOUND);
    }
    const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const expectedVersion = parseExpectedVersion(payload.version, existing.version);
    const nextEmail =
      typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : existing.email;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
      throw error('INVALID_INPUT', 'Invalid email address', HttpStatus.BAD_REQUEST);
    }
    const nextName =
      typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : existing.name;
    const nextOwnerId = typeof payload.ownerId === 'string' ? payload.ownerId : existing.ownerId;
    if (viewer.role === 'EMPLOYEE' && (nextOwnerId !== existing.ownerId || nextOwnerId !== viewer.id)) {
      throw error('FORBIDDEN', 'Employees cannot reassign customer ownership', HttpStatus.FORBIDDEN);
    }
    const owner = await this.client(viewer).user.findUnique({
      where: { id: nextOwnerId },
      select: { id: true, name: true, departmentId: true },
    });
    if (!owner) throw error('FORBIDDEN', 'Customer owner is outside your scope', HttpStatus.FORBIDDEN);
    const nextDepartmentId = typeof payload.departmentId === 'string' ? payload.departmentId : existing.departmentId;
    if (viewer.role === 'MANAGER' && nextDepartmentId && !viewer.managedDepartmentIds.includes(nextDepartmentId)) {
      throw error('FORBIDDEN', 'Customer department is outside your scope', HttpStatus.FORBIDDEN);
    }
    const nextOwner = owner.name;
    const nextStage: CrmStage =
      typeof payload.stage === 'string' && VALID_CRM_STAGES.has(payload.stage as CrmStage)
        ? (payload.stage as CrmStage)
        : (existing.stage as CrmStage);
    if (typeof payload.stage === 'string' && !VALID_CRM_STAGES.has(payload.stage as CrmStage)) {
      throw error('INVALID_INPUT', 'Invalid CRM stage', HttpStatus.BAD_REQUEST);
    }
    try {
      const updated = await this.prisma.runAsUser(viewer, async (tx) => {
        const claimed = await tx.crmCustomer.updateMany({
          where: { id, version: expectedVersion },
          data: {
            code: crmInitials(nextName, existing.code),
            name: nextName,
            email: nextEmail,
            industry: typeof payload.industry === 'string' && payload.industry.trim() ? payload.industry.trim() : existing.industry,
            segment: payload.segment === 'individual' || payload.segment === 'enterprise' ? payload.segment : existing.segment,
            ownerName: nextOwner,
            ownerInitials: ownerInitials(nextOwner),
            ownerId: nextOwnerId,
            departmentId: nextDepartmentId,
            stage: nextStage,
            lastContact: typeof payload.lastContact === 'string' && payload.lastContact.trim() ? payload.lastContact.trim() : formatTodayVi(),
            version: { increment: 1 },
          },
        });
        if (claimed.count === 0) {
          throw error('VERSION_CONFLICT', 'Customer was modified by another user', HttpStatus.CONFLICT);
        }
        const row = await tx.crmCustomer.findUniqueOrThrow({ where: { id } });
        await this.audit.writeAuditInTx(tx, {
          actorId: viewer.id,
          action: 'UPDATE',
          entity: 'CrmCustomer',
          entityId: id,
          oldData: { stage: existing.stage, ownerName: existing.ownerName },
          newData: { stage: row.stage, ownerName: row.ownerName },
        });
        return row;
      });
      return { ok: true as const, customer: this.crmRecord(updated) };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw error('CONFLICT', 'Customer email already exists', HttpStatus.CONFLICT);
      }
      throw err;
    }
  }

  async deleteCustomer(viewer: ScopeViewer, id: string) {
    const existing = await this.client(viewer).crmCustomer.findUnique({ where: { id } });
    if (!existing) {
      throw error('NOT_FOUND', 'Customer not found', HttpStatus.NOT_FOUND);
    }
    if (viewer.role === 'EMPLOYEE' && existing.createdById !== viewer.id && existing.ownerId !== viewer.id) {
      throw error('FORBIDDEN', 'Only the customer owner may delete this customer', HttpStatus.FORBIDDEN);
    }
    await this.prisma.runAsUser(viewer, async (tx) => {
      await tx.crmCustomer.delete({ where: { id } });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'DELETE',
        entity: 'CrmCustomer',
        entityId: id,
        oldData: { name: existing.name, email: existing.email },
      });
    });
    return { ok: true as const, id };
  }

  private crmOpportunityRecord(
    row: Prisma.CrmDealGetPayload<{ include: { customer: true } }>,
  ): CrmOpportunityRecord {
    const fallbackCode = `CH-${row.id.slice(-6).toUpperCase()}`;
    return {
      id: row.id,
      code: row.code ?? fallbackCode,
      name: row.name,
      customerId: row.customerId,
      customerName: row.customer.name,
      amountVnd: Math.round(Number(row.amountCents) / 100),
      expectedCloseIso: formatCrmDate(row.closeDate),
      stage: row.stage as CrmOpportunityStage,
      probability: row.probability,
      ownerName: row.ownerName ?? 'Chưa phân công',
      ownerInitials: row.ownerInitials ?? ownerInitials(row.ownerName ?? 'Chưa phân công'),
      ownerTone: 'indigo',
      createdAtIso: row.createdAt.toISOString(),
      ...(row.closedAt ? { closedAtIso: row.closedAt.toISOString() } : {}),
      notes: row.notes,
      version: row.version,
    };
  }

  async listDeals(
    viewer: ScopeViewer,
    query?: {
      q?: string;
      stage?: string;
      ownerId?: string;
      customerId?: string;
      cursor?: string;
      limit?: string | number;
    },
  ) {
    const q = typeof query?.q === 'string' ? query.q.trim() : '';
    const stage = VALID_CRM_OPPORTUNITY_STAGES.has(query?.stage as CrmOpportunityStage)
      ? query?.stage
      : undefined;
    const where: Prisma.CrmDealWhereInput = {
      ...(stage ? { stage } : {}),
      ...(query?.ownerId ? { ownerId: query.ownerId } : {}),
      ...(query?.customerId ? { customerId: query.customerId } : {}),
      ...(q
        ? {
            OR: [
              { code: { contains: q, mode: 'insensitive' } },
              { name: { contains: q, mode: 'insensitive' } },
              { ownerName: { contains: q, mode: 'insensitive' } },
              { customer: { name: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const limit = Math.max(1, Math.min(100, Number(query?.limit ?? 50) || 50));
    const decoded = parseCursorOrThrow(query?.cursor);
    const { rowsPlusOne, total } = await this.prisma.runAsUser(viewer, async (tx) => {
      const [rows, count] = await Promise.all([
        tx.crmDeal.findMany({
          where,
          include: { customer: true },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: limit + 1,
          ...(decoded ? { cursor: { id: decoded.id }, skip: 1 } : {}),
        }),
        tx.crmDeal.count({ where }),
      ]);
      return { rowsPlusOne: rows, total: count };
    });
    const page = buildCursorPage(rowsPlusOne, limit, (row) => row.createdAt);
    return {
      items: page.items.map((row) => this.crmOpportunityRecord(row)),
      total,
      pageInfo: page.pageInfo,
    };
  }

  async createDeal(viewer: ScopeViewer, raw: unknown) {
    const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const name = typeof payload.name === 'string' ? payload.name.trim() : '';
    const customerId = typeof payload.customerId === 'string' ? payload.customerId : '';
    const amountVnd = typeof payload.amountVnd === 'number' ? payload.amountVnd : Number(payload.amountVnd);
    const stage = payload.stage as CrmOpportunityStage;
    if (!name || !customerId || !Number.isFinite(amountVnd) || amountVnd < 0 || !VALID_CRM_OPPORTUNITY_STAGES.has(stage)) {
      throw error('INVALID_INPUT', 'Valid opportunity name, customer, amount and stage are required', HttpStatus.BAD_REQUEST);
    }
    const closeDate = parseOptionalCrmDate(payload.expectedCloseIso, 'expectedCloseIso') ?? null;
    const customer = await this.client(viewer).crmCustomer.findUnique({
      where: { id: customerId },
      include: { deals: false },
    });
    if (!customer) throw error('NOT_FOUND', 'Customer not found', HttpStatus.NOT_FOUND);
    const owner = await this.crmOwner(viewer, typeof payload.ownerId === 'string' ? payload.ownerId : undefined);
    const id = `deal-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const code = typeof payload.code === 'string' && payload.code.trim()
      ? payload.code.trim()
      : `CH-${Date.now().toString().slice(-6)}`;

    const created = await this.prisma.runAsUser(viewer, async (tx) => {
      const row = await tx.crmDeal.create({
        data: {
          id,
          code,
          customerId,
          campaignId: typeof payload.campaignId === 'string' && payload.campaignId.trim() ? payload.campaignId.trim() : customer.campaignId ?? null,
          name,
          amountCents: BigInt(Math.round(amountVnd * 100)),
          currency: 'VND',
          probability:
            typeof payload.probability === 'number'
              ? Math.max(0, Math.min(100, Math.round(payload.probability)))
              : CRM_STAGE_PROBABILITY[stage],
          stage,
          closeDate,
          closedAt: stage === 'Chốt thành công' || stage === 'Thất bại' ? new Date() : null,
          ownerId: owner.id,
          ownerName: owner.name,
          ownerInitials: ownerInitials(owner.name),
          notes: typeof payload.notes === 'string' ? payload.notes.trim() : '',
          tenantId: null,
        },
        include: { customer: true },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'CrmDeal',
        entityId: row.id,
        newData: { name, customerId, stage },
      });
      await this.outbox.publishInTx(tx, 'CrmDealStageChanged.v1', {
        aggregateType: 'CrmDeal',
        aggregateId: row.id,
        actorId: viewer.id,
        payload: {
          dealId: row.id,
          code: row.code ?? code,
          name: row.name,
          customerId: row.customerId,
          previousStage: null,
          nextStage: row.stage,
          amountVnd,
          ownerId: row.ownerId,
        },
      });
      return row;
    });

    const record = this.crmOpportunityRecord(created);
    return { ok: true as const, deal: record, opportunity: record };
  }

  async updateDeal(viewer: ScopeViewer, id: string, raw: unknown) {
    const existing = await this.client(viewer).crmDeal.findUnique({ where: { id }, include: { customer: true } });
    if (!existing) throw error('NOT_FOUND', 'Opportunity not found', HttpStatus.NOT_FOUND);
    const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const expectedVersion = parseExpectedVersion(payload.version, existing.version);
    const nextStage = payload.stage === undefined ? (existing.stage as CrmOpportunityStage) : (payload.stage as CrmOpportunityStage);
    if (!VALID_CRM_OPPORTUNITY_STAGES.has(nextStage)) {
      throw error('INVALID_INPUT', 'Invalid opportunity stage', HttpStatus.BAD_REQUEST);
    }
    const nextAmountVnd = payload.amountVnd === undefined ? Math.round(Number(existing.amountCents) / 100) : Number(payload.amountVnd);
    if (!Number.isFinite(nextAmountVnd) || nextAmountVnd < 0) {
      throw error('INVALID_INPUT', 'Invalid opportunity amount', HttpStatus.BAD_REQUEST);
    }
    const owner = await this.crmOwner(viewer, typeof payload.ownerId === 'string' ? payload.ownerId : existing.ownerId ?? undefined);
    const closeDate =
      payload.expectedCloseIso === undefined
        ? existing.closeDate
        : parseOptionalCrmDate(payload.expectedCloseIso, 'expectedCloseIso') ?? null;

    const updated = await this.prisma.runAsUser(viewer, async (tx) => {
      const claimed = await tx.crmDeal.updateMany({
        where: { id, version: expectedVersion },
        data: {
          ...(typeof payload.name === 'string' && payload.name.trim() ? { name: payload.name.trim() } : {}),
          amountCents: BigInt(Math.round(nextAmountVnd * 100)),
          probability:
            typeof payload.probability === 'number'
              ? Math.max(0, Math.min(100, Math.round(payload.probability)))
              : nextStage !== existing.stage
                ? CRM_STAGE_PROBABILITY[nextStage]
                : existing.probability,
          stage: nextStage,
          closeDate,
          closedAt: nextStage === 'Chốt thành công' || nextStage === 'Thất bại' ? (existing.closedAt ?? new Date()) : null,
          ownerId: owner.id,
          ownerName: owner.name,
          ownerInitials: ownerInitials(owner.name),
          ...(typeof payload.notes === 'string' ? { notes: payload.notes.trim() } : {}),
          version: { increment: 1 },
        },
      });
      if (claimed.count === 0) {
        throw error('VERSION_CONFLICT', 'Deal was modified by another user', HttpStatus.CONFLICT);
      }
      const row = await tx.crmDeal.findUniqueOrThrow({ where: { id }, include: { customer: true } });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'UPDATE',
        entity: 'CrmDeal',
        entityId: id,
        oldData: { stage: existing.stage },
        newData: { stage: row.stage },
      });
      if (row.stage !== existing.stage) {
        await this.outbox.publishInTx(tx, 'CrmDealStageChanged.v1', {
          aggregateType: 'CrmDeal',
          aggregateId: row.id,
          actorId: viewer.id,
          payload: {
            dealId: row.id,
            code: row.code ?? `CH-${row.id.slice(-6).toUpperCase()}`,
            name: row.name,
            customerId: row.customerId,
            previousStage: existing.stage,
            nextStage: row.stage,
            amountVnd: nextAmountVnd,
            ownerId: row.ownerId,
          },
        });
      }
      return row;
    });

    const record = this.crmOpportunityRecord(updated);
    return { ok: true as const, deal: record, opportunity: record };
  }

  async deleteDeal(viewer: ScopeViewer, id: string) {
    const existing = await this.client(viewer).crmDeal.findUnique({ where: { id }, include: { customer: true } });
    if (!existing) throw error('NOT_FOUND', 'Opportunity not found', HttpStatus.NOT_FOUND);
    await this.prisma.runAsUser(viewer, async (tx) => {
      await tx.crmDeal.delete({ where: { id } });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'DELETE',
        entity: 'CrmDeal',
        entityId: id,
        oldData: { name: existing.name },
      });
    });
    return { ok: true as const, id };
  }

  private crmContactRecord(
    row: Prisma.CrmContactGetPayload<{ include: { customer: true } }>,
  ): CrmContactRecord {
    return {
      id: row.id,
      fullName: row.fullName,
      jobTitle: row.jobTitle,
      customerId: row.customerId,
      customerName: row.customer.name,
      phone: row.phone,
      email: row.email,
      contactRole: row.contactRole as CrmContactRole,
      channel: row.channel as CrmContactChannel,
      lastInteractionIso: row.lastInteraction.toISOString().slice(0, 10),
      ownerName: row.ownerName,
      ownerInitials: row.ownerInitials,
      ownerTone: 'indigo',
      interactions: readJsonArray<CrmContactInteractionRecord>(row.interactions),
      version: row.version,
    };
  }

  async listContacts(
    viewer: ScopeViewer,
    query?: {
      q?: string;
      customerId?: string;
      contactRole?: string;
      channel?: string;
      cursor?: string;
      limit?: string | number;
    },
  ) {
    const q = typeof query?.q === 'string' ? query.q.trim() : '';
    const where: Prisma.CrmContactWhereInput = {
      ...(query?.customerId ? { customerId: query.customerId } : {}),
      ...(VALID_CRM_CONTACT_ROLES.has(query?.contactRole as CrmContactRole) ? { contactRole: query?.contactRole } : {}),
      ...(VALID_CRM_CONTACT_CHANNELS.has(query?.channel as CrmContactChannel) ? { channel: query?.channel } : {}),
      ...(q
        ? {
            OR: [
              { fullName: { contains: q, mode: 'insensitive' } },
              { jobTitle: { contains: q, mode: 'insensitive' } },
              { phone: { contains: q, mode: 'insensitive' } },
              { email: { contains: q, mode: 'insensitive' } },
              { ownerName: { contains: q, mode: 'insensitive' } },
              { customer: { name: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const limit = Math.max(1, Math.min(100, Number(query?.limit ?? 50) || 50));
    const decoded = parseCursorOrThrow(query?.cursor);
    const { rowsPlusOne, total } = await this.prisma.runAsUser(viewer, async (tx) => {
      const [rows, count] = await Promise.all([
        tx.crmContact.findMany({
          where,
          include: { customer: true },
          orderBy: [{ lastInteraction: 'desc' }, { id: 'desc' }],
          take: limit + 1,
          ...(decoded ? { cursor: { id: decoded.id }, skip: 1 } : {}),
        }),
        tx.crmContact.count({ where }),
      ]);
      return { rowsPlusOne: rows, total: count };
    });
    const page = buildCursorPage(rowsPlusOne, limit, (row) => row.lastInteraction);
    return {
      items: page.items.map((row) => this.crmContactRecord(row)),
      total,
      pageInfo: page.pageInfo,
    };
  }

  async createContact(viewer: ScopeViewer, raw: unknown) {
    const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const fullName = typeof payload.fullName === 'string' ? payload.fullName.trim() : '';
    const jobTitle = typeof payload.jobTitle === 'string' ? payload.jobTitle.trim() : '';
    const customerId = typeof payload.customerId === 'string' ? payload.customerId : '';
    const phone = typeof payload.phone === 'string' ? payload.phone.trim() : '';
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    const contactRole = payload.contactRole as CrmContactRole;
    const channel = payload.channel as CrmContactChannel;
    if (
      !fullName ||
      !jobTitle ||
      !customerId ||
      phone.replace(/\D/g, '').length < 8 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !VALID_CRM_CONTACT_ROLES.has(contactRole) ||
      !VALID_CRM_CONTACT_CHANNELS.has(channel)
    ) {
      throw error('INVALID_INPUT', 'Valid contact details, customer, role and channel are required', HttpStatus.BAD_REQUEST);
    }
    const customer = await this.client(viewer).crmCustomer.findUnique({ where: { id: customerId } });
    if (!customer) throw error('NOT_FOUND', 'Customer not found', HttpStatus.NOT_FOUND);
    const owner = await this.crmOwner(viewer, typeof payload.ownerId === 'string' ? payload.ownerId : undefined);
    const dateIso = typeof payload.lastInteractionIso === 'string' ? payload.lastInteractionIso : todayIsoDate();
    assertIsoDate(dateIso);
    const note = typeof payload.initialNote === 'string' ? payload.initialNote.trim() : '';
    const interaction: CrmContactInteractionRecord = {
      id: `interaction-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      dateIso,
      channel,
      note,
      by: owner.name,
    };
    const created = await this.prisma.runAsUser(viewer, async (tx) => {
      const row = await tx.crmContact.create({
        data: {
          id: `contact-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          fullName,
          jobTitle,
          customerId,
          phone,
          email,
          contactRole,
          channel,
          lastInteraction: new Date(`${dateIso}T00:00:00.000Z`),
          ownerId: owner.id,
          ownerName: owner.name,
          ownerInitials: ownerInitials(owner.name),
          interactions: [interaction] as unknown as Prisma.InputJsonValue,
          createdById: viewer.id,
        },
        include: { customer: true },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'CrmContact',
        entityId: row.id,
        newData: { fullName, customerId },
      });
      return row;
    });
    return { ok: true as const, contact: this.crmContactRecord(created) };
  }

  async updateContact(viewer: ScopeViewer, id: string, raw: unknown) {
    const existing = await this.client(viewer).crmContact.findUnique({ where: { id }, include: { customer: true } });
    if (!existing) throw error('NOT_FOUND', 'Contact not found', HttpStatus.NOT_FOUND);
    const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const expectedVersion = parseExpectedVersion(payload.version, existing.version);
    const owner = await this.crmOwner(viewer, typeof payload.ownerId === 'string' ? payload.ownerId : existing.ownerId);
    const contactRole = payload.contactRole === undefined ? (existing.contactRole as CrmContactRole) : (payload.contactRole as CrmContactRole);
    const channel = payload.channel === undefined ? (existing.channel as CrmContactChannel) : (payload.channel as CrmContactChannel);
    if (!VALID_CRM_CONTACT_ROLES.has(contactRole) || !VALID_CRM_CONTACT_CHANNELS.has(channel)) {
      throw error('INVALID_INPUT', 'Invalid contact role or channel', HttpStatus.BAD_REQUEST);
    }
    const nextDate =
      payload.lastInteractionIso === undefined
        ? existing.lastInteraction
        : new Date(`${String(payload.lastInteractionIso)}T00:00:00.000Z`);
    if (payload.lastInteractionIso !== undefined) assertIsoDate(String(payload.lastInteractionIso));

    const updated = await this.prisma.runAsUser(viewer, async (tx) => {
      const claimed = await tx.crmContact.updateMany({
        where: { id, version: expectedVersion },
        data: {
          ...(typeof payload.fullName === 'string' && payload.fullName.trim() ? { fullName: payload.fullName.trim() } : {}),
          ...(typeof payload.jobTitle === 'string' && payload.jobTitle.trim() ? { jobTitle: payload.jobTitle.trim() } : {}),
          ...(typeof payload.phone === 'string' && payload.phone.trim() ? { phone: payload.phone.trim() } : {}),
          ...(typeof payload.email === 'string' && payload.email.trim() ? { email: payload.email.trim().toLowerCase() } : {}),
          contactRole,
          channel,
          lastInteraction: nextDate,
          ownerId: owner.id,
          ownerName: owner.name,
          ownerInitials: ownerInitials(owner.name),
          version: { increment: 1 },
        },
      });
      if (claimed.count === 0) {
        throw error('VERSION_CONFLICT', 'Contact was modified by another user', HttpStatus.CONFLICT);
      }
      const row = await tx.crmContact.findUniqueOrThrow({ where: { id }, include: { customer: true } });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'UPDATE',
        entity: 'CrmContact',
        entityId: id,
        newData: { contactRole, channel },
      });
      return row;
    });
    return { ok: true as const, contact: this.crmContactRecord(updated) };
  }

  async addContactInteraction(viewer: ScopeViewer, id: string, raw: unknown) {
    const existing = await this.client(viewer).crmContact.findUnique({ where: { id }, include: { customer: true } });
    if (!existing) throw error('NOT_FOUND', 'Contact not found', HttpStatus.NOT_FOUND);
    const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const channel = payload.channel as CrmContactChannel;
    const note = typeof payload.note === 'string' ? payload.note.trim() : '';
    const dateIso = typeof payload.dateIso === 'string' ? payload.dateIso : todayIsoDate();
    if (!VALID_CRM_CONTACT_CHANNELS.has(channel) || !note) {
      throw error('INVALID_INPUT', 'Interaction channel and note are required', HttpStatus.BAD_REQUEST);
    }
    assertIsoDate(dateIso);
    const actor = await this.crmOwner(viewer, viewer.id);
    const interaction: CrmContactInteractionRecord = {
      id: `interaction-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      dateIso,
      channel,
      note,
      by: actor.name,
    };
    const updated = await this.prisma.runAsUser(viewer, async (tx) => {
      const row = await tx.crmContact.update({
        where: { id },
        data: {
          channel,
          lastInteraction: new Date(`${dateIso}T00:00:00.000Z`),
          interactions: [...readJsonArray<CrmContactInteractionRecord>(existing.interactions), interaction] as unknown as Prisma.InputJsonValue,
          version: { increment: 1 },
        },
        include: { customer: true },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'UPDATE',
        entity: 'CrmContact',
        entityId: id,
        newData: { interaction: note },
      });
      await this.outbox.publishInTx(tx, 'CrmContactInteractionAdded.v1', {
        aggregateType: 'CrmContact',
        aggregateId: id,
        actorId: viewer.id,
        payload: {
          contactId: id,
          customerId: row.customerId,
          channel,
          dateIso,
          actorId: viewer.id,
        },
      });
      return row;
    });
    return { ok: true as const, contact: this.crmContactRecord(updated) };
  }

  async deleteContact(viewer: ScopeViewer, id: string) {
    const existing = await this.client(viewer).crmContact.findUnique({ where: { id }, include: { customer: true } });
    if (!existing) throw error('NOT_FOUND', 'Contact not found', HttpStatus.NOT_FOUND);
    await this.prisma.runAsUser(viewer, async (tx) => {
      await tx.crmContact.delete({ where: { id } });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'DELETE',
        entity: 'CrmContact',
        entityId: id,
        oldData: { fullName: existing.fullName },
      });
    });
    return { ok: true as const, id };
  }
}
