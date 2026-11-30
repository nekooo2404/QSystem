import { describe, expect, it, vi } from 'vitest';
import { firstValueFrom, from, of } from 'rxjs';
import {
  IdempotencyInterceptor,
  completeIdempotencyInTx,
  hashIdempotentPayload,
  type IdempotencyClaimStore,
} from '../src/infrastructure/http/idempotency.interceptor';
import { NotifyEventConsumer } from '../src/infrastructure/queue/consumers/notify-event.consumer';
import { OutboxEventDispatcher } from '../src/infrastructure/queue/event-dispatcher.service';
import { DOMAIN_EVENT_CONSUMERS } from '@qsystem/domain-events';

describe('enterprise hardening v2', () => {
  it('uses a fenced atomic claim when an expired idempotency lease is retried', async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const store: IdempotencyClaimStore = {
      idempotencyKey: {
        create: vi.fn(async () => {
          throw Object.assign(new Error('duplicate'), { code: 'P2002' });
        }),
        findUnique: vi.fn(async () => ({
          id: 'idem-1',
          requestHash: hashIdempotentPayload({ title: 'Test' }),
          state: 'IN_PROGRESS',
          expiresAt: new Date(Date.now() - 1000),
          claimUntil: new Date(Date.now() - 1000),
          claimToken: 'old-token',
        })),
        updateMany,
      },
    } as never;
    const interceptor = new IdempotencyInterceptor(
      store as never,
      { getAllAndOverride: vi.fn(() => true) } as never,
    );
    const req = {
      method: 'POST',
      originalUrl: '/api/v1/tasks',
      url: '/api/v1/tasks',
      user: { id: 'u1' },
      headers: { 'idempotency-key': 'retry-key' },
      body: { title: 'Test' },
    };
    const ctx = {
      getType: () => 'http',
      getHandler: () => function handler() {},
      getClass: () => class Controller {},
      switchToHttp: () => ({
        getRequest: () => req,
        getResponse: () => ({ statusCode: 201, setHeader: vi.fn(), status: vi.fn() }),
      }),
    };

    await firstValueFrom(
      await interceptor.intercept(ctx as never, { handle: () => of({ id: 'task-1' }) }),
    );

    expect(updateMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'idem-1',
          OR: expect.arrayContaining([
            expect.objectContaining({
              state: 'IN_PROGRESS',
              OR: expect.arrayContaining([
                { claimUntil: expect.objectContaining({ lte: expect.any(Date) }) },
              ]),
            }),
          ]),
        }),
        data: expect.objectContaining({
          claimToken: expect.any(String),
          claimUntil: expect.any(Date),
        }),
      }),
    );
  });

  it('commits idempotency completion inside the business transaction and skips duplicate post-handler finalization', async () => {
    const outerUpdateMany = vi.fn(async () => ({ count: 1 }));
    const txUpdateMany = vi.fn(async () => ({ count: 1 }));
    const store: IdempotencyClaimStore = {
      idempotencyKey: {
        create: vi.fn(async () => ({ id: 'idem-tx-1' })),
        findUnique: vi.fn(),
        updateMany: outerUpdateMany,
        update: vi.fn(),
        delete: vi.fn(),
      },
    };
    const interceptor = new IdempotencyInterceptor(
      store as never,
      { getAllAndOverride: vi.fn(() => true) } as never,
    );
    const req = {
      method: 'POST',
      originalUrl: '/api/v1/hrm/payroll/generate',
      url: '/api/v1/hrm/payroll/generate',
      user: { id: 'u-dir' },
      headers: { 'idempotency-key': 'payroll-2026-11' },
      body: { month: '2026-11' },
    };
    const ctx = {
      getType: () => 'http',
      getHandler: () => function handler() {},
      getClass: () => class Controller {},
      switchToHttp: () => ({
        getRequest: () => req,
        getResponse: () => ({ statusCode: 201, setHeader: vi.fn(), status: vi.fn() }),
      }),
    };

    const result = await firstValueFrom(
      await interceptor.intercept(ctx as never, {
        handle: () =>
          from(
            (async () => {
              const payload = { month: '2026-11', period: { id: 'p-1' } };
              const committed = await completeIdempotencyInTx(
                { idempotencyKey: { updateMany: txUpdateMany } },
                payload,
                201,
              );
              expect(committed).toBe(true);
              return payload;
            })(),
          ),
      }),
    );

    expect(result).toEqual({ month: '2026-11', period: { id: 'p-1' } });
    expect(txUpdateMany).toHaveBeenCalledTimes(1);
    expect(outerUpdateMany).not.toHaveBeenCalled();
  });

  it('writes notification effects with a stable event/recipient/type deduplication key inside one transaction with delivery inbox', async () => {
    const txNotificationUpsert = vi.fn(async () => ({ id: 'notification-1' }));
    const txDeliveryFindUnique = vi.fn(async () => null);
    const txDeliveryUpsert = vi.fn(async () => ({ id: 'del-1' }));
    const prismaMock = {
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          notification: { upsert: txNotificationUpsert },
          domainEventDelivery: {
            findUnique: txDeliveryFindUnique,
            upsert: txDeliveryUpsert,
          },
        }),
      ),
      domainEvent: {
        updateMany: vi.fn(async () => ({ count: 1 })),
        findMany: vi.fn(async () => [
          {
            id: 'event-tx-1',
            eventType: 'TaskAssigned.v1',
            eventVersion: 1,
            aggregateType: 'Task',
            aggregateId: 'task-1',
            attempts: 0,
            maxAttempts: 5,
            createdAt: new Date(),
            metadata: { tenantId: 'qsystem-default', actorId: 'manager-1' },
            payload: {
              taskId: 'task-1',
              taskCode: 'QT-1',
              title: 'Task',
              assigneeId: 'employee-1',
              assigneeEmail: 'employee@example.com',
              assignedById: 'manager-1',
              assignmentMode: 'TASK_TO_EMPLOYEE',
              managerId: null,
            },
          },
        ]),
      },
      domainEventDelivery: {
        findUnique: vi.fn(async () => null),
        upsert: vi.fn(),
      },
    };

    const consumer = new NotifyEventConsumer(prismaMock as never);
    expect(consumer.transactional).toBe(true);
    const dispatcher = new OutboxEventDispatcher(prismaMock as never, [consumer]);
    const summary = await dispatcher.tick();

    expect(summary.processed).toBe(1);
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(txNotificationUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          notifications_event_recipient_type_key: {
            eventId: 'event-tx-1',
            recipientId: 'employee-1',
            notificationType: 'TASK_ASSIGNED',
          },
        },
      }),
    );
    expect(txDeliveryUpsert).toHaveBeenCalledTimes(1);
    expect(prismaMock.domainEventDelivery.upsert).not.toHaveBeenCalled();
  });

  it('keeps domain consumer name stable for deduplication', () => {
    expect(DOMAIN_EVENT_CONSUMERS.NOTIFY).toBe('notify-worker');
  });
});
