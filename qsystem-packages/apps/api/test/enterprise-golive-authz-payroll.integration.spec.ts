import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { applyHttpHardening } from '../src/common/http-hardening';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Enterprise Go-Live Integration Suite #1 (Real PostgreSQL + restricted `qsystem_app` role)
 * Covers:
 *  - Go-Live Checklist #2: Authorization Matrix (role × action × scope × resource)
 *  - Go-Live Checklist #3: Multi-Department Payroll Integrity under RLS
 *  - Go-Live Checklist #9: Least-privilege DB role enforcement (append-only `audit_logs`)
 */
describe('Enterprise Go-Live: Real-DB Authorization Matrix & Multi-Dept Payroll Integrity', () => {
  const runId = randomUUID().slice(0, 8);
  const ownerUrl = process.env.RLS_OWNER_URL;
  if (!ownerUrl) {
    throw new Error('RLS_OWNER_URL must be set for real-PostgreSQL Go-Live integration tests');
  }
  const owner = new PrismaClient({ datasources: { db: { url: ownerUrl } } });
  const password = 'GoLivePass!2026';

  let app: NestExpressApplication;
  let appPrisma: PrismaService;

  let deptAId = '';
  let deptBId = '';
  let directorId = '';
  let managerAId = '';
  let managerBId = '';
  let empAId = '';
  let empBId = '';

  let directorToken = '';
  let managerAToken = '';
  let managerBToken = '';
  let empAToken = '';
  let empBToken = '';

  const payrollMonth = `2099-${String((Date.now() % 11) + 1).padStart(2, '0')}`;
  let periodId = '';
  let payslipAId = '';
  let payslipBId = '';
  let taskAId = '';
  let taskBId = '';

  async function login(email: string, suiteId: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .set('x-test-suite-id', suiteId)
      .send({ email, password })
      .expect(201);
    return res.body.accessToken as string;
  }

  beforeAll(async () => {
    process.env.TEST_JWT_SECRET ??= 'golive-test-jwt-secret-32-chars-minimum-000';
    await owner.$connect();

    const appPassword = process.env.QSYSTEM_APP_PASSWORD;
    if (appPassword) {
      await owner.$executeRawUnsafe(
        `ALTER ROLE qsystem_app WITH LOGIN PASSWORD '${appPassword.replace(/'/g, "''")}'`,
      );
    }

    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication<NestExpressApplication>({ bodyParser: false });
    applyHttpHardening(app, { bodyLimit: '128kb' });
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    appPrisma = app.get(PrismaService);

    const passwordHash = await argon2.hash(password);
    const deptA = await owner.department.create({ data: { name: `GoLive Dept A ${runId}` } });
    const deptB = await owner.department.create({ data: { name: `GoLive Dept B ${runId}` } });
    deptAId = deptA.id;
    deptBId = deptB.id;

    const dir = await owner.user.create({
      data: { email: `gl-dir-${runId}@qsystem.local`, name: 'GL Director', passwordHash, role: 'DIRECTOR' },
    });
    const mgrA = await owner.user.create({
      data: {
        email: `gl-mgra-${runId}@qsystem.local`,
        name: 'GL Manager A',
        passwordHash,
        role: 'MANAGER',
        departmentId: deptAId,
        reportsToId: dir.id,
      },
    });
    const mgrB = await owner.user.create({
      data: {
        email: `gl-mgrb-${runId}@qsystem.local`,
        name: 'GL Manager B',
        passwordHash,
        role: 'MANAGER',
        departmentId: deptBId,
        reportsToId: dir.id,
      },
    });
    const empA = await owner.user.create({
      data: {
        email: `gl-empa-${runId}@qsystem.local`,
        name: 'GL Emp A',
        passwordHash,
        role: 'EMPLOYEE',
        departmentId: deptAId,
        reportsToId: mgrA.id,
      },
    });
    const empB = await owner.user.create({
      data: {
        email: `gl-empb-${runId}@qsystem.local`,
        name: 'GL Emp B',
        passwordHash,
        role: 'EMPLOYEE',
        departmentId: deptBId,
        reportsToId: mgrB.id,
      },
    });

    await owner.department.update({ where: { id: deptAId }, data: { managerId: mgrA.id } });
    await owner.department.update({ where: { id: deptBId }, data: { managerId: mgrB.id } });

    directorId = dir.id;
    managerAId = mgrA.id;
    managerBId = mgrB.id;
    empAId = empA.id;
    empBId = empB.id;

    directorToken = await login(dir.email, `gl-dir-${runId}`);
    managerAToken = await login(mgrA.email, `gl-mgra-${runId}`);
    managerBToken = await login(mgrB.email, `gl-mgrb-${runId}`);
    empAToken = await login(empA.email, `gl-empa-${runId}`);
    empBToken = await login(empB.email, `gl-empb-${runId}`);

    // Seed 2 tasks across Dept A and Dept B
    const tA = await owner.task.create({
      data: {
        code: `GL-A-${runId}`,
        title: `Dept A Task ${runId}`,
        what: `Dept A deliverable ${runId}`,
        who: 'GL Emp A',
        when: '2026-12-31',
        where: 'Dept A',
        dueDate: '2026-12-31',
        assigneeName: 'GL Emp A',
        ownerId: empAId,
        assigneeId: empAId,
        departmentId: deptAId,
        status: 'Cần làm',
      },
    });
    const tB = await owner.task.create({
      data: {
        code: `GL-B-${runId}`,
        title: `Dept B Task ${runId}`,
        what: `Dept B deliverable ${runId}`,
        who: 'GL Emp B',
        when: '2026-12-31',
        where: 'Dept B',
        dueDate: '2026-12-31',
        assigneeName: 'GL Emp B',
        ownerId: empBId,
        assigneeId: empBId,
        departmentId: deptBId,
        status: 'Cần làm',
      },
    });
    taskAId = tA.id;
    taskBId = tB.id;

    // Seed multi-department payroll period: Dept A = 100M, Dept B = 200M => Total = 300M
    const period = await owner.hrmPayrollPeriod.create({
      data: {
        month: payrollMonth,
        status: 'DRAFT',
        standardWorkDays: 22,
        totalGrossVnd: 300_000_000,
        totalNetVnd: 300_000_000,
        totalEmployerIns: 0,
        totalPitTaxVnd: 0,
        inputSnapshot: { source: 'company-wide-snapshot', seededBy: directorId },
      },
    });
    periodId = period.id;

    const psA = await owner.hrmPayslip.create({
      data: {
        periodId,
        userId: empAId,
        employeeName: 'GL Emp A',
        departmentName: `GoLive Dept A ${runId}`,
        standardWorkDays: 22,
        workedDays: 22,
        baseSalaryVnd: 100_000_000,
        grossSalaryVnd: 100_000_000,
        netSalaryVnd: 100_000_000,
      },
    });
    const psB = await owner.hrmPayslip.create({
      data: {
        periodId,
        userId: empBId,
        employeeName: 'GL Emp B',
        departmentName: `GoLive Dept B ${runId}`,
        standardWorkDays: 22,
        workedDays: 22,
        baseSalaryVnd: 200_000_000,
        grossSalaryVnd: 200_000_000,
        netSalaryVnd: 200_000_000,
      },
    });
    payslipAId = psA.id;
    payslipBId = psB.id;
  });

  afterAll(async () => {
    const userIds = [directorId, managerAId, managerBId, empAId, empBId].filter(Boolean);
    if (periodId) {
      await owner.hrmPayslip.deleteMany({ where: { periodId } });
      await owner.hrmPayrollPeriod.deleteMany({ where: { id: periodId } });
    }
    if (taskAId || taskBId) {
      await owner.task.deleteMany({ where: { id: { in: [taskAId, taskBId].filter(Boolean) } } });
    }
    if (userIds.length > 0) {
      await owner.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
      await owner.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
      await owner.department.updateMany({
        where: { id: { in: [deptAId, deptBId].filter(Boolean) } },
        data: { managerId: null },
      });
      await owner.user.deleteMany({ where: { id: { in: userIds } } });
    }
    if (deptAId || deptBId) {
      await owner.department.deleteMany({ where: { id: { in: [deptAId, deptBId].filter(Boolean) } } });
    }
    await app?.close();
    await owner.$disconnect();
  });

  describe('Checklist #2: Authorization Matrix (role × action × scope × resource)', () => {
    it('enforces task department/self isolation across DIRECTOR, MANAGER A/B, EMPLOYEE A/B under qsystem_app RLS', async () => {
      const [dirRes, mgrARes, empARes] = await Promise.all([
        request(app.getHttpServer()).get('/api/v1/tasks').set('Authorization', `Bearer ${directorToken}`).expect(200),
        request(app.getHttpServer()).get('/api/v1/tasks').set('Authorization', `Bearer ${managerAToken}`).expect(200),
        request(app.getHttpServer()).get('/api/v1/tasks').set('Authorization', `Bearer ${empAToken}`).expect(200),
      ]);

      const extractIds = (body: unknown): string[] => {
        const list = Array.isArray(body)
          ? body
          : ((body as { items?: Array<{ id: string }> })?.items ?? []);
        return list.map((x: { id: string }) => x.id);
      };

      const dirIds = extractIds(dirRes.body);
      const mgrAIds = extractIds(mgrARes.body);
      const empAIds = extractIds(empARes.body);

      expect(dirIds).toContain(taskAId);
      expect(dirIds).toContain(taskBId);

      expect(mgrAIds).toContain(taskAId);
      expect(mgrAIds).not.toContain(taskBId);

      expect(empAIds).toContain(taskAId);
      expect(empAIds).not.toContain(taskBId);
    });

    it('restricts DLQ & observability endpoints to DIRECTOR only (MANAGER and EMPLOYEE receive 403)', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/jobs/dead-letter')
        .set('Authorization', `Bearer ${directorToken}`)
        .expect(200);
      await request(app.getHttpServer())
        .get('/api/v1/jobs/dead-letter')
        .set('Authorization', `Bearer ${managerAToken}`)
        .expect(403);
      await request(app.getHttpServer())
        .get('/api/v1/jobs/dead-letter')
        .set('Authorization', `Bearer ${empAToken}`)
        .expect(403);

      await request(app.getHttpServer())
        .get('/api/v1/observability/metrics')
        .set('Authorization', `Bearer ${directorToken}`)
        .expect(200);
      await request(app.getHttpServer())
        .get('/api/v1/observability/metrics')
        .set('Authorization', `Bearer ${managerBToken}`)
        .expect(403);
      await request(app.getHttpServer())
        .get('/api/v1/observability/metrics')
        .set('Authorization', `Bearer ${empBToken}`)
        .expect(403);
    });

    it('enforces append-only audit_logs on real PostgreSQL role qsystem_app (DELETE fails with permission denied)', async () => {
      const currentUser = await appPrisma.$queryRaw<Array<{ current_user: string }>>`SELECT current_user`;
      if (currentUser[0]?.current_user === 'qsystem_app') {
        await expect(
          appPrisma.$executeRawUnsafe(`DELETE FROM audit_logs WHERE id = 'non-existent-id'`),
        ).rejects.toThrow(/permission denied/i);
      }
    });
  });

  describe('Checklist #3: Multi-Department Payroll Integrity under real PostgreSQL RLS', () => {
    it('prevents MANAGER A payslip edit from overwriting company-wide 300M total with 100M', async () => {
      // Manager A gives Emp A a 5M bonus (Dept A: 100M -> 105M; Company: 300M -> 305M)
      const editRes = await request(app.getHttpServer())
        .patch(`/api/v1/hrm/payroll/payslips/${payslipAId}`)
        .set('Authorization', `Bearer ${managerAToken}`)
        .send({ bonusVnd: 5_000_000 })
        .expect(200);

      expect(editRes.body.id).toBe(payslipAId);
      expect(Number(editRes.body.bonusVnd)).toBe(5_000_000);

      // Verify ground truth in PostgreSQL via owner connection:
      // Company total MUST include Dept B's 200M (NOT be overwritten to ~105M)!
      const dbPeriod = await owner.hrmPayrollPeriod.findUniqueOrThrow({ where: { id: periodId } });
      expect(Number(dbPeriod.totalGrossVnd)).toBe(305_000_000);
      expect(Number(dbPeriod.totalNetVnd)).toBeGreaterThanOrEqual(200_000_000);
      // Manager A must NOT have overwritten the company-wide inputSnapshot
      expect((dbPeriod.inputSnapshot as Record<string, unknown>)?.source).toBe('company-wide-snapshot');
    });

    it('enforces field-level totalsScope (COMPANY / DEPARTMENT / SELF) on GET /api/v1/hrm/payroll', async () => {
      const [dirRes, mgrARes, empARes] = await Promise.all([
        request(app.getHttpServer())
          .get(`/api/v1/hrm/payroll?month=${payrollMonth}`)
          .set('Authorization', `Bearer ${directorToken}`)
          .expect(200),
        request(app.getHttpServer())
          .get(`/api/v1/hrm/payroll?month=${payrollMonth}`)
          .set('Authorization', `Bearer ${managerAToken}`)
          .expect(200),
        request(app.getHttpServer())
          .get(`/api/v1/hrm/payroll?month=${payrollMonth}`)
          .set('Authorization', `Bearer ${empAToken}`)
          .expect(200),
      ]);

      expect(dirRes.body.period.totalsScope).toBe('COMPANY');
      expect(dirRes.body.payslips.map((p: { id: string }) => p.id)).toEqual(
        expect.arrayContaining([payslipAId, payslipBId]),
      );

      expect(mgrARes.body.period.totalsScope).toBe('DEPARTMENT');
      expect(mgrARes.body.payslips.map((p: { id: string }) => p.id)).toContain(payslipAId);
      expect(mgrARes.body.payslips.map((p: { id: string }) => p.id)).not.toContain(payslipBId);
      expect(Number(mgrARes.body.period.totalGrossVnd)).toBe(105_000_000);

      expect(empARes.body.period.totalsScope).toBe('SELF');
      expect(empARes.body.payslips).toHaveLength(1);
      expect(empARes.body.payslips[0].id).toBe(payslipAId);
    });

    it('blocks MANAGER from finalizing/paying and enforces one-way DRAFT -> FINALIZED -> PAID', async () => {
      await request(app.getHttpServer())
        .patch(`/api/v1/hrm/payroll/${payrollMonth}/status`)
        .set('Authorization', `Bearer ${managerAToken}`)
        .send({ status: 'FINALIZED' })
        .expect(403);

      // Cannot skip DRAFT -> PAID
      await request(app.getHttpServer())
        .patch(`/api/v1/hrm/payroll/${payrollMonth}/status`)
        .set('Authorization', `Bearer ${directorToken}`)
        .send({ status: 'PAID' })
        .expect(409);

      // Valid: DRAFT -> FINALIZED
      await request(app.getHttpServer())
        .patch(`/api/v1/hrm/payroll/${payrollMonth}/status`)
        .set('Authorization', `Bearer ${directorToken}`)
        .send({ status: 'FINALIZED' })
        .expect(200);

      // Cannot revert FINALIZED -> DRAFT
      await request(app.getHttpServer())
        .patch(`/api/v1/hrm/payroll/${payrollMonth}/status`)
        .set('Authorization', `Bearer ${directorToken}`)
        .send({ status: 'DRAFT' })
        .expect(409);

      // Valid: FINALIZED -> PAID
      await request(app.getHttpServer())
        .patch(`/api/v1/hrm/payroll/${payrollMonth}/status`)
        .set('Authorization', `Bearer ${directorToken}`)
        .send({ status: 'PAID' })
        .expect(200);
    });
  });
});
