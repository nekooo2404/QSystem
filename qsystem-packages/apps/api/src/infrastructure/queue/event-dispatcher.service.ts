import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { DomainEvent } from '@prisma/client';
import type { DomainEventEnvelope, DomainEventMetadata } from '@qsystem/domain-events';
import { PrismaService } from '../../prisma/prisma.service';
import { runWithTraceContext } from '../observability/trace-context';
import {
  DEFAULT_QUEUE_LIMITS,
  computeBackoffMs,
  runWithConcurrency,
  type DomainEventConsumer,
  type QueueLimits,
} from './queue.types';

export const DOMAIN_EVENT_CONSUMERS_TOKEN = 'DOMAIN_EVENT_CONSUMERS';

export interface OutboxTickSummary {
  reaped: number;
  picked: number;
  processed: number;
  retried: number;
  deadLettered: number;
}

/**
 * PostgreSQL Transactional Outbox Event Dispatcher.
 *
 * Guarantees:
 * - Batch size ceiling (`batchSize`) and bounded worker concurrency (`concurrency`).
 * - Lease-based optimistic claiming (`lockedBy` + `lockedUntil`) safe across multiple
 *   worker instances scaling horizontally.
 * - Exponential backoff with jitter (`nextAttemptAt`) and Dead-Letter Queue (`DEAD`).
 * - Idempotent consumer execution via `domain_event_deliveries(event_id, consumer_name)`:
 *   even if an event is redelivered after a partial failure, consumers that already
 *   succeeded are skipped cleanly.
 */
