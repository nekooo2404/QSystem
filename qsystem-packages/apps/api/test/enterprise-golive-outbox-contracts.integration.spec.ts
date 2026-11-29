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
import { BackgroundJobsService } from '../src/infrastructure/queue/background-jobs.service';

/**
 * Enterprise Go-Live Integration Suite #2 (Real PostgreSQL + restricted `qsystem_app` role)
 * Covers:
 *  - Go-Live Checklist #5: Outbox & Background Jobs Resilience (dedup, crash/lease expiry, fail-closed DLQ, retry)
 *  - Go-Live Checklist #6: API Contract Parity (v1 vs legacy, cursor pagination, opt-in idempotency, auth exclusion)
 */
describe('Enterprise Go-Live: Real-DB Outbox Resilience & API Contracts', () => {
  const runId = randomUUID().slice(0, 8);
  const ownerUrl = process.env.RLS_OWNER_URL;
  if (!ownerUrl) {
    throw new Error('RLS_OWNER_URL must be set for real-PostgreSQL Go-Live integration tests');
  }
  const owner = new PrismaClient({ datasources: { db: { url: ownerUrl } } });
  const password = 'GoLiveOutbox!2026';

  let app: NestExpressApplication;
  let jobsService: BackgroundJobsService;

  let directorId = '';
  let projectId = '';
  let directorEmail = `gl-outbox-dir-${runId}@qsystem.local`;
  let directorToken = '';
  const createdTaskIds: string[] = [];
  const createdJobIds: string[] = [];
  const createdIdempotencyKeys: string[] = [];

  beforeAll(async () => {
    process.env.TEST_JWT_SECRET ??= 'golive-outbox-jwt-secret-32-chars-min-000';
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
    jobsService = app.get(BackgroundJobsService);

    const passwordHash = await argon2.hash(password);
    const dir = await owner.user.create({
      data: { email: directorEmail, name: 'GL Outbox Director', passwordHash, role: 'DIRECTOR' },
    });
    directorId = dir.id;
    const proj = await owner.project.create({
      data: { name: `GL Outbox Project ${runId}`, ownerId: directorId },
    });
    projectId = proj.id;

    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .set('x-test-suite-id', `gl-outbox-${runId}`)
      .send({ email: directorEmail, password })
      .expect(201);
    directorToken = loginRes.body.accessToken as string;
  });

  afterAll(async () => {
    if (createdTaskIds.length > 0) {
      await owner.task.deleteMany({ where: { id: { in: createdTaskIds } } });
    }
    if (projectId) {
      await owner.project.deleteMany({ where: { id: projectId } });
    }
    if (createdJobIds.length > 0) {
      await owner.backgroundJob.deleteMany({ where: { id: { in: createdJobIds } } });
    }
    if (createdIdempotencyKeys.length > 0) {
      await owner.idempotencyKey.deleteMany({ where: { key: { in: createdIdempotencyKeys } } });
    }
    if (directorId) {
      await owner.auditLog.deleteMany({ where: { actorId: directorId } });
      await owner.refreshToken.deleteMany({ where: { userId: directorId } });
      await owner.user.deleteMany({ where: { id: directorId } });
    }
    await app?.close();
    await owner.$disconnect();
  });

  describe('Checklist #5: Outbox & Background Job Resilience (Real PostgreSQL)', () => {
    it('deduplicates concurrent/repeat job enqueues by deterministic dedupKey', async () => {
      const dedupKey = `golive-dedup-${runId}`;
      const viewer = { id: directorId, role: 'DIRECTOR' as const, managedDepartmentIds: [] };

      const first = await jobsService.enqueue(viewer, {
        type: 'REPORT_EXPORT',
        payload: { scope: 'golive', runId },
        dedupKey,
      });
      createdJobIds.push(first.job.id);

      const second = await jobsService.enqueue(viewer, {
        type: 'REPORT_EXPORT',
        payload: { scope: 'golive', runId },
        dedupKey,
      });

      expect(second.job.id).toBe(first.job.id);
    });

    it('reaps crashed worker lease (expired lockedUntil) and completes job on next tick', async () => {
      const customType = `GOLIVE_REAP_${runId}`;
      let handledCount = 0;
      jobsService.registerHandler(customType, async () => {
        handledCount += 1;
        return { recovered: true };
      });

      // Seed a simulated crashed-worker RUNNING job with expired lease in PostgreSQL
      const crashed = await owner.backgroundJob.create({
        data: {
          type: customType,
          status: 'RUNNING',
          actorId: directorId,
          payload: { runId },
          lockedBy: 'crashed-worker-instance-old',
          lockedUntil: new Date(Date.now() - 60_000),
          attempts: 1,
          maxAttempts: 5,
        },
      });
      createdJobIds.push(crashed.id);

      const summary = await jobsService.tick({ batchSize: 50, concurrency: 2, leaseMs: 15_000 });
      expect(summary.reaped).toBeGreaterThanOrEqual(1);
      expect(handledCount).toBe(1);

      const after = await owner.backgroundJob.findUniqueOrThrow({ where: { id: crashed.id } });
      expect(after.status).toBe('COMPLETED');
      expect((after.result as Record<string, unknown>)?.recovered).toBe(true);
    });

    it('moves job with NO_HANDLER_REGISTERED to DEAD (fail-closed) and allows DIRECTOR DLQ inspect & retry', async () => {
      const orphanType = `UNREGISTERED_HANDLER_${runId}`;
      const orphan = await owner.backgroundJob.create({
        data: {
          type: orphanType,
          status: 'QUEUED',
          actorId: directorId,
          payload: { runId },
          attempts: 0,
          maxAttempts: 3,
        },
      });
      createdJobIds.push(orphan.id);

      await jobsService.tick({ batchSize: 50, concurrency: 2, leaseMs: 15_000 });

      const deadRow = await owner.backgroundJob.findUniqueOrThrow({ where: { id: orphan.id } });
      expect(deadRow.status).toBe('DEAD');
      expect(deadRow.error).toContain('NO_HANDLER_REGISTERED');

      // DIRECTOR inspects DLQ via HTTP
      const dlqRes = await request(app.getHttpServer())
        .get('/api/v1/jobs/dead-letter')
        .set('Authorization', `Bearer ${directorToken}`)
        .expect(200);
      expect(dlqRes.body.jobs.some((j: { id: string }) => j.id === orphan.id)).toBe(true);

      // DIRECTOR retries DEAD job via HTTP -> back to QUEUED
      const retryRes = await request(app.getHttpServer())
        .post(`/api/v1/jobs/dead-letter/${orphan.id}/retry`)
        .set('Authorization', `Bearer ${directorToken}`)
        .expect(201);
      expect(retryRes.body.ok).toBe(true);
      expect(retryRes.body.job.status).toBe('QUEUED');
    });
  });

  describe('Checklist #6: API Contract Parity, Opt-in Idempotency & Auth Exclusion', () => {
    it('returns cursor pagination contract { items, pageInfo } on GET /api/v1/crm/customers', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/crm/customers?limit=10')
        .set('Authorization', `Bearer ${directorToken}`)
        .expect(200);

      expect(Array.isArray(res.body.items)).toBe(true);
      expect(res.body.pageInfo).toBeDefined();
      expect(typeof res.body.pageInfo.hasMore).toBe('boolean');
    });

    it('replays POST /api/v1/tasks with identical Idempotency-Key without duplicate DB rows', async () => {
      const idemKey = `golive-task-idem-${runId}`;
      createdIdempotencyKeys.push(idemKey);

      const taskPayload = {
        title: `Idempotent Task ${runId}`,
        what: `Idempotent Task ${runId}`,
        who: directorId,
        assigneeId: directorId,
        when: '2026-12-31',
        dueDate: '2026-12-31',
        where: 'HQ',
        projectId,
      };

      const first = await request(app.getHttpServer())
        .post('/api/v1/tasks')
        .set('Authorization', `Bearer ${directorToken}`)
        .set('Idempotency-Key', idemKey)
        .send(taskPayload)
        .expect(201);

      const createdId = (first.body.id ?? first.body.task?.id) as string;
      expect(createdId).toBeTruthy();
      createdTaskIds.push(createdId);

      const replay = await request(app.getHttpServer())
        .post('/api/v1/tasks')
        .set('Authorization', `Bearer ${directorToken}`)
        .set('Idempotency-Key', idemKey)
        .send(taskPayload)
        .expect(201);

      const replayId = (replay.body.id ?? replay.body.task?.id) as string;
      expect(replayId).toBe(createdId);
      expect(replay.headers['x-idempotency-replayed']).toBe('true');
    });

    it('NEVER caches auth endpoints (/auth/login) even when Idempotency-Key header is sent', async () => {
      const authKey = `golive-auth-key-${runId}`;
      createdIdempotencyKeys.push(authKey);

      await request(app.getHttpServer())
        .post('/auth/login')
        .set('x-test-suite-id', `gl-auth-idem-${runId}`)
        .set('Idempotency-Key', authKey)
        .send({ email: directorEmail, password })
        .expect(201);

      const stored = await owner.idempotencyKey.findMany({ where: { key: authKey } });
      expect(stored).toHaveLength(0);
    });
  });
});
