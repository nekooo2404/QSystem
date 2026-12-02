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

describe('Phase 1: 9-Role RBAC/RLS & QFlow Dynamic Approval Workflows (Real DB)', () => {
  const runId = randomUUID().slice(0, 8);
  const ownerUrl = process.env.RLS_OWNER_URL ?? process.env.DATABASE_URL;
  if (!ownerUrl) {
    throw new Error('DATABASE_URL or RLS_OWNER_URL must be set');
  }
  const owner = new PrismaClient({ datasources: { db: { url: ownerUrl } } });
  const password = 'QFlowPass!2026';

  let app: NestExpressApplication;
  let appPrisma: PrismaService;

  let deptId = '';
  let directorId = '';
  let hrId = '';
  let accountantId = '';
  let employeeId = '';

  let directorToken = '';
  let hrToken = '';
  let accountantToken = '';
  let employeeToken = '';

  let customDefId = '';
  let createdRequestId = '';

  async function loginAs(email: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .set('x-test-suite-id', `qflow-roles-${runId}-${email}`)
      .send({ email, password });
    expect([200, 201]).toContain(res.status);
    return res.body.accessToken as string;
  }

  beforeAll(async () => {
    const modRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = modRef.createNestApplication<NestExpressApplication>();
    app.use(cookieParser());
    applyHttpHardening(app);
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    appPrisma = app.get(PrismaService);

    const passwordHash = await argon2.hash(password);
    const dept = await owner.department.create({
      data: { name: `QFlow Dept ${runId}`, tenantId: 'qsystem-default' },
    });
    deptId = dept.id;

    const [dir, hr, acc, emp] = await Promise.all([
      owner.user.create({
        data: {
          email: `dir-${runId}@qflow.test`,
          name: `Director ${runId}`,
          role: 'DIRECTOR',
          passwordHash,
          departmentId: deptId,
          tenantId: 'qsystem-default',
        },
      }),
      owner.user.create({
        data: {
          email: `hr-${runId}@qflow.test`,
          name: `HR ${runId}`,
          role: 'HR',
          passwordHash,
          departmentId: deptId,
          tenantId: 'qsystem-default',
        },
      }),
      owner.user.create({
        data: {
          email: `acc-${runId}@qflow.test`,
          name: `Accountant ${runId}`,
          role: 'ACCOUNTANT',
          passwordHash,
          departmentId: deptId,
          tenantId: 'qsystem-default',
        },
      }),
      owner.user.create({
        data: {
          email: `emp-${runId}@qflow.test`,
          name: `Employee ${runId}`,
          role: 'EMPLOYEE',
          passwordHash,
          departmentId: deptId,
          tenantId: 'qsystem-default',
        },
      }),
    ]);

    directorId = dir.id;
    hrId = hr.id;
    accountantId = acc.id;
    employeeId = emp.id;

    directorToken = await loginAs(dir.email);
    hrToken = await loginAs(hr.email);
    accountantToken = await loginAs(acc.email);
    employeeToken = await loginAs(emp.email);
  });

  afterAll(async () => {
    if (createdRequestId) {
      await owner.flowRequest.deleteMany({ where: { id: createdRequestId } });
    }
    if (customDefId) {
      await owner.workflowDefinition.deleteMany({ where: { id: customDefId } });
    }
    const userIds = [directorId, hrId, accountantId, employeeId].filter(Boolean);
    if (userIds.length > 0) {
      await owner.approvalDelegation.deleteMany({
        where: { OR: [{ fromUserId: { in: userIds } }, { toUserId: { in: userIds } }] },
      });
      await owner.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
      await owner.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
      await owner.user.deleteMany({ where: { id: { in: userIds } } });
    }
    if (deptId) {
      await owner.department.deleteMany({ where: { id: deptId } });
    }
    await owner.$disconnect();
    await appPrisma?.onModuleDestroy();
    await app?.close();
  });

  it('authenticates new specialist roles (HR, ACCOUNTANT) and returns their permissions via /me', async () => {
    const hrMe = await request(app.getHttpServer())
      .get('/me')
      .set('Authorization', `Bearer ${hrToken}`);
    expect(hrMe.status).toBe(200);
    expect(hrMe.body.role).toBe('HR');
    expect(hrMe.body.permissions).toContain('hrm.profile.write');

    const accMe = await request(app.getHttpServer())
      .get('/me')
      .set('Authorization', `Bearer ${accountantToken}`);
    expect(accMe.status).toBe(200);
    expect(accMe.body.role).toBe('ACCOUNTANT');
    expect(accMe.body.permissions).toContain('finance.manage');
    expect(accMe.body.permissions).toContain('payroll.read');
  });

  it('bootstraps 5 default workflows and enforces DIRECTOR-only workflow definition creation', async () => {
    const listRes = await request(app.getHttpServer())
      .get('/api/v1/flow/definitions')
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(listRes.status).toBe(200);
    expect(Array.isArray(listRes.body.items)).toBe(true);
    expect(listRes.body.items.length).toBeGreaterThanOrEqual(5);

    // Non-director cannot create workflow definitions
    const forbiddenRes = await request(app.getHttpServer())
      .post('/api/v1/flow/definitions')
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        code: `FORBIDDEN_${runId.toUpperCase()}`,
        name: 'Không được phép',
        category: 'EXPENSE_CLAIM',
        steps: [{ name: 'Duyệt', requiredRole: 'ACCOUNTANT', allowDelegation: true }],
      });
    expect(forbiddenRes.status).toBe(403);

    // Director creates custom 2-step workflow (ACCOUNTANT -> DIRECTOR >= 5M VND)
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/flow/definitions')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        code: `TEST_EXP_${runId.toUpperCase()}`,
        name: `Chi phí test ${runId}`,
        category: 'EXPENSE_CLAIM',
        description: 'Quy trình test 2 bước',
        allowSelfApproval: false,
        steps: [
          { name: 'Kế toán kiểm tra', requiredRole: 'ACCOUNTANT', minAmountVnd: null, allowDelegation: true },
          { name: 'Giám đốc duyệt', requiredRole: 'DIRECTOR', minAmountVnd: 5_000_000, allowDelegation: false },
        ],
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.definition.steps).toHaveLength(2);
    customDefId = createRes.body.definition.id as string;
  });

  it('runs a 2-step FlowRequest end-to-end with RLS, separation of duties, and outbox events', async () => {
    const submitRes = await request(app.getHttpServer())
      .post('/api/v1/flow/requests')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({
        definitionId: customDefId,
        title: `Thanh toán hội thảo ${runId}`,
        amountVnd: 12_000_000,
        description: 'Hóa đơn hợp lệ đính kèm',
      });
    expect(submitRes.status).toBe(201);
    expect(submitRes.body.request.status).toBe('PENDING');
    expect(submitRes.body.request.steps).toHaveLength(2);
    expect(submitRes.body.request.canAct).toBe(false);
    createdRequestId = submitRes.body.request.id as string;

    // Requester cannot self-approve
    const selfApprove = await request(app.getHttpServer())
      .post(`/api/v1/flow/requests/${createdRequestId}/decide`)
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ action: 'APPROVE' });
    expect(selfApprove.status).toBe(403);

    // HR is not assigned to step 0 (ACCOUNTANT) -> forbidden
    const wrongRole = await request(app.getHttpServer())
      .post(`/api/v1/flow/requests/${createdRequestId}/decide`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ action: 'APPROVE' });
    expect([403, 404]).toContain(wrongRole.status);

    // ACCOUNTANT sees request in pending_approval and approves step 0 -> IN_PROGRESS
    const accPending = await request(app.getHttpServer())
      .get('/api/v1/flow/requests?scope=pending_approval')
      .set('Authorization', `Bearer ${accountantToken}`);
    expect(accPending.status).toBe(200);
    expect(accPending.body.items.some((r: { id: string }) => r.id === createdRequestId)).toBe(true);

    const step0 = await request(app.getHttpServer())
      .post(`/api/v1/flow/requests/${createdRequestId}/decide`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({ action: 'APPROVE', comment: 'Đã kiểm chứng từ' });
    expect(step0.status).toBe(201);
    expect(step0.body.request.status).toBe('IN_PROGRESS');
    expect(step0.body.request.currentStepIndex).toBe(1);

    // DIRECTOR approves step 1 -> APPROVED
    const step1 = await request(app.getHttpServer())
      .post(`/api/v1/flow/requests/${createdRequestId}/decide`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ action: 'APPROVE', comment: 'Đồng ý giải ngân' });
    expect(step1.status).toBe(201);
    expect(step1.body.request.status).toBe('APPROVED');

    // Outbox events persisted atomically
    const outboxRows = await owner.domainEvent.findMany({
      where: { aggregateId: createdRequestId },
      orderBy: { createdAt: 'asc' },
    });
    expect(outboxRows.map((e) => e.eventType)).toEqual([
      'FlowRequestCreated.v1',
      'FlowRequestDecided.v1',
      'FlowRequestDecided.v1',
    ]);
  });
});
