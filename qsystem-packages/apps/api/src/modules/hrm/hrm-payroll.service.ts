import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Prisma, type HrmPayrollStatus } from '@prisma/client';
import {
  GenerateHrmPayrollSchema,
  UpdateHrmPayrollStatusSchema,
  UpdateHrmPayslipSchema,
} from '@qsystem/contracts';
import { AuditService } from '../../common/audit.service';
import { PrismaService, type ScopeViewer } from '../../prisma/prisma.service';
import { HrmAttendanceService } from './hrm-attendance.service';
import { getVnCurrentMonth } from './vn-time';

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

/**
 * Deterministic VND integer rounding rule (half away from zero).
 * Avoids floating-point drift across statutory insurance, PIT, and period totals.
 */
export function roundVnd(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value >= 0 ? Math.floor(value + 0.5) : -Math.floor(-value + 0.5);
}

/** Statutory Vietnam payroll constants (Social Insurance Law & Personal Income Tax Law). */
export const VN_PERSONAL_DEDUCTION_VND = 11_000_000;
export const VN_DEPENDENT_DEDUCTION_VND = 4_400_000;
/** Cap for BHXH & BHYT = 20 × statutory base salary (2,340,000 VND = 46,800,000 VND). */
export const VN_BHXH_BHYT_CAP_VND = 46_800_000;

/**
 * 7-bracket progressive Personal Income Tax (Thuế TNCN lũy tiến từng phần — Luật Thuế TNCN VN).
 * Uses integer basis points (rate × 100) before single final VND rounding to avoid float drift.
 */
export function computeVnPitTax(taxableIncomeVnd: number): number {
  const taxable = roundVnd(taxableIncomeVnd);
  if (taxable <= 0) return 0;
  const brackets: Array<{ limit: number; pct: number }> = [
    { limit: 5_000_000, pct: 5 },
    { limit: 10_000_000, pct: 10 },
    { limit: 18_000_000, pct: 15 },
    { limit: 32_000_000, pct: 20 },
    { limit: 52_000_000, pct: 25 },
    { limit: 80_000_000, pct: 30 },
    { limit: Number.POSITIVE_INFINITY, pct: 35 },
  ];

  let taxHundredths = 0;
  let prev = 0;
  for (const b of brackets) {
    if (taxable <= prev) break;
    const chunk = Math.min(taxable, b.limit) - prev;
    taxHundredths += chunk * b.pct;
    prev = b.limit;
  }
  return roundVnd(taxHundredths / 100);
}

export function computeVnPayrollNumbers(input: {
  baseSalaryVnd: number;
  allowanceVnd: number;
  standardWorkDays: number;
  otWeightedHours: number;
  bonusVnd: number;
  otherDeductionVnd: number;
  dependentsCount: number;
}) {
  const baseSalaryVnd = roundVnd(Math.max(0, input.baseSalaryVnd));
  const allowanceVnd = roundVnd(Math.max(0, input.allowanceVnd));
  const bonusVnd = roundVnd(Math.max(0, input.bonusVnd));
  const otherDeductionVnd = roundVnd(Math.max(0, input.otherDeductionVnd));

  const hourlyRate =
    input.standardWorkDays > 0 ? baseSalaryVnd / (input.standardWorkDays * 8) : 0;
  const overtimePayVnd = roundVnd(hourlyRate * Math.max(0, input.otWeightedHours));
  const grossSalaryVnd = baseSalaryVnd + allowanceVnd + overtimePayVnd + bonusVnd;

  const insuranceBaseVnd = Math.min(baseSalaryVnd, VN_BHXH_BHYT_CAP_VND);
  // Employee share (10.5%): BHXH 8%, BHYT 1.5%, BHTN 1%
  const empBhxhVnd = roundVnd((insuranceBaseVnd * 80) / 1000);
  const empBhytVnd = roundVnd((insuranceBaseVnd * 15) / 1000);
  const empBhtnVnd = roundVnd((insuranceBaseVnd * 10) / 1000);
  const empInsuranceTotalVnd = empBhxhVnd + empBhytVnd + empBhtnVnd;

  // Employer share (21.5%): BHXH+BHTNLD 17.5%, BHYT 3%, BHTN 1%
  const erBhxhVnd = roundVnd((insuranceBaseVnd * 175) / 1000);
  const erBhytVnd = roundVnd((insuranceBaseVnd * 30) / 1000);
  const erBhtnVnd = roundVnd((insuranceBaseVnd * 10) / 1000);
  const erInsuranceTotalVnd = erBhxhVnd + erBhytVnd + erBhtnVnd;

  const personalDeductionVnd = VN_PERSONAL_DEDUCTION_VND;
  const dependentDeductionVnd = Math.max(0, Math.floor(input.dependentsCount)) * VN_DEPENDENT_DEDUCTION_VND;
  const taxableIncomeVnd = Math.max(
    0,
    grossSalaryVnd - empInsuranceTotalVnd - personalDeductionVnd - dependentDeductionVnd,
  );
  const pitTaxVnd = computeVnPitTax(taxableIncomeVnd);
  const netSalaryVnd = Math.max(
    0,
    grossSalaryVnd - empInsuranceTotalVnd - pitTaxVnd - otherDeductionVnd,
  );

  return {
    overtimePayVnd,
    grossSalaryVnd,
    insuranceBaseVnd,
    empBhxhVnd,
    empBhytVnd,
    empBhtnVnd,
    empInsuranceTotalVnd,
    erBhxhVnd,
    erBhytVnd,
    erBhtnVnd,
    erInsuranceTotalVnd,
    personalDeductionVnd,
    dependentDeductionVnd,
    taxableIncomeVnd,
    pitTaxVnd,
    netSalaryVnd,
  };
}

