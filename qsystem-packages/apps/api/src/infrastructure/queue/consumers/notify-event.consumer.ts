import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  DOMAIN_EVENT_CONSUMERS,
  type DomainEventEnvelope,
  type LeaveReviewedPayload,
  type TaskAssignedPayload,
  type WorkPackageAssignedPayload,
} from '@qsystem/domain-events';
import { PrismaService } from '../../../prisma/prisma.service';
import type { DomainEventConsumer } from '../queue.types';

/**
 * Notify Worker consumer: reacts to domain events by writing durable rows into
 * the notification outbox (`notifications`), keeping domain services decoupled
 * from notification delivery details.
 */
@Injectable()
export class NotifyEventConsumer implements DomainEventConsumer {
  readonly consumerName = DOMAIN_EVENT_CONSUMERS.NOTIFY;
  readonly transactional = true;

  private readonly supported = new Set([
    'TaskAssigned.v1',
    'WorkPackageAssigned.v1',
    'LeaveReviewed.v1',
  ]);

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  supports(eventType: string): boolean {
    return this.supported.has(eventType);
  }

  private async upsertNotification(
    input: {
      eventId: string;
      tenantId: string;
      recipientId: string;
      recipient: string;
      notificationType: string;
      payload: Record<string, unknown>;
    },
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    // The unique business key makes the effect safe to replay even when the
    // worker crashes after this write and before DomainEventDelivery is marked
    // PROCESSED. When invoked with `tx`, this write commits atomically with
    // `domain_event_deliveries` in a single PostgreSQL transaction.
    const db = tx ?? this.prisma;
    await db.notification.upsert({
      where: {
        notifications_event_recipient_type_key: {
          eventId: input.eventId,
          recipientId: input.recipientId,
          notificationType: input.notificationType,
        },
      },
      create: {
        channel: 'SOCKET',
        recipient: input.recipient,
        recipientId: input.recipientId,
        eventId: input.eventId,
        notificationType: input.notificationType,
        payload: input.payload as Prisma.InputJsonValue,
        status: 'PENDING',
        tenantId: input.tenantId,
      },
      update: {},
    });
  }

  async handle(event: DomainEventEnvelope, tx?: Prisma.TransactionClient): Promise<void> {
    if (event.eventType === 'TaskAssigned.v1') {
      const payload = event.payload as unknown as TaskAssignedPayload;
      if (payload.assigneeId && payload.assigneeId !== payload.assignedById) {
        await this.upsertNotification(
          {
            eventId: event.eventId,
            tenantId: event.metadata.tenantId ?? 'qsystem-default',
            recipientId: payload.assigneeId,
            recipient: payload.assigneeEmail || payload.assigneeId,
            notificationType: 'TASK_ASSIGNED',
            payload: {
              type: 'TASK_ASSIGNED',
              taskId: payload.taskId,
              taskCode: payload.taskCode,
              title: payload.title,
              eventId: event.eventId,
              traceId: event.metadata.traceId ?? null,
            },
          },
          tx,
        );
      }
      if (
        payload.assignmentMode === 'TASK_TO_EMPLOYEE' &&
        payload.managerId &&
        payload.managerId !== payload.assigneeId &&
        payload.managerId !== payload.assignedById
      ) {
        await this.upsertNotification(
          {
            eventId: event.eventId,
            tenantId: event.metadata.tenantId ?? 'qsystem-default',
            recipientId: payload.managerId,
            recipient: payload.managerId,
            notificationType: 'DIRECT_TASK_ASSIGNED',
            payload: {
              type: 'DIRECT_TASK_ASSIGNED',
              taskId: payload.taskId,
              taskCode: payload.taskCode,
              eventId: event.eventId,
            },
          },
          tx,
        );
      }
      return;
    }

    if (event.eventType === 'WorkPackageAssigned.v1') {
      const payload = event.payload as unknown as WorkPackageAssignedPayload;
      await this.upsertNotification(
        {
          eventId: event.eventId,
          tenantId: event.metadata.tenantId ?? 'qsystem-default',
          recipientId: payload.managerId,
          recipient: payload.managerId,
          notificationType: 'WORK_PACKAGE_ASSIGNED',
          payload: {
            type: 'WORK_PACKAGE_ASSIGNED',
            workPackageId: payload.workPackageId,
            projectId: payload.projectId,
            eventId: event.eventId,
          },
        },
        tx,
      );
      return;
    }

    if (event.eventType === 'LeaveReviewed.v1') {
      const payload = event.payload as unknown as LeaveReviewedPayload;
      await this.upsertNotification(
        {
          eventId: event.eventId,
          tenantId: event.metadata.tenantId ?? 'qsystem-default',
          recipientId: payload.userId,
          recipient: payload.userId,
          notificationType: 'LEAVE_REVIEWED',
          payload: {
            type: 'LEAVE_REVIEWED',
            leaveId: payload.leaveId,
            code: payload.code,
            status: payload.status,
            eventId: event.eventId,
          },
        },
        tx,
      );
    }
  }
}
