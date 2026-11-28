import { Inject, Injectable } from '@nestjs/common';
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

  private readonly supported = new Set([
    'TaskAssigned.v1',
    'WorkPackageAssigned.v1',
    'LeaveReviewed.v1',
  ]);

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  supports(eventType: string): boolean {
    return this.supported.has(eventType);
  }

  async handle(event: DomainEventEnvelope): Promise<void> {
    if (event.eventType === 'TaskAssigned.v1') {
      const payload = event.payload as unknown as TaskAssignedPayload;
      if (payload.assigneeId && payload.assigneeId !== payload.assignedById) {
        await this.prisma.notification.create({
          data: {
            channel: 'SOCKET',
            recipient: payload.assigneeEmail || payload.assigneeId,
            recipientId: payload.assigneeId,
            payload: {
              type: 'TASK_ASSIGNED',
              taskId: payload.taskId,
              taskCode: payload.taskCode,
              title: payload.title,
              eventId: event.eventId,
              traceId: event.metadata.traceId ?? null,
            },
            status: 'PENDING',
            tenantId: null,
          },
        });
      }
      if (
        payload.assignmentMode === 'TASK_TO_EMPLOYEE' &&
        payload.managerId &&
        payload.managerId !== payload.assigneeId &&
        payload.managerId !== payload.assignedById
      ) {
        await this.prisma.notification.create({
          data: {
            channel: 'SOCKET',
            recipient: payload.managerId,
            recipientId: payload.managerId,
            payload: {
              type: 'DIRECT_TASK_ASSIGNED',
              taskId: payload.taskId,
              taskCode: payload.taskCode,
              eventId: event.eventId,
            },
            status: 'PENDING',
            tenantId: null,
          },
        });
      }
      return;
    }

    if (event.eventType === 'WorkPackageAssigned.v1') {
      const payload = event.payload as unknown as WorkPackageAssignedPayload;
      await this.prisma.notification.create({
        data: {
          channel: 'SOCKET',
          recipient: payload.managerId,
          recipientId: payload.managerId,
          payload: {
            type: 'WORK_PACKAGE_ASSIGNED',
            workPackageId: payload.workPackageId,
            projectId: payload.projectId,
            eventId: event.eventId,
          },
          status: 'PENDING',
          tenantId: null,
        },
      });
      return;
    }

    if (event.eventType === 'LeaveReviewed.v1') {
      const payload = event.payload as unknown as LeaveReviewedPayload;
      await this.prisma.notification.create({
        data: {
          channel: 'SOCKET',
          recipient: payload.userId,
          recipientId: payload.userId,
          payload: {
            type: 'LEAVE_REVIEWED',
            leaveId: payload.leaveId,
            code: payload.code,
            status: payload.status,
            eventId: event.eventId,
          },
          status: 'PENDING',
          tenantId: null,
        },
      });
    }
  }
}
