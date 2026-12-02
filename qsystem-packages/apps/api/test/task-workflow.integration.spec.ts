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

describe('QTask Auto-Generated n8n Workflow Graph API (Real DB + RLS)', () => {
  const runId = randomUUID().slice(0, 8);
  const ownerUrl = process.env.RLS_OWNER_URL ?? process.env.DATABASE_URL;
  if (!ownerUrl) throw new Error('DATABASE_URL or RLS_OWNER_URL must be set');

  const owner = new PrismaClient({ datasources: { db: { url: ownerUrl } } });
  const password = 'QTaskWfPass!2026';

  let app: NestExpressApplication;
  let appPrisma: PrismaService;

  let directorId = '';
  let directorToken = '';
  let projectId = '';
  let taskAId = '';
  let taskBId = '';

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
    const dir = await owner.user.create({
      data: {
        email: `wf-dir-${runId}@qtask.test`,
        name: `WF Director ${runId}`,
        role: 'DIRECTOR',
        passwordHash,
        tenantId: 'qsystem-default',
      },
    });
    directorId = dir.id;

    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .set('x-test-suite-id', `task-workflow-${runId}`)
      .send({ email: dir.email, password });
    expect([200, 201]).toContain(loginRes.status);
    directorToken = loginRes.body.accessToken as string;

    const proj = await owner.project.create({
      data: {
        name: `Dự án Workflow ${runId}`,
        ownerId: directorId,
      },
    });
    projectId = proj.id;
  });

  afterAll(async () => {
    if (taskAId || taskBId) {
      const ids = [taskAId, taskBId].filter(Boolean);
      await owner.taskDependency.deleteMany({
        where: { OR: [{ taskId: { in: ids } }, { dependsOnTaskId: { in: ids } }] },
      });
      await owner.task.deleteMany({ where: { id: { in: ids } } });
    }
    if (projectId) {
      await owner.project.deleteMany({ where: { id: projectId } });
    }
    if (directorId) {
      await owner.user.deleteMany({ where: { id: directorId } });
    }
    await app?.close();
    await appPrisma?.$disconnect();
    await owner.$disconnect();
  });

  it('returns visible tasks and explicit dependency edges for the n8n workflow canvas', async () => {
    const resA = await request(app.getHttpServer())
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${directorToken}`)
      .set('Idempotency-Key', `wf-a-${runId}`)
      .send({
        title: `Thiết kế API ${runId}`,
        what: `Thiết kế API ${runId}`,
        who: directorId,
        when: '2026-12-10',
        where: 'QSystem',
        assigneeId: directorId,
        assigneeName: `WF Director ${runId}`,
        projectId,
        status: 'Hoàn thành',
        dueDate: '2026-12-10',
      });
    expect(resA.status, JSON.stringify(resA.body)).toBe(201);
    taskAId = (resA.body.task?.id ?? resA.body.id) as string;

    const resB = await request(app.getHttpServer())
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${directorToken}`)
      .set('Idempotency-Key', `wf-b-${runId}`)
      .send({
        title: `Triển khai Frontend ${runId}`,
        what: `Triển khai Frontend ${runId}`,
        who: directorId,
        when: '2026-12-15',
        where: 'QSystem',
        assigneeId: directorId,
        assigneeName: `WF Director ${runId}`,
        projectId,
        status: 'Đang làm',
        dueDate: '2026-12-15',
      });
    expect(resB.status, JSON.stringify(resB.body)).toBe(201);
    taskBId = (resB.body.task?.id ?? resB.body.id) as string;

    const depRes = await request(app.getHttpServer())
      .post(`/api/v1/tasks/${taskBId}/dependencies`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ dependsOnTaskId: taskAId });
    expect([200, 201]).toContain(depRes.status);

    const wfRes = await request(app.getHttpServer())
      .get('/api/v1/tasks/workflow-graph')
      .set('Authorization', `Bearer ${directorToken}`);
    expect(wfRes.status).toBe(200);
    expect(Array.isArray(wfRes.body.tasks)).toBe(true);
    expect(wfRes.body.tasks.some((t: { id: string }) => t.id === taskAId)).toBe(true);
    expect(wfRes.body.tasks.some((t: { id: string }) => t.id === taskBId)).toBe(true);
    expect(
      wfRes.body.dependencies.some(
        (d: { fromTaskId: string; toTaskId: string }) => d.fromTaskId === taskAId && d.toTaskId === taskBId,
      ),
    ).toBe(true);
  });
});