@Injectable()
export class OutboxEventDispatcher {
  private running = false;
  private readonly workerId = `evt-${randomUUID()}`;
  private readonly limits: QueueLimits;
  private readonly dynamicConsumers: DomainEventConsumer[] = [];

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Optional()
    @Inject(DOMAIN_EVENT_CONSUMERS_TOKEN)
    private readonly injectedConsumers: DomainEventConsumer[] = [],
  ) {
    this.limits = { ...DEFAULT_QUEUE_LIMITS };
  }

  registerConsumer(consumer: DomainEventConsumer): void {
    if (!this.dynamicConsumers.some((c) => c.consumerName === consumer.consumerName)) {
      this.dynamicConsumers.push(consumer);
    }
  }

  getConsumers(): DomainEventConsumer[] {
    const map = new Map<string, DomainEventConsumer>();
    for (const c of this.injectedConsumers ?? []) map.set(c.consumerName, c);
    for (const c of this.dynamicConsumers) map.set(c.consumerName, c);
    return Array.from(map.values());
  }

  async tick(overrides?: Partial<QueueLimits>): Promise<OutboxTickSummary> {
    if (this.running) {
      return { reaped: 0, picked: 0, processed: 0, retried: 0, deadLettered: 0 };
    }
    this.running = true;
    const cfg: QueueLimits = { ...this.limits, ...(overrides ?? {}) };
    try {
      return await this.runPass(cfg);
    } finally {
      this.running = false;
    }
  }

  private async runPass(cfg: QueueLimits): Promise<OutboxTickSummary> {
    const now = new Date();
    // Reap expired leases / abandoned retries that exhausted maxAttempts
    const reapedRes = await this.prisma.domainEvent.updateMany({
      where: {
        status: { in: ['PENDING', 'PROCESSING'] },
        updatedAt: { lt: new Date(now.getTime() - cfg.reapGraceMs) },
        OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
        attempts: { gte: 5 },
      },
      data: {
        status: 'DEAD',
        lockedBy: null,
        lockedUntil: null,
        lastError: 'Reaped after exhausting retry budget',
      },
    });

    // Release expired leases that still have retries remaining
    await this.prisma.domainEvent.updateMany({
      where: {
        status: 'PROCESSING',
        lockedUntil: { lt: now },
      },
      data: {
        status: 'PENDING',
        lockedBy: null,
        lockedUntil: null,
      },
    });

    const rows = await this.prisma.domainEvent.findMany({
      where: {
        status: 'PENDING',
        AND: [
          { OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] },
          { OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
        ],
      },
      orderBy: { createdAt: 'asc' },
      take: cfg.batchSize,
    });

    let processed = 0;
    let retried = 0;
    let deadLettered = 0;

    await runWithConcurrency(rows, cfg.concurrency, async (row) => {
      const outcome = await this.processRow(row, cfg);
      if (outcome === 'processed') processed += 1;
      else if (outcome === 'retried') retried += 1;
      else if (outcome === 'dead') deadLettered += 1;
    });

    return {
      reaped: reapedRes.count,
      picked: rows.length,
      processed,
      retried,
      deadLettered,
    };
  }

  private async processRow(
    row: DomainEvent,
    cfg: QueueLimits,
  ): Promise<'skipped' | 'processed' | 'retried' | 'dead'> {
    if (row.attempts >= row.maxAttempts) {
      await this.prisma.domainEvent.updateMany({
        where: { id: row.id, status: 'PENDING' },
        data: { status: 'DEAD', lockedBy: null, lockedUntil: null },
      });
      return 'dead';
    }

    const now = new Date();
    // Per-claim fencing token prevents a stalled worker whose lease expired from overwriting a newer owner
    const leaseToken = `${this.workerId}:${randomUUID().slice(0, 8)}`;
    const claimed = await this.prisma.domainEvent.updateMany({
      where: {
        id: row.id,
        status: 'PENDING',
        attempts: row.attempts,
        OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
      },
      data: {
        status: 'PROCESSING',
        attempts: { increment: 1 },
        lockedBy: leaseToken,
        lockedUntil: new Date(now.getTime() + cfg.leaseMs),
      },
    });
    if (claimed.count === 0) return 'skipped';

    let leaseLost = false;
    const heartbeatIntervalMs = Math.max(1_000, Math.floor(cfg.leaseMs / 3));
    const heartbeatTimer = setInterval(() => {
      void this.prisma.domainEvent
        .updateMany({
          where: { id: row.id, status: 'PROCESSING', lockedBy: leaseToken },
          data: { lockedUntil: new Date(Date.now() + cfg.leaseMs) },
        })
        .then((res) => {
          if (res.count === 0) leaseLost = true;
        })
        .catch(() => undefined);
    }, heartbeatIntervalMs);
    heartbeatTimer.unref?.();

    const nextAttemptNumber = row.attempts + 1;
    const rawMeta = (row.metadata && typeof row.metadata === 'object'
      ? row.metadata
      : {}) as Partial<DomainEventMetadata>;
    const envelope: DomainEventEnvelope = {
      eventId: row.id,
      eventType: row.eventType,
      eventVersion: row.eventVersion,
      aggregateType: row.aggregateType,
      aggregateId: row.aggregateId,
      occurredAt: row.createdAt.toISOString(),
      metadata: {
        tenantId: rawMeta.tenantId ?? 'qsystem-default',
        actorId: rawMeta.actorId ?? null,
        traceId: rawMeta.traceId ?? null,
        spanId: rawMeta.spanId ?? null,
        requestId: rawMeta.requestId ?? null,
        idempotencyKey: rawMeta.idempotencyKey ?? null,
        source: rawMeta.source ?? 'qsystem-api',
      },
      payload: (row.payload && typeof row.payload === 'object'
        ? row.payload
        : {}) as Record<string, unknown>,
    };

    const matchingConsumers = this.getConsumers().filter((c) => c.supports(envelope.eventType));
    const failures: string[] = [];

    const executeAll = async () => {
      for (const consumer of matchingConsumers) {
        if (leaseLost) {
          failures.push(`${consumer.consumerName}: LEASE_LOST`);
          break;
        }
        const existingDelivery = await this.prisma.domainEventDelivery.findUnique({
          where: {
            eventId_consumerName: {
              eventId: row.id,
              consumerName: consumer.consumerName,
            },
          },
          select: { id: true, status: true },
        });
        if (existingDelivery?.status === 'PROCESSED') {
          continue; // Idempotent skip on redelivery
        }
        // Stable business deduplication key per (eventId, consumerName)
        const consumerEnvelope: DomainEventEnvelope = {
          ...envelope,
          metadata: {
            ...envelope.metadata,
            idempotencyKey:
              envelope.metadata.idempotencyKey ?? `${row.id}:${consumer.consumerName}`,
          },
        };
        try {
          if (consumer.transactional && typeof this.prisma.$transaction === 'function') {
            await this.prisma.$transaction(async (tx) => {
              const insideExisting = await tx.domainEventDelivery.findUnique({
                where: {
                  eventId_consumerName: {
                    eventId: row.id,
                    consumerName: consumer.consumerName,
                  },
                },
                select: { status: true },
              });
              if (insideExisting?.status === 'PROCESSED') {
                return;
              }
              await consumer.handle(consumerEnvelope, tx);
              await tx.domainEventDelivery.upsert({
                where: {
                  eventId_consumerName: {
                    eventId: row.id,
                    consumerName: consumer.consumerName,
                  },
                },
                create: {
                  eventId: row.id,
                  consumerName: consumer.consumerName,
                  status: 'PROCESSED',
                  error: null,
                },
                update: {
                  status: 'PROCESSED',
                  error: null,
                  processedAt: new Date(),
                },
              });
            });
          } else {
            await consumer.handle(consumerEnvelope);
            await this.prisma.domainEventDelivery.upsert({
              where: {
                eventId_consumerName: {
                  eventId: row.id,
                  consumerName: consumer.consumerName,
                },
              },
              create: {
                eventId: row.id,
                consumerName: consumer.consumerName,
                status: 'PROCESSED',
                error: null,
              },
              update: {
                status: 'PROCESSED',
                error: null,
                processedAt: new Date(),
              },
            });
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          failures.push(`${consumer.consumerName}: ${message}`);
        }
      }
    };

    try {
      if (envelope.metadata.traceId) {
        await runWithTraceContext(
          {
            requestId: envelope.metadata.requestId ?? row.id,
            traceId: envelope.metadata.traceId,
            spanId: randomUUID().replace(/-/g, '').slice(0, 16),
            parentSpanId: envelope.metadata.spanId ?? null,
            sampled: true,
          },
          executeAll,
        );
      } else {
        await executeAll();
      }
    } finally {
      clearInterval(heartbeatTimer);
    }

    if (leaseLost) {
      return 'skipped';
    }

    if (failures.length === 0) {
      const finalized = await this.prisma.domainEvent.updateMany({
        where: { id: row.id, status: 'PROCESSING', lockedBy: leaseToken },
        data: {
          status: 'PROCESSED',
          processedAt: new Date(),
          lockedBy: null,
          lockedUntil: null,
          lastError: null,
        },
      });
      return finalized.count > 0 ? 'processed' : 'skipped';
    }

    const errorText = failures.join(' | ').slice(0, 2000);
    const exhausted = nextAttemptNumber >= row.maxAttempts;
    const backoffMs = computeBackoffMs(nextAttemptNumber, cfg.baseBackoffMs, cfg.maxBackoffMs);
    await this.prisma.domainEvent.updateMany({
      where: { id: row.id, status: 'PROCESSING', lockedBy: leaseToken },
      data: {
        status: exhausted ? 'DEAD' : 'PENDING',
        nextAttemptAt: exhausted ? null : new Date(Date.now() + backoffMs),
        lockedBy: null,
        lockedUntil: null,
        lastError: errorText,
      },
    });
    return exhausted ? 'dead' : 'retried';
  }
}
