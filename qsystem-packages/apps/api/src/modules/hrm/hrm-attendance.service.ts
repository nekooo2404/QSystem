import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { HrmOvertimeDayType, HrmRequestStatus } from '@prisma/client';
import {
  CreateHrmOvertimeSchema,
  CreateHrmShiftSchema,
  ReviewHrmOvertimeSchema,
} from '@qsystem/contracts';
import { AuditService } from '../../common/audit.service';
import { PrismaService, type ScopeViewer } from '../../prisma/prisma.service';
import { getVnCurrentMonth, getVnNowParts } from './vn-time';

interface SafeParseSchema<T> {
  safeParse(
    input: unknown,
  ): { success: true; data: T } | { success: false; error: { issues: unknown } };
}

function parseOrBadRequest<T>(schema: SafeParseSchema<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new HttpException(
      { code: 'INVALID_INPUT', message: 'Validation failed', details: result.error.issues },
      HttpStatus.BAD_REQUEST,
    );
  }
  return result.data;
}

function hmToMinutes(hm: string): number {
  const [h, m] = hm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** Vietnamese Labor Code 2019 Art. 98 minimum overtime pay multipliers. */
export function vnOvertimeMultiplier(dayType: HrmOvertimeDayType): number {
  if (dayType === 'HOLIDAY') return 3.0;
  if (dayType === 'WEEKEND') return 2.0;
  return 1.5;
}

function countWeekdaysInMonth(year: number, monthIndex0: number): number {
  const days = new Date(year, monthIndex0 + 1, 0).getDate();
  let count = 0;
  for (let d = 1; d <= days; d += 1) {
    const dow = new Date(year, monthIndex0, d).getDay();
    if (dow !== 0 && dow !== 6) count += 1;
  }
  return count;
}

export interface HrmWorkShiftDto {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  graceLateMinutes: number;
  standardHours: number;
  isDefault: boolean;
}

export interface HrmOvertimeRequestDto {
  id: string;
  userId: string;
  userName: string;
  departmentName: string | null;
  date: string;
  startTime: string;
  endTime: string;
  minutes: number;
  dayType: HrmOvertimeDayType;
  multiplier: number;
  reason: string;
  status: HrmRequestStatus;
  reviewerName: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
}

export interface HrmMonthlyTimesheetRow {
  userId: string;
  employeeCode: string | null;
  name: string;
  departmentName: string | null;
  shiftName: string;
  standardWorkDays: number;
  presentDays: number;
  lateCount: number;
  totalLateMinutes: number;
  earlyLeaveCount: number;
  totalEarlyLeaveMinutes: number;
  totalWorkedHours: number;
  approvedOtHours: number;
  otWeightedHours: number;
  leaveDays: number;
}

@Injectable()
export class HrmAttendanceService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async ensureDefaultShift() {
    const existing = await this.prisma.hrmWorkShift.findFirst({
      where: { isDefault: true },
    });
    if (existing) return existing;
    const any = await this.prisma.hrmWorkShift.findFirst({ orderBy: { createdAt: 'asc' } });
    if (any) return any;
    return this.prisma.hrmWorkShift.create({
      data: {
        name: 'Ca hành chính (08:30 - 17:30)',
        startTime: '08:30',
        endTime: '17:30',
        breakMinutes: 60,
        graceLateMinutes: 10,
        standardHours: 8,
        isDefault: true,
      },
    });
  }

  private async resolveUserShift(
    tx: Parameters<Parameters<PrismaService['withIdentity']>[1]>[0],
    userId: string,
  ) {
    const profile = await tx.hrmEmployeeProfile.findUnique({
      where: { userId },
      include: { defaultShift: true },
    });
    if (profile?.defaultShift) return profile.defaultShift;
    return this.ensureDefaultShift();
  }

  async listShifts(): Promise<HrmWorkShiftDto[]> {
    await this.ensureDefaultShift();
    const rows = await this.prisma.hrmWorkShift.findMany({
      orderBy: [{ isDefault: 'desc' }, { startTime: 'asc' }],
    });
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      startTime: r.startTime,
      endTime: r.endTime,
      breakMinutes: r.breakMinutes,
      graceLateMinutes: r.graceLateMinutes,
      standardHours: Number(r.standardHours),
      isDefault: r.isDefault,
    }));
  }

  async createShift(viewer: ScopeViewer, raw: unknown): Promise<HrmWorkShiftDto> {
    if (viewer.role === 'EMPLOYEE') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only managers or directors can create work shifts' },
        HttpStatus.FORBIDDEN,
      );
    }
    const input = parseOrBadRequest(CreateHrmShiftSchema, raw);
    const created = await this.prisma.$transaction(async (tx) => {
      if (input.isDefault) {
        await tx.hrmWorkShift.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
      }
      return tx.hrmWorkShift.create({
        data: {
          name: input.name,
          startTime: input.startTime,
          endTime: input.endTime,
          breakMinutes: input.breakMinutes,
          graceLateMinutes: input.graceLateMinutes,
          standardHours: input.standardHours,
          isDefault: Boolean(input.isDefault),
        },
      });
    });

    return {
      id: created.id,
      name: created.name,
      startTime: created.startTime,
      endTime: created.endTime,
      breakMinutes: created.breakMinutes,
      graceLateMinutes: created.graceLateMinutes,
      standardHours: Number(created.standardHours),
      isDefault: created.isDefault,
    };
  }

  async deleteShift(viewer: ScopeViewer, shiftId: string): Promise<{ deleted: true; id: string }> {
    if (viewer.role === 'EMPLOYEE') {
      throw new HttpException({ code: 'FORBIDDEN', message: 'Forbidden' }, HttpStatus.FORBIDDEN);
    }
    const shift = await this.prisma.hrmWorkShift.findUnique({ where: { id: shiftId } });
    if (!shift) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Shift not found' }, HttpStatus.NOT_FOUND);
    }
    if (shift.isDefault) {
      throw new HttpException(
        { code: 'BAD_REQUEST', message: 'Cannot delete the default work shift' },
        HttpStatus.BAD_REQUEST,
      );
    }
    await this.prisma.hrmWorkShift.delete({ where: { id: shiftId } });
    return { deleted: true, id: shiftId };
  }

  async checkInWithShift(viewer: ScopeViewer) {
    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const shift = await this.resolveUserShift(tx, viewer.id);
      const now = new Date();
      const vn = getVnNowParts(now);
      const date = vn.isoDate;

      const existing = await tx.attendanceRecord.findUnique({
        where: { userId_date: { userId: viewer.id, date } },
      });
      if (existing?.checkInAt) {
        throw new HttpException(
          { code: 'CONFLICT', message: 'Already checked in today' },
          HttpStatus.CONFLICT,
        );
      }

      const nowMinutes = vn.hours * 60 + vn.minutes;
      const shiftStart = hmToMinutes(shift.startTime);
      const lateMinutes = Math.max(0, nowMinutes - (shiftStart + shift.graceLateMinutes));
      const status = lateMinutes > 0 ? 'Đi muộn' : 'Đúng giờ';

      return tx.attendanceRecord.upsert({
        where: { userId_date: { userId: viewer.id, date } },
        create: {
          userId: viewer.id,
          shiftId: shift.id,
          date,
          checkInAt: now,
          lateMinutes,
          status,
        },
        update: {
          shiftId: shift.id,
          checkInAt: now,
          lateMinutes,
          status,
        },
        include: { shift: true },
      });
    });
  }

  async checkOutWithShift(viewer: ScopeViewer) {
    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const now = new Date();
      const vn = getVnNowParts(now);
      const date = vn.isoDate;
      const existing = await tx.attendanceRecord.findUnique({
        where: { userId_date: { userId: viewer.id, date } },
        include: { shift: true },
      });
      if (!existing?.checkInAt) {
        throw new HttpException(
          { code: 'BAD_REQUEST', message: 'Check in before check out' },
          HttpStatus.BAD_REQUEST,
        );
      }
      if (existing.checkOutAt) {
        throw new HttpException(
          { code: 'CONFLICT', message: 'Already checked out today' },
          HttpStatus.CONFLICT,
        );
      }

      const shift = existing.shift ?? (await this.resolveUserShift(tx, viewer.id));
      const nowMinutes = vn.hours * 60 + vn.minutes;
      const shiftEnd = hmToMinutes(shift.endTime);
      const earlyLeaveMinutes = Math.max(0, shiftEnd - nowMinutes);
      const rawWorked = Math.max(0, Math.round((now.getTime() - existing.checkInAt.getTime()) / 60000));
      const workedMinutes = rawWorked > 300 ? Math.max(0, rawWorked - shift.breakMinutes) : rawWorked;
      const status =
        existing.lateMinutes > 0 ? 'Đi muộn' : earlyLeaveMinutes > 0 ? 'Về sớm' : 'Đúng giờ';

      return tx.attendanceRecord.update({
        where: { id: existing.id },
        data: {
          shiftId: shift.id,
          checkOutAt: now,
          earlyLeaveMinutes,
          workedMinutes,
          status,
        },
        include: { shift: true },
      });
    });
  }

  private async getScopedUserIds(
    tx: Parameters<Parameters<PrismaService['withIdentity']>[1]>[0],
    viewer: ScopeViewer,
  ): Promise<string[] | null> {
    if (viewer.role === 'DIRECTOR') return null; // all users
    if (viewer.role === 'EMPLOYEE') return [viewer.id];
    const team = await tx.user.findMany({
      where: {
        OR: [
          { id: viewer.id },
          { reportsToId: viewer.id },
          ...(viewer.managedDepartmentIds.length > 0
            ? [{ departmentId: { in: viewer.managedDepartmentIds } }]
            : []),
        ],
      },
      select: { id: true },
    });
    return team.map((u) => u.id);
  }

  async listOvertimeRequests(viewer: ScopeViewer): Promise<HrmOvertimeRequestDto[]> {
    const rows = await this.prisma.withIdentity(viewer.id, async (tx) => {
      const scopedIds = await this.getScopedUserIds(tx, viewer);
      return tx.hrmOvertimeRequest.findMany({
        where: scopedIds ? { userId: { in: scopedIds } } : undefined,
        orderBy: [{ createdAt: 'desc' }],
        take: 100,
        include: {
          user: { select: { name: true, department: { select: { name: true } } } },
          reviewer: { select: { name: true } },
        },
      });
    });

    return rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      userName: r.user.name,
      departmentName: r.user.department?.name ?? null,
      date: r.date,
      startTime: r.startTime,
      endTime: r.endTime,
      minutes: r.minutes,
      dayType: r.dayType,
      multiplier: Number(r.multiplier),
      reason: r.reason,
      status: r.status,
      reviewerName: r.reviewer?.name ?? null,
      reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
      reviewNote: r.reviewNote,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async createOvertimeRequest(viewer: ScopeViewer, raw: unknown): Promise<HrmOvertimeRequestDto> {
    const input = parseOrBadRequest(CreateHrmOvertimeSchema, raw);
    const startMin = hmToMinutes(input.startTime);
    const endMin = hmToMinutes(input.endTime);
    const minutes = endMin - startMin;
    if (minutes <= 0 || minutes > 480) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'OT duration must be between 1 minute and 8 hours' },
        HttpStatus.BAD_REQUEST,
      );
    }

    const multiplier = vnOvertimeMultiplier(input.dayType);
    const created = await this.prisma.withIdentity(viewer.id, (tx) =>
      tx.hrmOvertimeRequest.create({
        data: {
          userId: viewer.id,
          date: input.date,
          startTime: input.startTime,
          endTime: input.endTime,
          minutes,
          dayType: input.dayType,
          multiplier,
          reason: input.reason,
          status: 'PENDING',
        },
        include: {
          user: { select: { name: true, department: { select: { name: true } } } },
          reviewer: { select: { name: true } },
        },
      }),
    );

    return {
      id: created.id,
      userId: created.userId,
      userName: created.user.name,
      departmentName: created.user.department?.name ?? null,
      date: created.date,
      startTime: created.startTime,
      endTime: created.endTime,
      minutes: created.minutes,
      dayType: created.dayType,
      multiplier: Number(created.multiplier),
      reason: created.reason,
      status: created.status,
      reviewerName: null,
      reviewedAt: null,
      reviewNote: null,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async reviewOvertimeRequest(
    viewer: ScopeViewer,
    requestId: string,
    raw: unknown,
  ): Promise<HrmOvertimeRequestDto> {
    if (viewer.role === 'EMPLOYEE') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only managers or directors can review OT requests' },
        HttpStatus.FORBIDDEN,
      );
    }
    const input = parseOrBadRequest(ReviewHrmOvertimeSchema, raw);
    const nextStatus: HrmRequestStatus = input.action === 'APPROVE' ? 'APPROVED' : 'REJECTED';

    const { existing, updated } = await this.prisma.withIdentity(viewer.id, async (tx) => {
      const ex = await tx.hrmOvertimeRequest.findUnique({ where: { id: requestId } });
      if (!ex) {
        throw new HttpException({ code: 'NOT_FOUND', message: 'OT request not found' }, HttpStatus.NOT_FOUND);
      }
      const scopedIds = await this.getScopedUserIds(tx, viewer);
      if (scopedIds && !scopedIds.includes(ex.userId)) {
        throw new HttpException({ code: 'FORBIDDEN', message: 'Out of management scope' }, HttpStatus.FORBIDDEN);
      }

      // Atomic CAS: only a PENDING request may transition, preventing double-approve OT inflation
      const transitioned = await tx.hrmOvertimeRequest.updateMany({
        where: { id: requestId, status: 'PENDING' },
        data: {
          status: nextStatus,
          reviewerId: viewer.id,
          reviewedAt: new Date(),
          reviewNote: input.reviewNote ?? null,
        },
      });
      if (transitioned.count === 0) {
        throw new HttpException(
          { code: 'CONFLICT', message: 'OT request has already been reviewed' },
          HttpStatus.CONFLICT,
        );
      }

      if (nextStatus === 'APPROVED') {
        await tx.attendanceRecord.upsert({
          where: { userId_date: { userId: ex.userId, date: ex.date } },
          create: {
            userId: ex.userId,
            date: ex.date,
            status: 'Tăng ca',
            overtimeMinutes: ex.minutes,
          },
          update: {
            overtimeMinutes: { increment: ex.minutes },
          },
        });
      }

      const upd = await tx.hrmOvertimeRequest.findUniqueOrThrow({
        where: { id: requestId },
        include: {
          user: { select: { name: true, department: { select: { name: true } } } },
          reviewer: { select: { name: true } },
        },
      });
      return { existing: ex, updated: upd };
    });

    await this.audit.writeAudit({
      actorId: viewer.id,
      action: `HRM_OT_${nextStatus}`,
      entity: 'HrmOvertimeRequest',
      entityId: requestId,
      newData: { status: nextStatus, minutes: existing.minutes, multiplier: existing.multiplier },
    });

    return {
      id: updated.id,
      userId: updated.userId,
      userName: updated.user.name,
      departmentName: updated.user.department?.name ?? null,
      date: updated.date,
      startTime: updated.startTime,
      endTime: updated.endTime,
      minutes: updated.minutes,
      dayType: updated.dayType,
      multiplier: Number(updated.multiplier),
      reason: updated.reason,
      status: updated.status,
      reviewerName: updated.reviewer?.name ?? null,
      reviewedAt: updated.reviewedAt ? updated.reviewedAt.toISOString() : null,
      reviewNote: updated.reviewNote,
      createdAt: updated.createdAt.toISOString(),
    };
  }

  async getMonthlyTimesheet(
    viewer: ScopeViewer,
    monthParam?: string,
  ): Promise<{
    month: string;
    standardWorkDays: number;
    rows: HrmMonthlyTimesheetRow[];
  }> {
    const defaultMonth = getVnCurrentMonth();
    const month = monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : defaultMonth;
    const [y, m] = month.split('-').map(Number);
    const standardWorkDays = countWeekdaysInMonth(y, m - 1);
    const prefix = `${month}-`;

    const defaultShift = await this.ensureDefaultShift();
    const [users, records, approvedOts, approvedLeaves] = await this.prisma.withIdentity(
      viewer.id,
      async (tx) => {
        const scopedIds = await this.getScopedUserIds(tx, viewer);
        return Promise.all([
          tx.user.findMany({
            where: {
              status: 'ACTIVE',
              ...(scopedIds ? { id: { in: scopedIds } } : {}),
            },
            orderBy: { name: 'asc' },
            select: {
              id: true,
              name: true,
              department: { select: { name: true } },
              hrmProfile: {
                select: {
                  employeeCode: true,
                  defaultShift: { select: { name: true } },
                },
              },
            },
          }),
          tx.attendanceRecord.findMany({
            where: {
              date: { startsWith: prefix },
              ...(scopedIds ? { userId: { in: scopedIds } } : {}),
            },
          }),
          tx.hrmOvertimeRequest.findMany({
            where: {
              date: { startsWith: prefix },
              status: 'APPROVED',
              ...(scopedIds ? { userId: { in: scopedIds } } : {}),
            },
          }),
          tx.leaveRequest.findMany({
            where: {
              status: { in: ['APPROVED', 'Đã duyệt'] },
              fromDate: { startsWith: prefix },
              ...(scopedIds ? { userId: { in: scopedIds } } : {}),
            },
          }),
        ]);
      },
    );

    const recByUser = new Map<string, typeof records>();
    for (const r of records) {
      const list = recByUser.get(r.userId) ?? [];
      list.push(r);
      recByUser.set(r.userId, list);
    }

    const otByUser = new Map<string, typeof approvedOts>();
    for (const ot of approvedOts) {
      const list = otByUser.get(ot.userId) ?? [];
      list.push(ot);
      otByUser.set(ot.userId, list);
    }

    const leaveByUser = new Map<string, number>();
    for (const lv of approvedLeaves) {
      leaveByUser.set(lv.userId, (leaveByUser.get(lv.userId) ?? 0) + (lv.days || 1));
    }

    const rows: HrmMonthlyTimesheetRow[] = users.map((u) => {
      const uRecs = recByUser.get(u.id) ?? [];
      const uOts = otByUser.get(u.id) ?? [];

      let presentDays = 0;
      let lateCount = 0;
      let totalLateMinutes = 0;
      let earlyLeaveCount = 0;
      let totalEarlyLeaveMinutes = 0;
      let totalWorkedMinutes = 0;

      for (const r of uRecs) {
        if (r.checkInAt || r.status === 'Đúng giờ' || r.status === 'Đi muộn' || r.status === 'Về sớm') {
          presentDays += 1;
        }
        if (r.lateMinutes > 0 || r.status === 'Đi muộn') {
          lateCount += 1;
          totalLateMinutes += r.lateMinutes;
        }
        if (r.earlyLeaveMinutes > 0 || r.status === 'Về sớm') {
          earlyLeaveCount += 1;
          totalEarlyLeaveMinutes += r.earlyLeaveMinutes;
        }
        if (r.workedMinutes > 0) {
          totalWorkedMinutes += r.workedMinutes;
        } else if (r.checkInAt && r.checkOutAt) {
          totalWorkedMinutes += Math.max(
            0,
            Math.round((r.checkOutAt.getTime() - r.checkInAt.getTime()) / 60000),
          );
        }
      }

      let otMinutes = 0;
      let otWeightedMinutes = 0;
      for (const ot of uOts) {
        otMinutes += ot.minutes;
        otWeightedMinutes += ot.minutes * Number(ot.multiplier);
      }

      return {
        userId: u.id,
        employeeCode: u.hrmProfile?.employeeCode ?? null,
        name: u.name,
        departmentName: u.department?.name ?? null,
        shiftName: u.hrmProfile?.defaultShift?.name ?? defaultShift.name,
        standardWorkDays,
        presentDays,
        lateCount,
        totalLateMinutes,
        earlyLeaveCount,
        totalEarlyLeaveMinutes,
        totalWorkedHours: Number((totalWorkedMinutes / 60).toFixed(1)),
        approvedOtHours: Number((otMinutes / 60).toFixed(1)),
        otWeightedHours: Number((otWeightedMinutes / 60).toFixed(1)),
        leaveDays: leaveByUser.get(u.id) ?? 0,
      };
    });

    return { month, standardWorkDays, rows };
  }
}
