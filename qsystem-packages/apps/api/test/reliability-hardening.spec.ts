import { describe, expect, it, vi } from 'vitest';
import { firstValueFrom, of } from 'rxjs';
import {
  containsSensitiveResponseData,
  IdempotencyInterceptor,
  isExcludedAuthPath,
} from '../src/infrastructure/http/idempotency.interceptor';
import { IDEMPOTENT_METADATA_KEY } from '../src/infrastructure/http/idempotent.decorator';
import { BackgroundJobsService } from '../src/infrastructure/queue/background-jobs.service';
import { OutboxEventDispatcher } from '../src/infrastructure/queue/event-dispatcher.service';

function makeHttpContext(opts: {
  method?: string;
  url?: string;
  userId?: string;
  headers?: Record<string, string>;
  body?: unknown;
  handler?: object;
}) {
  const resHeaders: Record<string, string> = {};
  const res = {
    statusCode: 201,
    setHeader: vi.fn((k: string, v: string) => {
      resHeaders[k] = v;
    }),
    status: vi.fn(),
  };
  const req = {
    method: opts.method ?? 'POST',
    originalUrl: opts.url ?? '/api/v1/tasks',
    url: opts.url ?? '/api/v1/tasks',
    user: opts.userId ? { id: opts.userId } : undefined,
    headers: opts.headers ?? { 'idempotency-key': 'idem-key-123' },
    body: opts.body ?? { title: 'Test' },
  };
  const handler = opts.handler ?? (() => undefined);
  return {
    resHeaders,
    res,
    ctx: {
      getType: () => 'http',
      getHandler: () => handler,
      getClass: () => class DummyController {},
      switchToHttp: () => ({
        getRequest: () => req,
        getResponse: () => res,
      }),
    },
  };
}

