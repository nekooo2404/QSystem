import { Inject, Injectable } from '@nestjs/common';
import { DOMAIN_EVENT_CONSUMERS, type DomainEventEnvelope } from '@qsystem/domain-events';
import { CacheService } from '../../cache/cache.service';
import type { DomainEventConsumer } from '../queue.types';

/**
 * Reporting Worker consumer: invalidates and updates reporting cache prefixes
 * whenever Task, CRM, or HRM domain events occur.
 */
@Injectable()
export class ReportingEventConsumer implements DomainEventConsumer {
  readonly consumerName = DOMAIN_EVENT_CONSUMERS.REPORTING;

  private readonly supported = new Set([
    'TaskCreated.v1',
    'TaskAssigned.v1',
    'TaskStatusChanged.v1',
    'CrmCustomerCreated.v1',
    'CrmDealStageChanged.v1',
    'LeaveRequested.v1',
    'LeaveReviewed.v1',
  ]);

  constructor(@Inject(CacheService) private readonly cache: CacheService) {}

  supports(eventType: string): boolean {
    return this.supported.has(eventType);
  }

  async handle(event: DomainEventEnvelope): Promise<void> {
    const prefix = `report:${event.metadata.tenantId}:`;
    if (event.eventType.startsWith('Task')) {
      await this.cache.delByPrefix(prefix + 'tasks:');
    } else if (event.eventType.startsWith('Crm')) {
      await this.cache.delByPrefix(prefix + 'crm:');
    } else if (event.eventType.startsWith('Leave')) {
      await this.cache.delByPrefix(prefix + 'hrm:');
    }
    await this.cache.delByPrefix(prefix + 'executive:');
  }
}
