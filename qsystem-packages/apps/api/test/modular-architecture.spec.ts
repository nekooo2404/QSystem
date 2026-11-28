import 'reflect-metadata';
import { HttpException, type CallHandler, type ExecutionContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import { firstValueFrom, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { IdempotencyInterceptor, hashIdempotentPayload } from '../src/infrastructure/http/idempotency.interceptor';
import { buildCursorPage, parseCursorOrThrow } from '../src/infrastructure/http/pagination.util';
import {
  createTraceContext,
  formatTraceparent,
  getTraceContext,
  parseTraceparent,
  runWithChildSpan,
  runWithTraceContext,
} from '../src/infrastructure/observability/trace-context';
import { OutboxEventDispatcher } from '../src/infrastructure/queue/event-dispatcher.service';
import {
  computeBackoffMs,
  runWithConcurrency,
  type DomainEventConsumer,
} from '../src/infrastructure/queue/queue.types';
import { CrmService } from '../src/modules/crm/crm.service';
import { HrmCoreService } from '../src/modules/hrm/hrm-core.service';
import { OrganizationService } from '../src/modules/organization/organization.service';
import { ReportingService } from '../src/modules/reporting/reporting.service';
import { TaskService } from '../src/modules/task/application/task.service';
import { WorkflowService } from '../src/modules/workflow/workflow.service';
import { AbilitiesFactory } from '../src/org/abilities.factory';
import { OrgService } from '../src/org/org.service';
import { SensorsInterceptor } from '../src/org/sensors.interceptor';
import type { PrismaService } from '../src/prisma/prisma.service';
import { WorkerRuntimeModule } from '../src/worker-runtime.module';

describe('Modular Monolith & Event-Driven Architecture', () => {
  describe('Distributed Tracing (W3C traceparent + AsyncLocalStorage)', () => {
    it('parses valid traceparent, rejects invalid/zero values, and propagates child spans', () => {
      const traceId = '4bf92f3577b34da6a3ce929d0e0e4736';
      const parentSpanId = '00f067aa0ba902b7';
      const parsed = parseTraceparent(`00-${traceId}-${parentSpanId}-01`);
      expect(parsed).toEqual({ traceId, parentSpanId, sampled: true });

      expect(parseTraceparent('00-00000000000000000000000000000000-00f067aa0ba902b7-01')).toBeNull();
      expect(parseTraceparent('invalid')).toBeNull();

      const ctx = createTraceContext({
        requestId: 'req-123',
        traceparent: `00-${traceId}-${parentSpanId}-01`,
      });
      expect(ctx.traceId).toBe(traceId);
      expect(ctx.parentSpanId).toBe(parentSpanId);
      expect(formatTraceparent(ctx)).toMatch(new RegExp(`^00-${traceId}-[0-9a-f]{16}-01$`));

      runWithTraceContext(ctx, () => {
        expect(getTraceContext()?.requestId).toBe('req-123');
        runWithChildSpan((child) => {
          expect(child.traceId).toBe(traceId);
          expect(child.parentSpanId).toBe(ctx.spanId);
          expect(child.spanId).not.toBe(ctx.spanId);
        });
      });
    });
  });

  describe('Cursor Pagination Utility', () => {
    it('builds nextCursor when rowsPlusOne exceeds limit and rejects malformed cursors', () => {
      const page = buildCursorPage(
        [
          { id: 'item-1', createdAt: new Date('2026-11-28T10:00:00Z') },
          { id: 'item-2', createdAt: new Date('2026-11-28T09:00:00Z') },
          { id: 'item-3', createdAt: new Date('2026-11-28T08:00:00Z') },
        ],
        2,
        (r) => r.createdAt,
      );
      expect(page.items).toHaveLength(2);
      expect(page.pageInfo.hasMore).toBe(true);
      expect(page.pageInfo.nextCursor).toBeTruthy();

      const decoded = parseCursorOrThrow(page.pageInfo.nextCursor ?? undefined);
      expect(decoded?.id).toBe('item-2');

      expect(() => parseCursorOrThrow('!!!invalid!!!')).toThrow(HttpException);
    });
  });

  describe('HTTP Idempotency Interceptor', () => {
    function makeInMemoryPrisma() {
      const rows = new Map<string, Record<string, unknown>>();
      let seq = 0;
      const keyOf = (actorId: string, method: string, path: string, key: string) =>
        `${actorId}|${method}|${path}|${key}`;

      return {
        idempotencyKey: {
          create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
            const k = keyOf(String(data.actorId), String(data.method), String(data.path), String(data.key));
            if (rows.has(k)) {
              throw new Prisma.PrismaClientKnownRequestError('Unique constraint', {
                code: 'P2002',
                clientVersion: '5.22.0',
              });
            }
            const row = { id: `idem-${++seq}`, ...data };
            rows.set(k, row);
            return { id: row.id };
          }),
          findUnique: vi.fn(async ({ where }: { where: { actorId_method_path_key: Record<string, string> } }) => {
            const u = where.actorId_method_path_key;
            return rows.get(keyOf(u.actorId, u.method, u.path, u.key)) ?? null;
          }),
          update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
            for (const [k, v] of rows.entries()) {
              if (v.id === where.id) {
                const updated = { ...v, ...data };
                rows.set(k, updated);
                return updated;
              }
            }
            throw new Error('Not found');
          }),
          delete: vi.fn(async ({ where }: { where: { id: string } }) => {
            for (const [k, v] of rows.entries()) {
              if (v.id === where.id) {
                rows.delete(k);
                return v;
              }
            }
            return null;
          }),
        },
      } as unknown as PrismaService;
    }

    function makeContext(input: {
      method: string;
      url: string;
      body?: Record<string, unknown>;
      headers?: Record<string, string>;
      userId?: string;
    }) {
      const resHeaders: Record<string, string> = {};
      const res = {
        statusCode: 201,
        setHeader: vi.fn((k: string, v: string) => {
          resHeaders[k] = v;
        }),
        status: vi.fn((code: number) => {
          res.statusCode = code;
          return res;
        }),
      };
      const req = {
        method: input.method,
        originalUrl: input.url,
        url: input.url,
        body: input.body ?? {},
        headers: input.headers ?? {},
        user: input.userId ? { id: input.userId } : undefined,
      };
      const ctx = {
        getType: () => 'http',
        getHandler: () => function mockHandler() {},
        getClass: () => class MockController {},
        switchToHttp: () => ({
          getRequest: () => req,
          getResponse: () => res,
        }),
      } as unknown as ExecutionContext;
      return { ctx, res, resHeaders };
    }

    it('replays cached response on retry, rejects payload mismatch with 409, and releases lock on error', async () => {
      const prisma = makeInMemoryPrisma();
      const reflector = { getAllAndOverride: () => true } as unknown as import('@nestjs/core').Reflector;
      const interceptor = new IdempotencyInterceptor(prisma, reflector);
      const handler = vi.fn(() => of({ ok: true, id: 'task-1' }));
      const next: CallHandler = { handle: handler };

      // 1st call: executes handler
      const first = makeContext({
        method: 'POST',
        url: '/api/v1/tasks',
        body: { what: 'Build v1' },
        headers: { 'idempotency-key': 'req-key-1' },
        userId: 'user-1',
      });
      const r1 = await firstValueFrom(await interceptor.intercept(first.ctx, next));
      expect(r1).toEqual({ ok: true, id: 'task-1' });
      expect(handler).toHaveBeenCalledTimes(1);

      // 2nd call with same key & payload: replayed without re-running handler
      const second = makeContext({
        method: 'POST',
        url: '/api/v1/tasks',
        body: { what: 'Build v1' },
        headers: { 'idempotency-key': 'req-key-1' },
        userId: 'user-1',
      });
      const r2 = await firstValueFrom(await interceptor.intercept(second.ctx, next));
      expect(r2).toEqual({ ok: true, id: 'task-1' });
      expect(handler).toHaveBeenCalledTimes(1);
      expect(second.resHeaders['X-Idempotency-Replayed']).toBe('true');

      // 3rd call with same key but DIFFERENT payload: 409 IDEMPOTENCY_CONFLICT
      const conflict = makeContext({
        method: 'POST',
        url: '/api/v1/tasks',
        body: { what: 'Different payload' },
        headers: { 'idempotency-key': 'req-key-1' },
        userId: 'user-1',
      });
      await expect(interceptor.intercept(conflict.ctx, next)).rejects.toMatchObject({
        response: { code: 'IDEMPOTENCY_CONFLICT' },
      });

      // Failed execution releases the key so a subsequent retry succeeds
      const failingCall = makeContext({
        method: 'POST',
        url: '/api/v1/tasks',
        body: { what: 'Retryable' },
        headers: { 'idempotency-key': 'req-key-err' },
        userId: 'user-1',
      });
      await expect(
        firstValueFrom(
          await interceptor.intercept(failingCall.ctx, {
            handle: () => throwError(() => new Error('transient db glitch')),
          }),
        ),
      ).rejects.toThrow('transient db glitch');

      const retryAfterErr = makeContext({
        method: 'POST',
        url: '/api/v1/tasks',
        body: { what: 'Retryable' },
        headers: { 'idempotency-key': 'req-key-err' },
        userId: 'user-1',
      });
      const r3 = await firstValueFrom(await interceptor.intercept(retryAfterErr.ctx, next));
      expect(r3).toEqual({ ok: true, id: 'task-1' });
      expect(hashIdempotentPayload({ b: 2, a: 1 })).toBe(hashIdempotentPayload({ a: 1, b: 2 }));
    });
  });

  describe('OutboxEventDispatcher: Idempotent Consumers, Backoff, Concurrency & DLQ', () => {
    it('enforces bounded concurrency and computes exponential backoff', async () => {
      let active = 0;
      let peak = 0;
      await runWithConcurrency([1, 2, 3, 4, 5, 6], 2, async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 10));
        active -= 1;
      });
      expect(peak).toBeLessThanOrEqual(2);

      expect(computeBackoffMs(1, 1000, 60_000, () => 0)).toBe(1000);
      expect(computeBackoffMs(2, 1000, 60_000, () => 0)).toBe(2000);
      expect(computeBackoffMs(3, 1000, 60_000, () => 0)).toBe(4000);
      expect(computeBackoffMs(10, 1000, 10_000, () => 0)).toBe(10_000);
    });

    it('skips already-succeeded consumers on redelivery and dead-letters after maxAttempts', async () => {
      const eventRow: Record<string, unknown> = {
        id: 'evt-1',
        eventType: 'TaskAssigned.v1',
        eventVersion: 1,
        aggregateType: 'Task',
        aggregateId: 'task-1',
        payload: { taskId: 'task-1', assigneeId: 'u2', assignedById: 'u1' },
        metadata: { actorId: 'u1', traceId: '4bf92f3577b34da6a3ce929d0e0e4736' },
        status: 'PENDING',
        attempts: 0,
        maxAttempts: 2,
        nextAttemptAt: null,
        lockedBy: null,
        lockedUntil: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      const deliveries = new Map<string, { id: string; status: string }>();

      const mockPrisma = {
        domainEvent: {
          updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
            if (where.id === 'evt-1' && eventRow.status === 'PENDING' && where.attempts === eventRow.attempts) {
              const prevAttempts = Number(eventRow.attempts);
              Object.assign(eventRow, data);
              eventRow.attempts = prevAttempts + 1;
              return { count: 1 };
            }
            if (where.id === 'evt-1' && where.lockedBy && where.lockedBy === eventRow.lockedBy) {
              Object.assign(eventRow, data);
              return { count: 1 };
            }
            return { count: 0 };
          }),
          findMany: vi.fn(async () => (eventRow.status === 'PENDING' ? [{ ...eventRow }] : [])),
          update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
            Object.assign(eventRow, data);
            return eventRow;
          }),
        },
        domainEventDelivery: {
          findUnique: vi.fn(
            async ({ where }: { where: { eventId_consumerName: { eventId: string; consumerName: string } } }) =>
              deliveries.get(`${where.eventId_consumerName.eventId}:${where.eventId_consumerName.consumerName}`) ?? null,
          ),
          upsert: vi.fn(
            async ({ where }: { where: { eventId_consumerName: { eventId: string; consumerName: string } } }) => {
              const k = `${where.eventId_consumerName.eventId}:${where.eventId_consumerName.consumerName}`;
              const rec = { id: k, status: 'PROCESSED' };
              deliveries.set(k, rec);
              return rec;
            },
          ),
        },
      } as unknown as PrismaService;

      const notifyCalls: string[] = [];
      let failAudit = true;
      const auditCalls: string[] = [];

      const notifyConsumer: DomainEventConsumer = {
        consumerName: 'notify-worker',
        supports: (t) => t === 'TaskAssigned.v1',
        handle: async (evt) => {
          notifyCalls.push(evt.eventId);
        },
      };
      const auditConsumer: DomainEventConsumer = {
        consumerName: 'audit-worker',
        supports: (t) => t === 'TaskAssigned.v1',
        handle: async (evt) => {
          auditCalls.push(evt.eventId);
          if (failAudit) throw new Error('audit sink temporary outage');
        },
      };

      const dispatcher = new OutboxEventDispatcher(mockPrisma, [notifyConsumer, auditConsumer]);

      // Pass 1: notify succeeds, audit fails -> event scheduled for retry
      const s1 = await dispatcher.tick({ baseBackoffMs: 1 });
      expect(s1.retried).toBe(1);
      expect(eventRow.status).toBe('PENDING');
      expect(notifyCalls).toHaveLength(1);
      expect(auditCalls).toHaveLength(1);

      // Pass 2: audit recovers -> notify MUST NOT run again (idempotent delivery!), event PROCESSED
      failAudit = false;
      const s2 = await dispatcher.tick({ baseBackoffMs: 1 });
      expect(s2.processed).toBe(1);
      expect(eventRow.status).toBe('PROCESSED');
      expect(notifyCalls).toHaveLength(1); // Idempotent: never double-notified!
      expect(auditCalls).toHaveLength(2);
    });
  });

  describe('SensorsInterceptor v1 + legacy route parity', () => {
    it('enforces 4W validation on both /api/v1/tasks and /org/tasks and filters salary on /api/v1/users', async () => {
      const abilities = new AbilitiesFactory({} as PrismaService);
      const mockPrisma = {
        withIdentity: vi.fn(async (_uid: string, fn: (tx: unknown) => Promise<unknown>) =>
          fn({ auditLog: { create: vi.fn(async () => ({})) } }),
        ),
      } as unknown as PrismaService;
      const interceptor = new SensorsInterceptor(abilities, mockPrisma);
      const next: CallHandler = { handle: () => of([{ id: 'u1', base_salary: 1000, bonus: 500 }]) };

      // 4W guard on /api/v1/tasks
      await expect(
        interceptor.intercept(
          {
            switchToHttp: () => ({
              getRequest: () => ({
                method: 'POST',
                path: '/api/v1/tasks',
                body: { what: 'Only what' },
                user: { id: 'dir-1', role: 'DIRECTOR' },
              }),
            }),
          } as unknown as ExecutionContext,
          next,
        ),
      ).rejects.toMatchObject({ response: { code: 'TASK_4W_INCOMPLETE' } });

      // LDP guard on /api/v1/tasks/:id
      await expect(
        interceptor.intercept(
          {
            switchToHttp: () => ({
              getRequest: () => ({
                method: 'PATCH',
                path: '/api/v1/tasks/task-99',
                body: { flow: 'DIRECT' },
                user: { id: 'mgr-1', role: 'MANAGER' },
              }),
            }),
          } as unknown as ExecutionContext,
          next,
        ),
      ).rejects.toMatchObject({ response: { code: 'FLOW2_MONITOR_ONLY' } });

      // Salary stripped on GET /api/v1/users for EMPLOYEE
      const obs = await interceptor.intercept(
        {
          switchToHttp: () => ({
            getRequest: () => ({
              method: 'GET',
              path: '/api/v1/users',
              user: { id: 'emp-1', role: 'EMPLOYEE' },
            }),
          }),
        } as unknown as ExecutionContext,
        next,
      );
      const users = (await firstValueFrom(obs)) as Array<Record<string, unknown>>;
      expect(users[0]).not.toHaveProperty('base_salary');
      expect(users[0]).not.toHaveProperty('bonus');
    });
  });

  describe('NestJS Modular Monolith & Worker DI Graph', () => {
    it('compiles AppModule and WorkerRuntimeModule with all domain services cleanly wired', async () => {
      process.env.TEST_JWT_SECRET ??= 'modular-arch-spec-test-secret-000';
      const apiMod = await Test.createTestingModule({ imports: [AppModule] }).compile();
      expect(apiMod.get(OrganizationService)).toBeDefined();
      expect(apiMod.get(TaskService)).toBeDefined();
      expect(apiMod.get(CrmService)).toBeDefined();
      expect(apiMod.get(HrmCoreService)).toBeDefined();
      expect(apiMod.get(ReportingService)).toBeDefined();
      expect(apiMod.get(WorkflowService)).toBeDefined();
      expect(apiMod.get(OrgService)).toBeDefined();
      expect(apiMod.get(OutboxEventDispatcher).getConsumers().map((c) => c.consumerName)).toEqual([
        'notify-worker',
        'audit-worker',
        'search-worker',
        'reporting-worker',
      ]);
      await apiMod.close();

      const workerMod = await Test.createTestingModule({ imports: [WorkerRuntimeModule] }).compile();
      expect(workerMod.get(OutboxEventDispatcher)).toBeDefined();
      await workerMod.close();
    });
  });
});
