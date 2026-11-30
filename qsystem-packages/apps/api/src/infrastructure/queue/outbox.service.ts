import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { DomainEventEnvelope, KnownDomainEventType, DomainEventPayloadMap } from '@qsystem/domain-events';
import { buildDomainEvent } from '@qsystem/domain-events';
import type { QueueMetricsDto } from '@qsystem/contracts';
import { PrismaService, currentViewer, DEFAULT_TENANT_ID } from '../../prisma/prisma.service';
import { getTraceContext } from '../observability/trace-context';
import type { QueueDriver } from './queue.types';

export const QUEUE_DRIVER_TOKEN = 'QUEUE_DRIVER';

/**
 * Transactional Outbox publisher.
 *
 * Writes `domain_events` inside the caller's Prisma transaction (`publishInTx`)
 * so domain state changes and event publication commit or roll back together.
 */
@Injectable()
export class OutboxService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Optional() @Inject(QUEUE_DRIVER_TOKEN) private readonly driver?: QueueDriver,
  ) {}

  private enrichMetadata(
    actorId?: string | null,
    extra?: Record<string, unknown>,
  ): Record<string, unknown> {
    const trace = getTraceContext();
    return {
      actorId: actorId ?? null,
      traceId: trace?.traceId ?? null,
      spanId: trace?.spanId ?? null,
      requestId: trace?.requestId ?? null,
      source: 'qsystem-api',
      ...(extra ?? {}),
    };
  }

  async publishInTx<K extends KnownDomainEventType>(
    tx: Pick<Prisma.TransactionClient, 'domainEvent'>,
    eventType: K,
    input: {
      aggregateType: string;
      aggregateId: string;
      payload: DomainEventPayloadMap[K];
      actorId?: string | null;
      maxAttempts?: number;
    },
  ): Promise<DomainEventEnvelope<K, DomainEventPayloadMap[K]>> {
    const trace = getTraceContext();
    const event = buildDomainEvent(eventType, {
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      payload: input.payload,
      metadata: {
        tenantId: currentViewer()?.tenantId ?? DEFAULT_TENANT_ID,
        actorId: input.actorId ?? null,
        traceId: trace?.traceId ?? null,
        spanId: trace?.spanId ?? null,
        requestId: trace?.requestId ?? null,
        source: 'qsystem-api',
      },
    });
    await tx.domainEvent.create({
      data: {
        id: event.eventId,
        eventType: event.eventType,
        eventVersion: event.eventVersion,
        aggregateType: event.aggregateType,
        aggregateId: event.aggregateId,
        payload: event.payload as Prisma.InputJsonValue,
        metadata: event.metadata as Prisma.InputJsonValue,
        tenantId: event.metadata.tenantId,
        status: 'PENDING',
        maxAttempts: input.maxAttempts ?? 5,
      },
    });
    return event;
  }

  async publish<K extends KnownDomainEventType>(
    eventType: K,
    input: {
      aggregateType: string;
      aggregateId: string;
      payload: DomainEventPayloadMap[K];
      actorId?: string | null;
      maxAttempts?: number;
    },
  ): Promise<DomainEventEnvelope<K, DomainEventPayloadMap[K]>> {
    const event = await this.publishInTx(this.prisma, eventType, input);
    await this.driver?.notifyNewEvent?.(event.eventType, event.eventId).catch(() => undefined);
    return event;
  }

  async getQueueMetrics(): Promise<QueueMetricsDto> {
    const [
      evPending,
      evProcessing,
      evProcessed,
      evDead,
      notifPending,
      notifSent,
      notifDead,
      jobQueued,
      jobRunning,
      jobCompleted,
      jobFailed,
      jobDead,
    ] = await Promise.all([
      this.prisma.domainEvent.count({ where: { status: 'PENDING' } }),
      this.prisma.domainEvent.count({ where: { status: 'PROCESSING' } }),
      this.prisma.domainEvent.count({ where: { status: 'PROCESSED' } }),
      this.prisma.domainEvent.count({ where: { status: 'DEAD' } }),
      this.prisma.notification.count({ where: { status: 'PENDING' } }),
      this.prisma.notification.count({ where: { status: 'SENT' } }),
      this.prisma.notification.count({ where: { status: 'DEAD' } }),
      this.prisma.backgroundJob.count({ where: { status: 'QUEUED' } }),
      this.prisma.backgroundJob.count({ where: { status: 'RUNNING' } }),
      this.prisma.backgroundJob.count({ where: { status: 'COMPLETED' } }),
      this.prisma.backgroundJob.count({ where: { status: 'FAILED' } }),
      this.prisma.backgroundJob.count({ where: { status: 'DEAD' } }),
    ]);

    return {
      domainEvents: {
        pending: evPending,
        processing: evProcessing,
        processed: evProcessed,
        dead: evDead,
      },
      notifications: {
        pending: notifPending,
        sent: notifSent,
        dead: notifDead,
      },
      backgroundJobs: {
        queued: jobQueued,
        running: jobRunning,
        completed: jobCompleted,
        failed: jobFailed,
        dead: jobDead,
      },
    };
  }
}