@Injectable()
export class HrmPayrollService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(HrmAttendanceService) private readonly attendance: HrmAttendanceService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async acquirePeriodLockTx(tx: Prisma.TransactionClient, month: string): Promise<void> {
    const lockKey = `qsystem_payroll:${month}`;
    await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`);
  }

  private async getScopedUserIdsTx(
    tx: Prisma.TransactionClient,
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
   * P0 (Section 3.1): Recomputes authoritative company-wide payroll period totals.
   *
   * Uses the SECURITY DEFINER SQL function `app_recompute_payroll_period_totals`
   * so that a department MANAGER editing or generating payslips within their RLS
   * scope NEVER overwrites company-wide period totals with a partial department sum.
   */
  private async recomputePeriodTotalsTx(
    tx: Prisma.TransactionClient,
    periodId: string,
    viewer: ScopeViewer,
    extraData?: Partial<Prisma.HrmPayrollPeriodUpdateInput>,
  ) {
    if (extraData && Object.keys(extraData).length > 0) {
      await tx.hrmPayrollPeriod.update({
        where: { id: periodId },
        data: extraData,
      });
    }

    if (typeof tx.$queryRaw === 'function') {
      try {
        const rows = await tx.$queryRaw<
          Array<{
            total_gross_vnd: number;
            total_net_vnd: number;
            total_employer_ins: number;
            total_pit_tax_vnd: number;
            version: number;
          }>
        >`SELECT * FROM app_recompute_payroll_period_totals(${periodId})`;
        if (rows && rows.length > 0) {
          return rows[0];
        }
      } catch (err) {
        // Only fall back to ORM aggregate for DIRECTOR (full company scope);
        // NEVER allow a scoped MANAGER to overwrite company totals with a partial aggregate.
        if (viewer.role !== 'DIRECTOR') {
          throw err;
        }
      }
    }

    if (viewer.role !== 'DIRECTOR') {
      // Scoped MANAGER cannot run an RLS-filtered aggregate over company totals;
      // bump version only when SQL function is unavailable in unit-test mocks.
      return tx.hrmPayrollPeriod.update({
        where: { id: periodId },
        data: { version: { increment: 1 } },
      });
    }

    const agg = await tx.hrmPayslip.aggregate({
      where: { periodId },
      _sum: {
        grossSalaryVnd: true,
        netSalaryVnd: true,
        erInsuranceTotalVnd: true,
        pitTaxVnd: true,
      },
    });
    return tx.hrmPayrollPeriod.update({
      where: { id: periodId },
      data: {
        totalGrossVnd: roundVnd(agg._sum.grossSalaryVnd ?? 0),
        totalNetVnd: roundVnd(agg._sum.netSalaryVnd ?? 0),
        totalEmployerIns: roundVnd(agg._sum.erInsuranceTotalVnd ?? 0),
        totalPitTaxVnd: roundVnd(agg._sum.pitTaxVnd ?? 0),
        version: { increment: 1 },
      },
    });
  }

  /**
   * P0 (Section 3.2): Field-level authorization on payroll period totals.
   * - DIRECTOR sees company-wide totals (`totalsScope: 'COMPANY'`).
   * - MANAGER sees strictly department-scoped totals computed from visible payslips (`totalsScope: 'DEPARTMENT'`).
   * - EMPLOYEE sees strictly self-scoped totals computed from their own payslip (`totalsScope: 'SELF'`),
   *   preventing leakage of company-wide payroll figures.
   */
  async getPayrollByMonth(viewer: ScopeViewer, monthParam?: string) {
    const defaultMonth = getVnCurrentMonth();
    const month = monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : defaultMonth;

    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const scopedIds = await this.getScopedUserIdsTx(tx, viewer);
      const period = await tx.hrmPayrollPeriod.findUnique({
        where: { month },
        include: {
          payslips: {
            where: scopedIds ? { userId: { in: scopedIds } } : undefined,
            orderBy: { employeeName: 'asc' },
          },
        },
      });

      if (!period) {
        return { month, period: null, payslips: [] };
      }

      const isDirector = viewer.role === 'DIRECTOR';
      const totalsScope: 'COMPANY' | 'DEPARTMENT' | 'SELF' = isDirector
        ? 'COMPANY'
        : viewer.role === 'MANAGER'
          ? 'DEPARTMENT'
          : 'SELF';

      const scopedGross = roundVnd(
        period.payslips.reduce((sum, s) => sum + (s.grossSalaryVnd ?? 0), 0),
      );
      const scopedNet = roundVnd(
        period.payslips.reduce((sum, s) => sum + (s.netSalaryVnd ?? 0), 0),
      );
      const scopedEmployerIns = roundVnd(
        period.payslips.reduce((sum, s) => sum + (s.erInsuranceTotalVnd ?? 0), 0),
      );
      const scopedPitTax = roundVnd(
        period.payslips.reduce((sum, s) => sum + (s.pitTaxVnd ?? 0), 0),
      );

      return {
        month,
        period: {
          id: period.id,
          month: period.month,
          status: period.status,
          standardWorkDays: period.standardWorkDays,
          totalsScope,
          totalGrossVnd: isDirector ? period.totalGrossVnd : scopedGross,
          totalNetVnd: isDirector ? period.totalNetVnd : scopedNet,
          totalEmployerIns: isDirector ? period.totalEmployerIns : scopedEmployerIns,
          totalPitTaxVnd: isDirector ? period.totalPitTaxVnd : scopedPitTax,
          version: period.version,
          finalizedAt: period.finalizedAt ? period.finalizedAt.toISOString() : null,
        },
        payslips: period.payslips,
      };
    });
  }

  /**
   * P0 Atomic Payroll Generation:
   * 1. Pre-reads monthly timesheet outside the write lock to minimize lock hold time.
   * 2. Runs inside a single RLS-scoped transaction (`withIdentity`) with a per-month
   *    PostgreSQL advisory lock (`pg_advisory_xact_lock`) serializing generate, edit,
   *    and finalize operations for the same payroll period.
   * 3. Captures an immutable `inputSnapshot` for audit reproducibility.
   * 4. Upserts all payslips, recomputes exact integer-VND totals, bumps period version,
   *    and writes the audit log atomically — all succeed or all roll back together.
   */
  async generatePayroll(viewer: ScopeViewer, raw: unknown) {
    if (viewer.role === 'EMPLOYEE') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only managers or directors can generate payroll' },
        HttpStatus.FORBIDDEN,
      );
    }
    const input = parseOrBadRequest(GenerateHrmPayrollSchema, raw);
    const timesheet = await this.attendance.getMonthlyTimesheet(viewer, input.month);
    const tsMap = new Map(timesheet.rows.map((r) => [r.userId, r]));

    await this.prisma.withIdentity(viewer.id, async (tx) => {
      await this.acquirePeriodLockTx(tx, input.month);

      const existingPeriod = await tx.hrmPayrollPeriod.findUnique({
        where: { month: input.month },
      });
      if (existingPeriod && existingPeriod.status !== 'DRAFT') {
        throw new HttpException(
          { code: 'CONFLICT', message: 'Payroll period is already finalized or paid' },
          HttpStatus.CONFLICT,
        );
      }

      const scopedIds = await this.getScopedUserIdsTx(tx, viewer);
      const users = await tx.user.findMany({
        where: {
          status: 'ACTIVE',
          ...(scopedIds ? { id: { in: scopedIds } } : {}),
        },
        include: {
          department: { select: { name: true } },
          hrmProfile: true,
          hrmContracts: {
            where: { status: 'ACTIVE' },
            orderBy: { startDate: 'desc' },
            take: 1,
          },
        },
      });

      const period =
        existingPeriod ??
        (await tx.hrmPayrollPeriod.create({
          data: {
            month: input.month,
            status: 'DRAFT',
            standardWorkDays: timesheet.standardWorkDays,
          },
        }));

      const existingSlips = await tx.hrmPayslip.findMany({
        where: { periodId: period.id },
      });
      const existingSlipByUser = new Map(existingSlips.map((s) => [s.userId, s]));

      const snapshotRows: Array<{
        userId: string;
        baseSalaryVnd: number;
        allowanceVnd: number;
        workedDays: number;
        otWeightedHours: number;
        dependentsCount: number;
      }> = [];

      for (const u of users) {
        const tsRow = tsMap.get(u.id);
        const activeContract = u.hrmContracts[0];
        const existingSlip = existingSlipByUser.get(u.id);

        const baseSalaryVnd = roundVnd(
          existingSlip?.baseSalaryVnd ?? activeContract?.baseSalaryVnd ?? 0,
        );
        const allowanceVnd = roundVnd(
          existingSlip?.allowanceVnd ?? activeContract?.allowanceVnd ?? 0,
        );
        const bonusVnd = roundVnd(existingSlip?.bonusVnd ?? 0);
        const otherDeductionVnd = roundVnd(existingSlip?.otherDeductionVnd ?? 0);
        const dependentsCount = u.hrmProfile?.dependentsCount ?? 0;
        const otHours = tsRow?.approvedOtHours ?? 0;
        const otWeightedHours = tsRow?.otWeightedHours ?? 0;

        snapshotRows.push({
          userId: u.id,
          baseSalaryVnd,
          allowanceVnd,
          workedDays: tsRow?.presentDays ?? 0,
          otWeightedHours,
          dependentsCount,
        });

        const calc = computeVnPayrollNumbers({
          baseSalaryVnd,
          allowanceVnd,
          standardWorkDays: timesheet.standardWorkDays,
          otWeightedHours,
          bonusVnd,
          otherDeductionVnd,
          dependentsCount,
        });

        await tx.hrmPayslip.upsert({
          where: { periodId_userId: { periodId: period.id, userId: u.id } },
          create: {
            periodId: period.id,
            userId: u.id,
            employeeCode: u.hrmProfile?.employeeCode ?? null,
            employeeName: u.name,
            departmentName: u.department?.name ?? null,
            standardWorkDays: timesheet.standardWorkDays,
            workedDays: tsRow?.presentDays ?? 0,
            baseSalaryVnd,
            allowanceVnd,
            otHours,
            otWeightedHours,
            bonusVnd,
            otherDeductionVnd,
            dependentsCount,
            bankName: u.hrmProfile?.bankName ?? null,
            bankAccount: u.hrmProfile?.bankAccount ?? null,
            ...calc,
          },
          update: {
            employeeCode: u.hrmProfile?.employeeCode ?? null,
            employeeName: u.name,
            departmentName: u.department?.name ?? null,
            standardWorkDays: timesheet.standardWorkDays,
            workedDays: tsRow?.presentDays ?? 0,
            baseSalaryVnd,
            allowanceVnd,
            otHours,
            otWeightedHours,
            dependentsCount,
            bankName: u.hrmProfile?.bankName ?? null,
            bankAccount: u.hrmProfile?.bankAccount ?? null,
            version: { increment: 1 },
            ...calc,
          },
        });
      }

      // P0 (Section 3.1): MANAGER must NEVER overwrite the company-wide inputSnapshot.
      // DIRECTOR writes the authoritative company snapshot; MANAGER merges their scoped
      // department snapshot under `departmentSnapshots[viewer.id]` while preserving existing data.
      const existingSnap =
        period.inputSnapshot && typeof period.inputSnapshot === 'object' && !Array.isArray(period.inputSnapshot)
          ? (period.inputSnapshot as Record<string, unknown>)
          : {};
      const nextSnapshot =
        viewer.role === 'DIRECTOR'
          ? {
              ...existingSnap,
              scope: 'COMPANY',
              month: input.month,
              standardWorkDays: timesheet.standardWorkDays,
              generatedById: viewer.id,
              generatedAt: new Date().toISOString(),
              employeeCount: users.length,
              entries: snapshotRows,
            }
          : {
              ...existingSnap,
              departmentSnapshots: {
                ...(existingSnap.departmentSnapshots &&
                typeof existingSnap.departmentSnapshots === 'object' &&
                !Array.isArray(existingSnap.departmentSnapshots)
                  ? (existingSnap.departmentSnapshots as Record<string, unknown>)
                  : {}),
                [viewer.id]: {
                  managerId: viewer.id,
                  managedDepartmentIds: viewer.managedDepartmentIds,
                  generatedAt: new Date().toISOString(),
                  employeeCount: users.length,
                  entries: snapshotRows,
                },
              },
            };

      await this.recomputePeriodTotalsTx(tx, period.id, viewer, {
        ...(viewer.role === 'DIRECTOR' ? { standardWorkDays: timesheet.standardWorkDays } : {}),
        inputSnapshot: nextSnapshot as Prisma.InputJsonValue,
      });

      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'HRM_PAYROLL_GENERATE',
        entity: 'HrmPayrollPeriod',
        entityId: period.id,
        newData: { month: input.month, employeeCount: users.length },
      });
    });

    return this.getPayrollByMonth(viewer, input.month);
  }

  async updatePayslip(viewer: ScopeViewer, payslipId: string, raw: unknown) {
    if (viewer.role === 'EMPLOYEE') {
      throw new HttpException({ code: 'FORBIDDEN', message: 'Forbidden' }, HttpStatus.FORBIDDEN);
    }
    const input = parseOrBadRequest(UpdateHrmPayslipSchema, raw);

    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const pre = await tx.hrmPayslip.findUnique({
        where: { id: payslipId },
        include: { period: true },
      });
      if (!pre) {
        throw new HttpException({ code: 'NOT_FOUND', message: 'Payslip not found' }, HttpStatus.NOT_FOUND);
      }

      // Lock the payroll period so edits cannot race with concurrent finalize/regenerate
      await this.acquirePeriodLockTx(tx, pre.period.month);

      const slip = await tx.hrmPayslip.findUnique({
        where: { id: payslipId },
        include: { period: true },
      });
      if (!slip) {
        throw new HttpException({ code: 'NOT_FOUND', message: 'Payslip not found' }, HttpStatus.NOT_FOUND);
      }
      if (slip.period.status !== 'DRAFT') {
        throw new HttpException(
          { code: 'CONFLICT', message: 'Cannot edit payslip of a finalized payroll period' },
          HttpStatus.CONFLICT,
        );
      }

      const scopedIds = await this.getScopedUserIdsTx(tx, viewer);
      if (scopedIds && !scopedIds.includes(slip.userId)) {
        throw new HttpException({ code: 'FORBIDDEN', message: 'Out of management scope' }, HttpStatus.FORBIDDEN);
      }

      const expectedVersion = input.version ?? slip.version;
      const baseSalaryVnd = roundVnd(input.baseSalaryVnd ?? slip.baseSalaryVnd);
      const allowanceVnd = roundVnd(input.allowanceVnd ?? slip.allowanceVnd);
      const bonusVnd = roundVnd(input.bonusVnd ?? slip.bonusVnd);
      const otherDeductionVnd = roundVnd(input.otherDeductionVnd ?? slip.otherDeductionVnd);

      const calc = computeVnPayrollNumbers({
        baseSalaryVnd,
        allowanceVnd,
        standardWorkDays: slip.standardWorkDays,
        otWeightedHours: slip.otWeightedHours,
        bonusVnd,
        otherDeductionVnd,
        dependentsCount: slip.dependentsCount,
      });

      const claimed = await tx.hrmPayslip.updateMany({
        where: { id: payslipId, version: expectedVersion },
        data: {
          baseSalaryVnd,
          allowanceVnd,
          bonusVnd,
          otherDeductionVnd,
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          version: { increment: 1 },
          ...calc,
        },
      });
      if (claimed.count === 0) {
        throw new HttpException(
          { code: 'VERSION_CONFLICT', message: 'Payslip was modified by another user' },
          HttpStatus.CONFLICT,
        );
      }

      const updated = await tx.hrmPayslip.findUniqueOrThrow({ where: { id: payslipId } });
      await this.recomputePeriodTotalsTx(tx, slip.periodId, viewer);
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'HRM_PAYSLIP_UPDATE',
        entity: 'HrmPayslip',
        entityId: payslipId,
        oldData: {
          baseSalaryVnd: slip.baseSalaryVnd,
          bonusVnd: slip.bonusVnd,
          netSalaryVnd: slip.netSalaryVnd,
        },
        newData: {
          baseSalaryVnd: updated.baseSalaryVnd,
          bonusVnd: updated.bonusVnd,
          netSalaryVnd: updated.netSalaryVnd,
        },
      });
      return updated;
    });
  }

  async updatePayrollStatus(viewer: ScopeViewer, month: string, raw: unknown) {
    if (viewer.role !== 'DIRECTOR') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only directors can finalize or mark payroll as paid' },
        HttpStatus.FORBIDDEN,
      );
    }
    const input = parseOrBadRequest(UpdateHrmPayrollStatusSchema, raw);

    await this.prisma.withIdentity(viewer.id, async (tx) => {
      await this.acquirePeriodLockTx(tx, month);

      const period = await tx.hrmPayrollPeriod.findUnique({ where: { month } });
      if (!period) {
        throw new HttpException(
          { code: 'NOT_FOUND', message: 'Payroll period not found' },
          HttpStatus.NOT_FOUND,
        );
      }

      // P0 (Section 3.1): Strict one-way state machine: DRAFT -> FINALIZED -> PAID.
      // Disallows skipping FINALIZED (DRAFT -> PAID) and disallows reverting FINALIZED/PAID.
      const nextStatus: HrmPayrollStatus = input.status;
      const allowedTransitions: Record<HrmPayrollStatus, HrmPayrollStatus[]> = {
        DRAFT: ['FINALIZED'],
        FINALIZED: ['PAID'],
        PAID: [],
      };
      if (period.status !== nextStatus && !allowedTransitions[period.status].includes(nextStatus)) {
        throw new HttpException(
          {
            code: 'INVALID_STATE_TRANSITION',
            message: `Invalid payroll transition from ${period.status} to ${nextStatus} (allowed: DRAFT -> FINALIZED -> PAID)`,
          },
          HttpStatus.CONFLICT,
        );
      }

      if (nextStatus === 'FINALIZED' && period.status === 'DRAFT') {
        await this.recomputePeriodTotalsTx(tx, period.id, viewer);
      }

      const freshPeriod = await tx.hrmPayrollPeriod.findUniqueOrThrow({ where: { id: period.id } });
      const expectedVersion = input.version !== undefined && nextStatus !== 'FINALIZED'
        ? input.version
        : freshPeriod.version;
      const claimed = await tx.hrmPayrollPeriod.updateMany({
        where: { id: period.id, version: expectedVersion },
        data: {
          status: nextStatus,
          ...(nextStatus === 'FINALIZED'
            ? { finalizedById: viewer.id, finalizedAt: new Date() }
            : {}),
          version: { increment: 1 },
        },
      });
      if (claimed.count === 0) {
        throw new HttpException(
          { code: 'VERSION_CONFLICT', message: 'Payroll period was modified concurrently' },
          HttpStatus.CONFLICT,
        );
      }

      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: `HRM_PAYROLL_${nextStatus}`,
        entity: 'HrmPayrollPeriod',
        entityId: period.id,
        oldData: { status: period.status },
        newData: { month, status: nextStatus },
      });
    });

    return this.getPayrollByMonth(viewer, month);
  }
}
