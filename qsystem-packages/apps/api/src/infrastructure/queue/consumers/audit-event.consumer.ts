import { Inject, Injectable } from '@nestjs/common';
import { DOMAIN_EVENT_CONSUMERS, type DomainEventEnvelope } from '@qsystem/domain-events';
import { AuditService } from '../../../common/audit.service';
import type { DomainEventConsumer } from '../queue.types';

/**
 * Audit Worker consumer: records supplementary asynchronous event history
 * (critical business audits are already persisted transactionally with the
 * business mutation; this worker captures secondary cross-module event trails).
 */
@Injectable()
export class AuditEventConsumer implements DomainEventConsumer {
  readonly consumerName = DOMAIN_EVENT_CONSUMERS.AUDIT;

  private readonly supported = new Set([
    'TaskAssigned.v1',
    'TaskStatusChanged.v1',
    'CrmDealStageChanged.v1',
    'LeaveReviewed.v1',
    'BackgroundJobCompleted.v1',
  ]);

  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  supports(eventType: string): boolean {
    return this.supported.has(eventType);
  }

  async handle(event: DomainEventEnvelope): Promise<void> {
    const actorId = event.metadata.actorId;
    if (!actorId) return;
    await this.audit.writeAudit({
      actorId,
      action: `EVENT:${event.eventType}`,
      entity: event.aggregateType,
      entityId: event.aggregateId,
      newData: {
        eventId: event.eventId,
        traceId: event.metadata.traceId ?? null,
        payload: event.payload,
      },
    });
  }
}
