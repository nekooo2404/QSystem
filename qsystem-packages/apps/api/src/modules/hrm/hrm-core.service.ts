import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../../common/audit.service';
import { OutboxService } from '../../infrastructure/queue/outbox.service';
import { PrismaService, type ScopeViewer } from '../../prisma/prisma.service';

function error(code: string, message: string, status: HttpStatus): HttpException {
  return new HttpException({ code, message }, status);
}

@Injectable()
export class HrmCoreService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  private client(viewer: ScopeViewer) {
    return this.prisma.forUser(viewer);
  }

  async listLeaves(viewer: ScopeViewer) {
    return this.client(viewer).leaveRequest.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { id: true, name: true, email: true, departmentId: true } },
        reviewer: { select: { id: true, name: true } },
      },
    });
  }

  async createLeave(viewer: ScopeViewer, raw: unknown) {
    const body = raw as { fromDate?: unknown; toDate?: unknown; days?: unknown; reason?: unknown; type?: unknown };
    if (typeof body.fromDate !== 'string' || typeof body.toDate !== 'string' || typeof body.reason !== 'string') {
      throw error('INVALID_INPUT', 'fromDate, toDate and reason are required', HttpStatus.BAD_REQUEST);
    }
    const days = typeof body.days === 'number' && body.days > 0 ? Math.ceil(body.days) : 1;
    const code = `LV-${Date.now()}`;
    const leaveType = typeof body.type === 'string' ? body.type : 'Phép năm';
    const fromDate = body.fromDate;
    const toDate = body.toDate;
    const reason = body.reason.trim();

    return this.prisma.runAsUser(viewer, async (tx) => {
      const created = await tx.leaveRequest.create({
        data: {
          code,
          userId: viewer.id,
          fromDate,
          toDate,
          days,
          reason,
          type: leaveType,
        },
        include: { user: { select: { id: true, name: true, email: true, departmentId: true } } },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'LeaveRequest',
        entityId: created.id,
        newData: { code: created.code, fromDate, toDate, days, type: leaveType },
      });
      await this.outbox.publishInTx(tx, 'LeaveRequested.v1', {
        aggregateType: 'LeaveRequest',
        aggregateId: created.id,
        actorId: viewer.id,
        payload: {
          leaveId: created.id,
          code: created.code,
          userId: viewer.id,
          fromDate,
          toDate,
          days,
          type: leaveType,
        },
      });
      return created;
    });
  }

  async reviewLeave(viewer: ScopeViewer, id: string, raw: unknown) {
    if (viewer.role === 'EMPLOYEE') {
      throw error('FORBIDDEN', 'Only managers may review leave', HttpStatus.FORBIDDEN);
    }
    const body = raw as { status?: unknown; rejectionReason?: unknown; version?: unknown };
    if (body.status !== 'APPROVED' && body.status !== 'REJECTED') {
      throw error('INVALID_INPUT', 'status must be APPROVED or REJECTED', HttpStatus.BAD_REQUEST);
    }
    const existing = await this.client(viewer).leaveRequest.findUnique({ where: { id } });
    if (!existing) throw error('NOT_FOUND', 'Leave request not found', HttpStatus.NOT_FOUND);

    const expectedVersion =
      body.version !== undefined && body.version !== null ? Number(body.version) : existing.version;
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      throw error('INVALID_INPUT', 'version must be a positive integer', HttpStatus.BAD_REQUEST);
    }

    const nextStatus = body.status;
    const rejectionReason =
      nextStatus === 'REJECTED' && typeof body.rejectionReason === 'string'
        ? body.rejectionReason.trim()
        : null;

    return this.prisma.runAsUser(viewer, async (tx) => {
      const claimed = await tx.leaveRequest.updateMany({
        where: { id, version: expectedVersion },
        data: {
          status: nextStatus,
          reviewerId: viewer.id,
          reviewedAt: new Date(),
          rejectionReason,
          version: { increment: 1 },
        },
      });
      if (claimed.count === 0) {
        throw error('VERSION_CONFLICT', 'Leave request was modified by another reviewer', HttpStatus.CONFLICT);
      }
      const updated = await tx.leaveRequest.findUniqueOrThrow({ where: { id } });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'UPDATE',
        entity: 'LeaveRequest',
        entityId: id,
        oldData: { status: existing.status },
        newData: { status: updated.status, reviewerId: viewer.id },
      });
      await this.outbox.publishInTx(tx, 'LeaveReviewed.v1', {
        aggregateType: 'LeaveRequest',
        aggregateId: id,
        actorId: viewer.id,
        payload: {
          leaveId: id,
          code: updated.code,
          userId: updated.userId,
          reviewerId: viewer.id,
          status: nextStatus,
          rejectionReason,
        },
      });
      return updated;
    });
  }

  async listCalendarEvents(viewer: ScopeViewer, from?: string, to?: string) {
    return this.client(viewer).calendarEvent.findMany({
      where: {
        ...(from || to
          ? { startsAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } }
          : {}),
      },
      orderBy: { startsAt: 'asc' },
    });
  }

  async createCalendarEvent(viewer: ScopeViewer, raw: unknown) {
    const body = raw as { title?: unknown; startsAt?: unknown; endsAt?: unknown; color?: unknown; description?: unknown };
    if (typeof body.title !== 'string' || typeof body.startsAt !== 'string' || Number.isNaN(Date.parse(body.startsAt))) {
      throw error('INVALID_INPUT', 'title and startsAt are required', HttpStatus.BAD_REQUEST);
    }
    return this.client(viewer).calendarEvent.create({
      data: {
        ownerId: viewer.id,
        title: body.title.trim(),
        startsAt: new Date(body.startsAt),
        endsAt: typeof body.endsAt === 'string' && !Number.isNaN(Date.parse(body.endsAt)) ? new Date(body.endsAt) : null,
        color: typeof body.color === 'string' ? body.color : 'blue',
        description: typeof body.description === 'string' ? body.description.trim() : null,
      },
    });
  }

  async deleteCalendarEvent(viewer: ScopeViewer, id: string) {
    const existing = await this.client(viewer).calendarEvent.findUnique({ where: { id } });
    if (!existing) throw error('NOT_FOUND', 'Calendar event not found', HttpStatus.NOT_FOUND);
    await this.client(viewer).calendarEvent.delete({ where: { id } });
    return { ok: true as const, id };
  }

  async updateCalendarEvent(viewer: ScopeViewer, id: string, raw: unknown) {
    const body = raw as { title?: unknown; startsAt?: unknown; endsAt?: unknown; color?: unknown; description?: unknown };
    const existing = await this.client(viewer).calendarEvent.findUnique({ where: { id } });
    if (!existing) throw error('NOT_FOUND', 'Calendar event not found', HttpStatus.NOT_FOUND);
    return this.client(viewer).calendarEvent.update({
      where: { id },
      data: {
        ...(typeof body.title === 'string' && body.title.trim() ? { title: body.title.trim() } : {}),
        ...(typeof body.startsAt === 'string' && !Number.isNaN(Date.parse(body.startsAt))
          ? { startsAt: new Date(body.startsAt) }
          : {}),
        ...(typeof body.endsAt === 'string' && !Number.isNaN(Date.parse(body.endsAt))
          ? { endsAt: new Date(body.endsAt) }
          : {}),
        ...(typeof body.color === 'string' ? { color: body.color } : {}),
        ...(typeof body.description === 'string' ? { description: body.description.trim() } : {}),
      },
    });
  }

  async listAttendance(viewer: ScopeViewer, date?: string) {
    return this.client(viewer).attendanceRecord.findMany({
      where: date ? { date } : undefined,
      orderBy: [{ date: 'desc' }, { checkInAt: 'asc' }],
      include: { user: { select: { id: true, name: true, email: true, departmentId: true } } },
    });
  }

  async attendanceCheckIn(viewer: ScopeViewer) {
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const existing = await this.client(viewer).attendanceRecord.findUnique({
      where: { userId_date: { userId: viewer.id, date } },
    });
    if (existing?.checkInAt) throw error('CONFLICT', 'Already checked in today', HttpStatus.CONFLICT);
    return this.client(viewer).attendanceRecord.upsert({
      where: { userId_date: { userId: viewer.id, date } },
      create: { userId: viewer.id, date, checkInAt: now, status: 'Đúng giờ' },
      update: { checkInAt: now },
      include: { user: { select: { id: true, name: true, email: true, departmentId: true } } },
    });
  }

  async attendanceCheckOut(viewer: ScopeViewer) {
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const existing = await this.client(viewer).attendanceRecord.findUnique({
      where: { userId_date: { userId: viewer.id, date } },
    });
    if (!existing?.checkInAt) throw error('BAD_REQUEST', 'Check in before check out', HttpStatus.BAD_REQUEST);
    if (existing.checkOutAt) throw error('CONFLICT', 'Already checked out today', HttpStatus.CONFLICT);
    return this.client(viewer).attendanceRecord.update({
      where: { id: existing.id },
      data: { checkOutAt: now },
      include: { user: { select: { id: true, name: true, email: true, departmentId: true } } },
    });
  }
}
