import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { CreateHrmHolidaySchema, UpdateHrmLeaveBalanceSchema } from '@qsystem/contracts';
import { AuditService } from '../../common/audit.service';
import { PrismaService, type ScopeViewer } from '../../prisma/prisma.service';
import { getVnCurrentYear } from './vn-time';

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

export interface HrmHolidayDto {
  id: string;
  date: string;
  name: string;
  year: number;
  paidDays: number;
  isStatutory: boolean;
}

export interface HrmAnnualLeaveBalanceDto {
  userId: string;
  employeeCode: string | null;
  name: string;
  departmentName: string | null;
  hireDate: string | null;
  yearsOfService: number;
  year: number;
  baseDays: number;
  seniorityDays: number;
  carryOverDays: number;
  adjustedDays: number;
  totalEntitledDays: number;
  usedDays: number;
  pendingDays: number;
  remainingDays: number;
  notes: string | null;
}

@Injectable()
export class HrmLeaveService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async getScopedUserIds(
    tx: Parameters<Parameters<PrismaService['withIdentity']>[1]>[0],
    viewer: ScopeViewer,
  ): Promise<string[] | null> {
    if (viewer.role === 'DIRECTOR') return null;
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

  /**
   * Computes annual leave entitlements per Vietnamese Labor Code 2019:
   * - Art. 113: 12 working days/year under normal conditions (prorated if hired mid-year).
   * - Art. 114: +1 additional day for every 5 full years of service with the employer.
   */
  async listAnnualBalances(
    viewer: ScopeViewer,
    yearParam?: number,
  ): Promise<{ year: number; items: HrmAnnualLeaveBalanceDto[] }> {
    const year = yearParam && yearParam >= 2020 && yearParam <= 2100 ? yearParam : getVnCurrentYear();
    const yearPrefix = `${year}-`;

    const [users, overrides, leaves] = await this.prisma.withIdentity(viewer.id, async (tx) => {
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
            createdAt: true,
            department: { select: { name: true } },
            hrmProfile: { select: { employeeCode: true, hireDate: true } },
          },
        }),
        tx.hrmAnnualLeaveBalance.findMany({
          where: {
            year,
            ...(scopedIds ? { userId: { in: scopedIds } } : {}),
          },
        }),
        tx.leaveRequest.findMany({
          where: {
            fromDate: { startsWith: yearPrefix },
            type: 'Phép năm',
            ...(scopedIds ? { userId: { in: scopedIds } } : {}),
          },
        }),
      ]);
    });

    const overrideMap = new Map(overrides.map((o) => [o.userId, o]));
    const usedMap = new Map<string, number>();
    const pendingMap = new Map<string, number>();

    for (const lv of leaves) {
      const days = lv.days || 1;
      if (lv.status === 'Đã duyệt' || lv.status === 'APPROVED') {
        usedMap.set(lv.userId, (usedMap.get(lv.userId) ?? 0) + days);
      } else if (lv.status === 'Chờ duyệt' || lv.status === 'PENDING') {
        pendingMap.set(lv.userId, (pendingMap.get(lv.userId) ?? 0) + days);
      }
    }

    const refDate = new Date(Date.UTC(year, 11, 31));

    const items: HrmAnnualLeaveBalanceDto[] = users.map((u) => {
      const hireDateObj = u.hrmProfile?.hireDate ?? null;
      const effectiveStart = hireDateObj ?? u.createdAt;
      const msWorked = Math.max(0, refDate.getTime() - effectiveStart.getTime());
      const yearsOfService = Math.floor(msWorked / (365.25 * 24 * 60 * 60 * 1000));
      const seniorityDays = Math.floor(yearsOfService / 5);

      // Prorate base 12 days if hired in the target year (Art. 113.2)
      let defaultBase = 12;
      if (hireDateObj && hireDateObj.getUTCFullYear() === year) {
        defaultBase = Math.max(1, 12 - hireDateObj.getUTCMonth());
      } else if (hireDateObj && hireDateObj.getUTCFullYear() > year) {
        defaultBase = 0;
      }

      const ov = overrideMap.get(u.id);
      const baseDays = ov ? Number(ov.baseDays) : defaultBase;
      const carryOverDays = ov ? Number(ov.carryOverDays) : 0;
      const adjustedDays = ov ? Number(ov.adjustedDays) : 0;
      const totalEntitledDays = Math.max(0, Number((baseDays + seniorityDays + carryOverDays + adjustedDays).toFixed(1)));
      const usedDays = usedMap.get(u.id) ?? 0;
      const pendingDays = pendingMap.get(u.id) ?? 0;
      const remainingDays = Math.max(0, Number((totalEntitledDays - usedDays).toFixed(1)));

      return {
        userId: u.id,
        employeeCode: u.hrmProfile?.employeeCode ?? null,
        name: u.name,
        departmentName: u.department?.name ?? null,
        hireDate: hireDateObj ? hireDateObj.toISOString().slice(0, 10) : null,
        yearsOfService,
        year,
        baseDays,
        seniorityDays,
        carryOverDays,
        adjustedDays,
        totalEntitledDays,
        usedDays,
        pendingDays,
        remainingDays,
        notes: ov?.notes ?? null,
      };
    });

    return { year, items };
  }

  async updateAnnualBalance(
    viewer: ScopeViewer,
    targetUserId: string,
    raw: unknown,
  ): Promise<HrmAnnualLeaveBalanceDto> {
    if (viewer.role === 'EMPLOYEE') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only managers or directors can adjust leave balances' },
        HttpStatus.FORBIDDEN,
      );
    }

    const input = parseOrBadRequest(UpdateHrmLeaveBalanceSchema, raw);
    await this.prisma.withIdentity(viewer.id, async (tx) => {
      const scopedIds = await this.getScopedUserIds(tx, viewer);
      if (scopedIds && !scopedIds.includes(targetUserId)) {
        throw new HttpException({ code: 'FORBIDDEN', message: 'Out of management scope' }, HttpStatus.FORBIDDEN);
      }

      // Preserve Art. 113.2 prorated entitlement for mid-year hires when baseDays is omitted
      let createBaseDays = input.baseDays;
      if (createBaseDays === undefined) {
        const profile = await tx.hrmEmployeeProfile.findUnique({
          where: { userId: targetUserId },
          select: { hireDate: true },
        });
        const hireDateObj = profile?.hireDate ?? null;
        if (hireDateObj && hireDateObj.getUTCFullYear() === input.year) {
          createBaseDays = Math.max(1, 12 - hireDateObj.getUTCMonth());
        } else if (hireDateObj && hireDateObj.getUTCFullYear() > input.year) {
          createBaseDays = 0;
        } else {
          createBaseDays = 12;
        }
      }

      await tx.hrmAnnualLeaveBalance.upsert({
        where: { userId_year: { userId: targetUserId, year: input.year } },
        create: {
          userId: targetUserId,
          year: input.year,
          baseDays: createBaseDays,
          carryOverDays: input.carryOverDays ?? 0,
          adjustedDays: input.adjustedDays ?? 0,
          notes: input.notes ?? null,
        },
        update: {
          ...(input.baseDays !== undefined ? { baseDays: input.baseDays } : {}),
          ...(input.carryOverDays !== undefined ? { carryOverDays: input.carryOverDays } : {}),
          ...(input.adjustedDays !== undefined ? { adjustedDays: input.adjustedDays } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
        },
      });
    });

    await this.audit.writeAudit({
      actorId: viewer.id,
      action: 'HRM_LEAVE_BALANCE_ADJUST',
      entity: 'HrmAnnualLeaveBalance',
      entityId: `${targetUserId}:${input.year}`,
      newData: input,
    });

    const refreshed = await this.listAnnualBalances(viewer, input.year);
    const match = refreshed.items.find((i) => i.userId === targetUserId);
    if (!match) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Employee not found' }, HttpStatus.NOT_FOUND);
    }
    return match;
  }

  private async seedStatutoryHolidaysForYear(year: number): Promise<void> {
    const count = await this.prisma.hrmHoliday.count({ where: { year } });
    if (count > 0) return;

    // Statutory Vietnam holidays per Art. 112 Vietnamese Labor Code 2019
    const defaults = [
      { date: `${year}-01-01`, name: 'Tết Dương lịch', paidDays: 1, isStatutory: true },
      { date: `${year}-04-30`, name: 'Ngày Chiến thắng (30/4)', paidDays: 1, isStatutory: true },
      { date: `${year}-05-01`, name: 'Ngày Quốc tế Lao động (1/5)', paidDays: 1, isStatutory: true },
      { date: `${year}-09-02`, name: 'Ngày Quốc khánh (2/9)', paidDays: 2, isStatutory: true },
    ];

    await this.prisma.hrmHoliday.createMany({
      data: defaults.map((d) => ({ ...d, year })),
      skipDuplicates: true,
    });
  }

  async listHolidays(yearParam?: number): Promise<{ year: number; items: HrmHolidayDto[] }> {
    const year = yearParam && yearParam >= 2020 && yearParam <= 2100 ? yearParam : getVnCurrentYear();
    await this.seedStatutoryHolidaysForYear(year);
    const rows = await this.prisma.hrmHoliday.findMany({
      where: { year },
      orderBy: { date: 'asc' },
    });
    return {
      year,
      items: rows.map((r) => ({
        id: r.id,
        date: r.date,
        name: r.name,
        year: r.year,
        paidDays: r.paidDays,
        isStatutory: r.isStatutory,
      })),
    };
  }

  async createHoliday(viewer: ScopeViewer, raw: unknown): Promise<HrmHolidayDto> {
    if (viewer.role === 'EMPLOYEE') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only managers or directors can add holidays' },
        HttpStatus.FORBIDDEN,
      );
    }
    const input = parseOrBadRequest(CreateHrmHolidaySchema, raw);
    const year = Number(input.date.slice(0, 4));
    const created = await this.prisma.hrmHoliday.upsert({
      where: { date: input.date },
      create: {
        date: input.date,
        name: input.name,
        year,
        paidDays: input.paidDays,
        isStatutory: input.isStatutory,
      },
      update: {
        name: input.name,
        paidDays: input.paidDays,
        isStatutory: input.isStatutory,
      },
    });
    return {
      id: created.id,
      date: created.date,
      name: created.name,
      year: created.year,
      paidDays: created.paidDays,
      isStatutory: created.isStatutory,
    };
  }

  async deleteHoliday(viewer: ScopeViewer, holidayId: string): Promise<{ deleted: true; id: string }> {
    if (viewer.role === 'EMPLOYEE') {
      throw new HttpException({ code: 'FORBIDDEN', message: 'Forbidden' }, HttpStatus.FORBIDDEN);
    }
    const existing = await this.prisma.hrmHoliday.findUnique({ where: { id: holidayId } });
    if (!existing) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Holiday not found' }, HttpStatus.NOT_FOUND);
    }
    await this.prisma.hrmHoliday.delete({ where: { id: holidayId } });
    return { deleted: true, id: holidayId };
  }
}