describe('Section 4.2, 4.3, 4.4 Architecture & Reliability Hardening', () => {
  describe('4.2 P0: Opt-in, Auth-Safe IdempotencyInterceptor', () => {
    it('bypasses endpoints NOT decorated with @Idempotent()', async () => {
      const createSpy = vi.fn();
      const prisma = { idempotencyKey: { create: createSpy } } as never;
      const reflector = { getAllAndOverride: vi.fn(() => false) } as never;
      const interceptor = new IdempotencyInterceptor(prisma, reflector);

      const { ctx } = makeHttpContext({ userId: 'u1', url: '/api/v1/tasks' });
      const obs = await interceptor.intercept(ctx as never, { handle: () => of({ ok: true }) });
      const out = await firstValueFrom(obs);

      expect(out).toEqual({ ok: true });
      expect(createSpy).not.toHaveBeenCalled();
    });

    it('unconditionally excludes /auth/* and unauthenticated requests even if decorated', async () => {
      const createSpy = vi.fn();
      const prisma = { idempotencyKey: { create: createSpy } } as never;
      const reflector = {
        getAllAndOverride: vi.fn((k: string) => k === IDEMPOTENT_METADATA_KEY),
      } as never;
      const interceptor = new IdempotencyInterceptor(prisma, reflector);

      // 1. Auth endpoint with authenticated user -> STILL excluded
      expect(isExcludedAuthPath('/auth/refresh')).toBe(true);
      expect(isExcludedAuthPath('/api/v1/auth/login')).toBe(true);
      const authCtx = makeHttpContext({ userId: 'u1', url: '/auth/refresh', body: {} });
      await firstValueFrom(
        await interceptor.intercept(authCtx.ctx as never, {
          handle: () => of({ accessToken: 'secret-jwt' }),
        }),
      );
      expect(createSpy).not.toHaveBeenCalled();

      // 2. Unauthenticated request (no req.user.id) -> NEVER falls back to 'anonymous'
      const anonCtx = makeHttpContext({ userId: undefined, url: '/api/v1/tasks' });
      await firstValueFrom(
        await interceptor.intercept(anonCtx.ctx as never, { handle: () => of({ ok: true }) }),
      );
      expect(createSpy).not.toHaveBeenCalled();
    });

    it('refuses to persist response bodies containing sensitive tokens or secrets', async () => {
      expect(containsSensitiveResponseData({ accessToken: 'abc' })).toBe(true);
      expect(containsSensitiveResponseData({ nested: { refreshToken: 'xyz' } })).toBe(true);
      expect(containsSensitiveResponseData({ id: 't1', title: 'Normal task' })).toBe(false);

      const updateSpy = vi.fn();
      const deleteSpy = vi.fn(async () => undefined);
      const prisma = {
        idempotencyKey: {
          create: vi.fn(async () => ({ id: 'ik-1' })),
          update: updateSpy,
          delete: deleteSpy,
        },
      } as never;
      const reflector = { getAllAndOverride: vi.fn(() => true) } as never;
      const interceptor = new IdempotencyInterceptor(prisma, reflector);

      const { ctx } = makeHttpContext({ userId: 'u1', url: '/api/v1/tasks' });
      const result = await firstValueFrom(
        await interceptor.intercept(ctx as never, {
          handle: () => of({ id: '1', accessToken: 'never-cache-me' }),
        }),
      );

      expect(result).toEqual({ id: '1', accessToken: 'never-cache-me' });
      expect(updateSpy).not.toHaveBeenCalled();
      expect(deleteSpy).toHaveBeenCalledWith({ where: { id: 'ik-1' } });
    });
  });

  describe('4.4 P1: Reliable BackgroundJobs & Outbox Fencing / Fail-Closed', () => {
    it('marks BackgroundJob as DEAD (fail-closed) when no handler is registered instead of COMPLETED', async () => {
      const updates: Array<{ where: unknown; data: Record<string, unknown> }> = [];
      const jobRow = {
        id: 'job-missing-1',
        type: 'UNKNOWN_JOB_TYPE',
        status: 'QUEUED',
        actorId: 'u-dir',
        payload: {},
        result: null,
        error: null,
        attempts: 0,
        maxAttempts: 3,
        traceId: null,
        nextAttemptAt: null,
        lockedBy: null,
        lockedUntil: null,
        createdAt: new Date(),
        startedAt: null,
        finishedAt: null,
        updatedAt: new Date(),
      };
      const prisma = {
        backgroundJob: {
          updateMany: vi.fn(async (args: { where: unknown; data: Record<string, unknown> }) => {
            updates.push(args);
            return { count: 1 };
          }),
          findMany: vi.fn(async () => [jobRow]),
        },
      } as never;
      const outbox = { publishInTx: vi.fn() } as never;

      const service = new BackgroundJobsService(prisma, outbox);
      const summary = await service.tick({ leaseMs: 30_000 });

      expect(summary.completed).toBe(0);
      expect(summary.deadLettered).toBe(1);
      const finalUpdate = updates[updates.length - 1];
      expect(finalUpdate.data.status).toBe('DEAD');
      expect(String(finalUpdate.data.error)).toContain('NO_HANDLER_REGISTERED:UNKNOWN_JOB_TYPE');
    });

    it('enforces fencing check on BackgroundJob completion when lease ownership is lost', async () => {
      let callCount = 0;
      const jobRow = {
        id: 'job-fenced-1',
        type: 'REPORT_EXPORT',
        status: 'QUEUED',
        actorId: 'u-dir',
        payload: {},
        result: null,
        error: null,
        attempts: 0,
        maxAttempts: 3,
        traceId: null,
        nextAttemptAt: null,
        lockedBy: null,
        lockedUntil: null,
        createdAt: new Date(),
        startedAt: null,
        finishedAt: null,
        updatedAt: new Date(),
      };
      const publishSpy = vi.fn();
      const prisma = {
        backgroundJob: {
          updateMany: vi.fn(async () => {
            callCount += 1;
            // Call 1 = reap, Call 2 = claim (count: 1)
            return { count: 1 };
          }),
          findMany: vi.fn(async () => [jobRow]),
        },
        $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
          fn({
            backgroundJob: {
              // Simulate lease stolen by another worker -> count: 0!
              updateMany: vi.fn(async () => ({ count: 0 })),
            },
          }),
        ),
      } as never;
      const outbox = { publishInTx: publishSpy } as never;

      const service = new BackgroundJobsService(prisma, outbox);
      service.registerHandler('REPORT_EXPORT', async () => ({ rows: 10 }));

      const summary = await service.tick({ leaseMs: 30_000 });
      expect(callCount).toBeGreaterThanOrEqual(2);
      expect(summary.completed).toBe(0);
      expect(publishSpy).not.toHaveBeenCalled();
    });

    it('passes deterministic business deduplication key to EventDispatcher consumers and fences finalization', async () => {
      let receivedIdemKey: string | null = null;
      const updateManyArgs: Array<{ where: Record<string, unknown>; data: Record<string, unknown> }> = [];
      const eventRow = {
        id: 'evt-100',
        eventType: 'TaskAssigned.v1',
        eventVersion: 1,
        aggregateType: 'Task',
        aggregateId: 'task-1',
        payload: { taskId: 'task-1' },
        metadata: { actorId: 'u1' },
        status: 'PENDING',
        attempts: 0,
        maxAttempts: 3,
        nextAttemptAt: null,
        lockedBy: null,
        lockedUntil: null,
        processedAt: null,
        lastError: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const prisma = {
        domainEvent: {
          updateMany: vi.fn(async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
            updateManyArgs.push(args);
            return { count: 1 };
          }),
          findMany: vi.fn(async () => [eventRow]),
        },
        domainEventDelivery: {
          findUnique: vi.fn(async () => null),
          upsert: vi.fn(async () => ({ id: 'del-1' })),
        },
      } as never;

      const consumer = {
        consumerName: 'notify-worker',
        supports: () => true,
        handle: vi.fn(async (env: { metadata: { idempotencyKey: string | null } }) => {
          receivedIdemKey = env.metadata.idempotencyKey;
        }),
      };

      const dispatcher = new OutboxEventDispatcher(prisma, [consumer as never]);

      const summary = await dispatcher.tick({ leaseMs: 30_000 });
      expect(summary.processed).toBe(1);
      expect(receivedIdemKey).toBe('evt-100:notify-worker');

      // Final updateMany must fence on lockedBy == leaseToken
      const finalUpdate = updateManyArgs[updateManyArgs.length - 1];
      expect(finalUpdate.data.status).toBe('PROCESSED');
      expect(typeof finalUpdate.where.lockedBy).toBe('string');
      expect(finalUpdate.where.status).toBe('PROCESSING');
    });
  });
});
