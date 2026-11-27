import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { HrmPayrollStatus } from '@prisma/client';
import {
  GenerateHrmPayrollSchema,
  UpdateHrmPayrollStatusSchema,
  UpdateHrmPayslipSchema,
} from '@qsystem/contracts';
import { AuditService } from '../common/audit.service';
import { PrismaService, type ScopeViewer } from '../prisma/prisma.service';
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

/** Statutory Vietnam payroll constants (Social Insurance Law & Personal Income Tax Law). */
export const VN_PERSONAL_DEDUCTION_VND = 11_000_000;
export const VN_DEPENDENT_DEDUCTION_VND = 4_400_000;
/** Cap for BHXH & BHYT = 20 × statutory base salary (2,340,000 VND = 46,800,000 VND). */
export const VN_BHXH_BHYT_CAP_VND = 46_800_000;

/**
 * 7-bracket progressive Personal Income Tax (Thuế TNCN lũy tiến từng phần — Luật Thuế TNCN VN).
 * Brackets (million VND/month):
 * 0..5: 5%, 5..10: 10%, 10..18: 15%, 18..32: 20%, 32..52: 25%, 52..80: 30%, >80: 35%.
 */
export function computeVnPitTax(taxableIncomeVnd: number): number {
  if (taxableIncomeVnd <= 0) return 0;
  const brackets: Array<{ limit: number; rate: number }> = [
    { limit: 5_000_000, rate: 0.05 },
    { limit: 10_000_000, rate: 0.1 },
    { limit: 18_000_000, rate: 0.15 },
    { limit: 32_000_000, rate: 0.2 },
    { limit: 52_000_000, rate: 0.25 },
    { limit: 80_000_000, rate: 0.3 },
    { limit: Number.POSITIVE_INFINITY, rate: 0.35 },
  ];

  let tax = 0;
  let prev = 0;
  for (const b of brackets) {
    if (taxableIncomeVnd <= prev) break;
    const chunk = Math.min(taxableIncomeVnd, b.limit) - prev;
    tax += chunk * b.rate;
    prev = b.limit;
  }
  return Math.round(tax);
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
  const hourlyRate =
    input.standardWorkDays > 0 ? input.baseSalaryVnd / (input.standardWorkDays * 8) : 0;
  const overtimePayVnd = Math.round(hourlyRate * Math.max(0, input.otWeightedHours));
  const grossSalaryVnd = Math.round(
    input.baseSalaryVnd + input.allowanceVnd + overtimePayVnd + input.bonusVnd,
  );

  const insuranceBaseVnd = Math.min(Math.max(0, input.baseSalaryVnd), VN_BHXH_BHYT_CAP_VND);
  // Employee share (10.5%): BHXH 8%, BHYT 1.5%, BHTN 1%
  const empBhxhVnd = Math.round(insuranceBaseVnd * 0.08);
  const empBhytVnd = Math.round(insuranceBaseVnd * 0.015);
  const empBhtnVnd = Math.round(insuranceBaseVnd * 0.01);
  const empInsuranceTotalVnd = empBhxhVnd + empBhytVnd + empBhtnVnd;

  // Employer share (21.5%): BHXH+BHTNLD 17.5%, BHYT 3%, BHTN 1%
  const erBhxhVnd = Math.round(insuranceBaseVnd * 0.175);
  const erBhytVnd = Math.round(insuranceBaseVnd * 0.03);
  const erBhtnVnd = Math.round(insuranceBaseVnd * 0.01);
  const erInsuranceTotalVnd = erBhxhVnd + erBhytVnd + erBhtnVnd;

  const personalDeductionVnd = VN_PERSONAL_DEDUCTION_VND;
  const dependentDeductionVnd = Math.max(0, input.dependentsCount) * VN_DEPENDENT_DEDUCTION_VND;
  const taxableIncomeVnd = Math.max(
    0,
    grossSalaryVnd - empInsuranceTotalVnd - personalDeductionVnd - dependentDeductionVnd,
  );
  const pitTaxVnd = computeVnPitTax(taxableIncomeVnd);
  const netSalaryVnd = Math.max(
    0,
    grossSalaryVnd - empInsuranceTotalVnd - pitTaxVnd - Math.max(0, input.otherDeductionVnd),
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

  private async getScopedUserIds(viewer: ScopeViewer): Promise<string[] | null> {
    if (viewer.role === 'DIRECTOR') return null;
    if (viewer.role === 'EMPLOYEE') return [viewer.id];
    const team = await this.prisma.user.findMany({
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

  private async recomputePeriodTotals(periodId: string) {
    const agg = await this.prisma.hrmPayslip.aggregate({
      where: { periodId },
      _sum: {
        grossSalaryVnd: true,
        netSalaryVnd: true,
        erInsuranceTotalVnd: true,
        pitTaxVnd: true,
      },
    });
    return this.prisma.hrmPayrollPeriod.update({
      where: { id: periodId },
      data: {
        totalGrossVnd: agg._sum.grossSalaryVnd ?? 0,
        totalNetVnd: agg._sum.netSalaryVnd ?? 0,
        totalEmployerIns: agg._sum.erInsuranceTotalVnd ?? 0,
        totalPitTaxVnd: agg._sum.pitTaxVnd ?? 0,
      },
    });
  }

  async getPayrollByMonth(viewer: ScopeViewer, monthParam?: string) {
    const defaultMonth = getVnCurrentMonth();
    const month = monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : defaultMonth;
    const scopedIds = await this.getScopedUserIds(viewer);

    const period = await this.prisma.hrmPayrollPeriod.findUnique({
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

    return {
      month,
      period: {
        id: period.id,
        month: period.month,
        status: period.status,
        standardWorkDays: period.standardWorkDays,
        totalGrossVnd: period.totalGrossVnd,
        totalNetVnd: period.totalNetVnd,
        totalEmployerIns: period.totalEmployerIns,
        totalPitTaxVnd: period.totalPitTaxVnd,
        finalizedAt: period.finalizedAt ? period.finalizedAt.toISOString() : null,
      },
      payslips: period.payslips,
    };
  }

  async generatePayroll(viewer: ScopeViewer, raw: unknown) {
    if (viewer.role === 'EMPLOYEE') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only managers or directors can generate payroll' },
        HttpStatus.FORBIDDEN,
      );
    }
    const input = parseOrBadRequest(GenerateHrmPayrollSchema, raw);
    const existingPeriod = await this.prisma.hrmPayrollPeriod.findUnique({
      where: { month: input.month },
    });
    if (existingPeriod && existingPeriod.status !== 'DRAFT') {
      throw new HttpException(
        { code: 'CONFLICT', message: 'Payroll period is already finalized or paid' },
        HttpStatus.CONFLICT,
      );
    }

    const timesheet = await this.attendance.getMonthlyTimesheet(viewer, input.month);
    const scopedIds = await this.getScopedUserIds(viewer);

    const users = await this.prisma.user.findMany({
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

    const tsMap = new Map(timesheet.rows.map((r) => [r.userId, r]));

    const period =
      existingPeriod ??
      (await this.prisma.hrmPayrollPeriod.create({
        data: {
          month: input.month,
          status: 'DRAFT',
          standardWorkDays: timesheet.standardWorkDays,
        },
      }));

    const existingSlips = await this.prisma.hrmPayslip.findMany({
      where: { periodId: period.id },
    });
    const existingSlipByUser = new Map(existingSlips.map((s) => [s.userId, s]));

    // Batch upserts in parallel chunks of 20 to avoid 2×N sequential DB round-trips
    const CHUNK_SIZE = 20;
    for (let i = 0; i < users.length; i += CHUNK_SIZE) {
      const chunk = users.slice(i, i + CHUNK_SIZE);
      await Promise.all(
        chunk.map((u) => {
          const tsRow = tsMap.get(u.id);
          const activeContract = u.hrmContracts[0];
          const existingSlip = existingSlipByUser.get(u.id);

          const baseSalaryVnd =
            existingSlip?.baseSalaryVnd ?? activeContract?.baseSalaryVnd ?? 0;
          const allowanceVnd =
            existingSlip?.allowanceVnd ?? activeContract?.allowanceVnd ?? 0;
          const bonusVnd = existingSlip?.bonusVnd ?? 0;
          const otherDeductionVnd = existingSlip?.otherDeductionVnd ?? 0;
          const dependentsCount = u.hrmProfile?.dependentsCount ?? 0;
          const otHours = tsRow?.approvedOtHours ?? 0;
          const otWeightedHours = tsRow?.otWeightedHours ?? 0;

          const calc = computeVnPayrollNumbers({
            baseSalaryVnd,
            allowanceVnd,
            standardWorkDays: timesheet.standardWorkDays,
            otWeightedHours,
            bonusVnd,
            otherDeductionVnd,
            dependentsCount,
          });

          return this.prisma.hrmPayslip.upsert({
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
              ...calc,
            },
          });
        }),
      );
    }

    await this.recomputePeriodTotals(period.id);

    await this.audit.writeAudit({
      actorId: viewer.id,
      action: 'HRM_PAYROLL_GENERATE',
      entity: 'HrmPayrollPeriod',
      entityId: period.id,
      newData: { month: input.month, employeeCount: users.length },
    });

    return this.getPayrollByMonth(viewer, input.month);
  }

  async updatePayslip(viewer: ScopeViewer, payslipId: string, raw: unknown) {
    if (viewer.role === 'EMPLOYEE') {
      throw new HttpException({ code: 'FORBIDDEN', message: 'Forbidden' }, HttpStatus.FORBIDDEN);
    }
    const input = parseOrBadRequest(UpdateHrmPayslipSchema, raw);
    const slip = await this.prisma.hrmPayslip.findUnique({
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

    const scopedIds = await this.getScopedUserIds(viewer);
    if (scopedIds && !scopedIds.includes(slip.userId)) {
      throw new HttpException({ code: 'FORBIDDEN', message: 'Out of management scope' }, HttpStatus.FORBIDDEN);
    }

    const baseSalaryVnd = input.baseSalaryVnd ?? slip.baseSalaryVnd;
    const allowanceVnd = input.allowanceVnd ?? slip.allowanceVnd;
    const bonusVnd = input.bonusVnd ?? slip.bonusVnd;
    const otherDeductionVnd = input.otherDeductionVnd ?? slip.otherDeductionVnd;

    const calc = computeVnPayrollNumbers({
      baseSalaryVnd,
      allowanceVnd,
      standardWorkDays: slip.standardWorkDays,
      otWeightedHours: slip.otWeightedHours,
      bonusVnd,
      otherDeductionVnd,
      dependentsCount: slip.dependentsCount,
    });

    const updated = await this.prisma.hrmPayslip.update({
      where: { id: payslipId },
      data: {
        baseSalaryVnd,
        allowanceVnd,
        bonusVnd,
        otherDeductionVnd,
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...calc,
      },
    });

    await this.recomputePeriodTotals(slip.periodId);
    return updated;
  }

  async updatePayrollStatus(viewer: ScopeViewer, month: string, raw: unknown) {
    if (viewer.role !== 'DIRECTOR') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only directors can finalize or mark payroll as paid' },
        HttpStatus.FORBIDDEN,
      );
    }
    const input = parseOrBadRequest(UpdateHrmPayrollStatusSchema, raw);
    const period = await this.prisma.hrmPayrollPeriod.findUnique({ where: { month } });
    if (!period) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Payroll period not found' }, HttpStatus.NOT_FOUND);
    }

    const nextStatus: HrmPayrollStatus = input.status;
    if (period.status === 'PAID' && nextStatus !== 'PAID') {
      throw new HttpException(
        { code: 'CONFLICT', message: 'Cannot revert a paid payroll period' },
        HttpStatus.CONFLICT,
      );
    }
    await this.prisma.hrmPayrollPeriod.update({
      where: { id: period.id },
      data: {
        status: nextStatus,
        ...(nextStatus === 'FINALIZED'
          ? { finalizedById: viewer.id, finalizedAt: new Date() }
          : {}),
      },
    });

    await this.audit.writeAudit({
      actorId: viewer.id,
      action: `HRM_PAYROLL_${nextStatus}`,
      entity: 'HrmPayrollPeriod',
      entityId: period.id,
      newData: { month, status: nextStatus },
    });

    return this.getPayrollByMonth(viewer, month);
  }
}
