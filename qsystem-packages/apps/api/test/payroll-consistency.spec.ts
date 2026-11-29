import { describe, expect, it, vi } from 'vitest';
import { HrmPayrollService } from '../src/modules/hrm/hrm-payroll.service';
import type { ScopeViewer } from '../src/prisma/prisma.service';

const directorViewer: ScopeViewer = {
  id: 'dir-1',
  role: 'DIRECTOR',
  departmentId: null,
  managedDepartmentIds: [],
};

const managerAViewer: ScopeViewer = {
  id: 'mgr-a',
  role: 'MANAGER',
  departmentId: 'dept-a',
  managedDepartmentIds: ['dept-a'],
};

const empAViewer: ScopeViewer = {
  id: 'emp-a1',
  role: 'EMPLOYEE',
  departmentId: 'dept-a',
  managedDepartmentIds: [],
};

describe('Section 3.1 & 3.2 P0 Payroll Consistency, 2-Dept Isolation & Field-Level Auth', () => {
  it('3.1: Manager A updating Dept A payslip NEVER overwrites 300M company total with Dept A 100M partial sum', async () => {
    // Company has Dept A (100M) + Dept B (200M) = 300M total
    let storedPeriod = {
      id: 'per-2026-11',
      month: '2026-11',
      status: 'DRAFT' as const,
      standardWorkDays: 21,
      totalGrossVnd: 300_000_000,
      totalNetVnd: 255_000_000,
      totalEmployerIns: 64_500_000,
      totalPitTaxVnd: 15_000_000,
      version: 2,
      inputSnapshot: { scope: 'COMPANY', entries: [{ userId: 'emp-b1', baseSalaryVnd: 200_000_000 }] },
      finalizedAt: null,
    };

    const deptASlip = {
      id: 'slip-a1',
      periodId: storedPeriod.id,
      userId: 'emp-a1',
      employeeName: 'Employee A1',
      departmentName: 'Dept A',
      standardWorkDays: 21,
      workedDays: 21,
      baseSalaryVnd: 100_000_000,
      allowanceVnd: 0,
      otHours: 0,
      otWeightedHours: 0,
      bonusVnd: 0,
      otherDeductionVnd: 0,
      dependentsCount: 0,
      grossSalaryVnd: 100_000_000,
      netSalaryVnd: 85_000_000,
      erInsuranceTotalVnd: 21_500_000,
      pitTaxVnd: 5_000_000,
      version: 1,
      period: storedPeriod,
    };

    // Simulate SECURITY DEFINER SQL function computing full company totals across Dept A (updated to 105M) + Dept B (200M) = 305M
    const queryRawSpy = vi.fn(async () => {
      storedPeriod = {
        ...storedPeriod,
        totalGrossVnd: 305_000_000,
        version: storedPeriod.version + 1,
      };
      return [
        {
          total_gross_vnd: storedPeriod.totalGrossVnd,
          total_net_vnd: storedPeriod.totalNetVnd,
          total_employer_ins: storedPeriod.totalEmployerIns,
          total_pit_tax_vnd: storedPeriod.totalPitTaxVnd,
          version: storedPeriod.version,
        },
      ];
    });

    const aggregateSpy = vi.fn(async () => ({
      // Under Manager A's RLS, ORM aggregate would ONLY see Dept A (105M)!
      _sum: { grossSalaryVnd: 105_000_000, netSalaryVnd: 89_000_000, erInsuranceTotalVnd: 21_500_000, pitTaxVnd: 5_500_000 },
    }));

    const tx = {
      $executeRaw: vi.fn(async () => 1),
      $queryRaw: queryRawSpy,
      user: { findMany: vi.fn(async () => [{ id: 'emp-a1' }]) },
      hrmPayslip: {
        findUnique: vi.fn(async () => deptASlip),
        updateMany: vi.fn(async () => ({ count: 1 })),
        findUniqueOrThrow: vi.fn(async () => ({ ...deptASlip, bonusVnd: 5_000_000, grossSalaryVnd: 105_000_000, version: 2 })),
        aggregate: aggregateSpy,
      },
      hrmPayrollPeriod: {
        update: vi.fn(async () => storedPeriod),
      },
    };

    const prisma = {
      withIdentity: vi.fn(async (_uid: string, fn: (t: unknown) => Promise<unknown>) => fn(tx)),
    } as never;
    const audit = { writeAuditInTx: vi.fn(async () => undefined) } as never;
    const attendance = {} as never;

    const service = new HrmPayrollService(prisma, attendance, audit);
    await service.updatePayslip(managerAViewer, 'slip-a1', { bonusVnd: 5_000_000, version: 1 });

    // Must use SECURITY DEFINER SQL recompute, NEVER Manager A's RLS-filtered aggregate
    expect(queryRawSpy).toHaveBeenCalledTimes(1);
    expect(aggregateSpy).not.toHaveBeenCalled();
    expect(storedPeriod.totalGrossVnd).toBe(305_000_000);
  });

  it('3.1: Manager A generating Dept A payroll preserves existing company-wide inputSnapshot', async () => {
    const existingCompanySnapshot = {
      scope: 'COMPANY',
      entries: [{ userId: 'emp-b1', baseSalaryVnd: 200_000_000 }],
    };
    let writtenSnapshot: Record<string, unknown> | null = null;

    const tx = {
      $executeRaw: vi.fn(async () => 1),
      $queryRaw: vi.fn(async () => [{ total_gross_vnd: 300_000_000, total_net_vnd: 255_000_000, total_employer_ins: 64_500_000, total_pit_tax_vnd: 15_000_000, version: 3 }]),
      user: {
        findMany: vi.fn(async () => [
          {
            id: 'emp-a1',
            name: 'Employee A1',
            department: { name: 'Dept A' },
            hrmProfile: { employeeCode: 'EMP-A1', dependentsCount: 0 },
            hrmContracts: [{ baseSalaryVnd: 100_000_000, allowanceVnd: 0 }],
          },
        ]),
      },
      hrmPayrollPeriod: {
        findUnique: vi.fn(async () => ({
          id: 'per-1',
          month: '2026-11',
          status: 'DRAFT',
          standardWorkDays: 21,
          totalGrossVnd: 300_000_000,
          totalNetVnd: 255_000_000,
          totalEmployerIns: 64_500_000,
          totalPitTaxVnd: 15_000_000,
          version: 2,
          inputSnapshot: existingCompanySnapshot,
          finalizedAt: null,
          payslips: [],
        })),
        update: vi.fn(async (args: { data: { inputSnapshot?: Record<string, unknown> } }) => {
          if (args.data.inputSnapshot) writtenSnapshot = args.data.inputSnapshot;
          return {};
        }),
      },
      hrmPayslip: {
        findMany: vi.fn(async () => []),
        upsert: vi.fn(async () => ({})),
      },
    };

    const prisma = {
      withIdentity: vi.fn(async (_uid: string, fn: (t: unknown) => Promise<unknown>) => fn(tx)),
    } as never;
    const audit = { writeAuditInTx: vi.fn(async () => undefined) } as never;
    const attendance = {
      getMonthlyTimesheet: vi.fn(async () => ({
        standardWorkDays: 21,
        rows: [{ userId: 'emp-a1', presentDays: 21, approvedOtHours: 0, otWeightedHours: 0 }],
      })),
    } as never;

    const service = new HrmPayrollService(prisma, attendance, audit);
    await service.generatePayroll(managerAViewer, { month: '2026-11' });

    expect(writtenSnapshot).not.toBeNull();
    // Preserves company-wide entries from Dept B!
    expect(writtenSnapshot!.entries).toEqual(existingCompanySnapshot.entries);
    expect((writtenSnapshot!.departmentSnapshots as Record<string, unknown>)['mgr-a']).toBeDefined();
  });

  it('3.2: Field-level authorization scopes payroll totals per role (DIRECTOR=COMPANY, MANAGER=DEPARTMENT, EMPLOYEE=SELF)', async () => {
    const companyPeriod = {
      id: 'per-2026-11',
      month: '2026-11',
      status: 'FINALIZED',
      standardWorkDays: 21,
      totalGrossVnd: 300_000_000,
      totalNetVnd: 255_000_000,
      totalEmployerIns: 64_500_000,
      totalPitTaxVnd: 15_000_000,
      version: 5,
      finalizedAt: new Date('2026-11-28T00:00:00Z'),
    };
    const slipA1 = { userId: 'emp-a1', grossSalaryVnd: 20_000_000, netSalaryVnd: 17_500_000, erInsuranceTotalVnd: 4_300_000, pitTaxVnd: 400_000 };
    const slipA2 = { userId: 'emp-a2', grossSalaryVnd: 80_000_000, netSalaryVnd: 67_500_000, erInsuranceTotalVnd: 17_200_000, pitTaxVnd: 4_600_000 };
    const slipB1 = { userId: 'emp-b1', grossSalaryVnd: 200_000_000, netSalaryVnd: 170_000_000, erInsuranceTotalVnd: 43_000_000, pitTaxVnd: 10_000_000 };

    const makeServiceForSlips = (visibleSlips: typeof slipA1[]) => {
      const tx = {
        user: { findMany: vi.fn(async () => visibleSlips.map((s) => ({ id: s.userId }))) },
        hrmPayrollPeriod: {
          findUnique: vi.fn(async () => ({ ...companyPeriod, payslips: visibleSlips })),
        },
      };
      return new HrmPayrollService(
        { withIdentity: vi.fn(async (_u: string, fn: (t: unknown) => Promise<unknown>) => fn(tx)) } as never,
        {} as never,
        {} as never,
      );
    };

    // 1. DIRECTOR sees full 300M company total
    const dirRes = await makeServiceForSlips([slipA1, slipA2, slipB1]).getPayrollByMonth(directorViewer, '2026-11');
    expect(dirRes.period?.totalsScope).toBe('COMPANY');
    expect(dirRes.period?.totalGrossVnd).toBe(300_000_000);

    // 2. MANAGER A sees ONLY Dept A total (100M), NOT 300M
    const mgrRes = await makeServiceForSlips([slipA1, slipA2]).getPayrollByMonth(managerAViewer, '2026-11');
    expect(mgrRes.period?.totalsScope).toBe('DEPARTMENT');
    expect(mgrRes.period?.totalGrossVnd).toBe(100_000_000);
    expect(mgrRes.period?.totalGrossVnd).not.toBe(300_000_000);

    // 3. EMPLOYEE A1 sees ONLY own 20M total, NEVER 100M or 300M
    const empRes = await makeServiceForSlips([slipA1]).getPayrollByMonth(empAViewer, '2026-11');
    expect(empRes.period?.totalsScope).toBe('SELF');
    expect(empRes.period?.totalGrossVnd).toBe(20_000_000);
    expect(empRes.period?.totalNetVnd).toBe(17_500_000);
  });

  it('3.1: Enforces strict one-way payroll state machine (DRAFT -> FINALIZED -> PAID)', async () => {
    const makeServiceForStatus = (status: 'DRAFT' | 'FINALIZED' | 'PAID') => {
      const period = {
        id: 'per-sm',
        month: '2026-11',
        status,
        standardWorkDays: 21,
        totalGrossVnd: 300_000_000,
        totalNetVnd: 255_000_000,
        totalEmployerIns: 64_500_000,
        totalPitTaxVnd: 15_000_000,
        version: 1,
        finalizedAt: null,
        payslips: [],
      };
      const tx = {
        $executeRaw: vi.fn(async () => 1),
        $queryRaw: vi.fn(async () => [{ total_gross_vnd: 300_000_000, total_net_vnd: 255_000_000, total_employer_ins: 64_500_000, total_pit_tax_vnd: 15_000_000, version: 2 }]),
        hrmPayrollPeriod: {
          findUnique: vi.fn(async () => period),
          findUniqueOrThrow: vi.fn(async () => ({ ...period, version: 2 })),
          updateMany: vi.fn(async () => ({ count: 1 })),
        },
      };
      return new HrmPayrollService(
        { withIdentity: vi.fn(async (_u: string, fn: (t: unknown) => Promise<unknown>) => fn(tx)) } as never,
        {} as never,
        { writeAuditInTx: vi.fn(async () => undefined) } as never,
      );
    };

    // Cannot skip FINALIZED (DRAFT -> PAID)
    await expect(
      makeServiceForStatus('DRAFT').updatePayrollStatus(directorViewer, '2026-11', { status: 'PAID' }),
    ).rejects.toThrow(/Invalid payroll transition/i);

    // Cannot revert FINALIZED -> DRAFT
    await expect(
      makeServiceForStatus('FINALIZED').updatePayrollStatus(directorViewer, '2026-11', { status: 'DRAFT' }),
    ).rejects.toThrow(/Invalid payroll transition/i);

    // Cannot revert PAID -> FINALIZED
    await expect(
      makeServiceForStatus('PAID').updatePayrollStatus(directorViewer, '2026-11', { status: 'FINALIZED' }),
    ).rejects.toThrow(/Invalid payroll transition/i);

    // Allowed: DRAFT -> FINALIZED and FINALIZED -> PAID
    await expect(
      makeServiceForStatus('DRAFT').updatePayrollStatus(directorViewer, '2026-11', { status: 'FINALIZED' }),
    ).resolves.toBeDefined();
    await expect(
      makeServiceForStatus('FINALIZED').updatePayrollStatus(directorViewer, '2026-11', { status: 'PAID' }),
    ).resolves.toBeDefined();
  });
});
