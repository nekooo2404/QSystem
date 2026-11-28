import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  DOMAIN_EVENT_CONSUMERS,
  type DomainEventEnvelope,
  type TaskAssignedPayload,
  type TaskCreatedPayload,
  type TaskStatusChangedPayload,
} from '@qsystem/domain-events';
import { SearchService } from '../../../search/search.service';
import type { DomainEventConsumer } from '../queue.types';

/**
 * Search Worker consumer: keeps search projections in sync with domain events
 * asynchronously so API writes never block on search indexing.
 */
@Injectable()
export class SearchEventConsumer implements DomainEventConsumer {
  readonly consumerName = DOMAIN_EVENT_CONSUMERS.SEARCH;

  private readonly supported = new Set([
    'TaskCreated.v1',
    'TaskAssigned.v1',
    'TaskStatusChanged.v1',
  ]);

  constructor(@Optional() @Inject(SearchService) private readonly search?: SearchService) {}

  supports(eventType: string): boolean {
    return this.supported.has(eventType);
  }

  async handle(event: DomainEventEnvelope): Promise<void> {
    if (!this.search) return;
    const meiliEnabled =
      Boolean(process.env.MEILI_URL?.trim() || process.env.MEILI_HOST?.trim()) &&
      process.env.SEARCH_WORKER_SYNC_ENABLED === 'true';
    if (!meiliEnabled) return;

    if (
      event.eventType === 'TaskCreated.v1' ||
      event.eventType === 'TaskAssigned.v1' ||
      event.eventType === 'TaskStatusChanged.v1'
    ) {
      const payload = event.payload as unknown as Partial<
        TaskCreatedPayload & TaskAssignedPayload & TaskStatusChangedPayload
      >;
      if (!payload.taskId || !payload.title) return;
      await this.search.upsertDocuments([
        {
          id: `task:${payload.taskId}`,
          title: `${payload.taskCode ?? ''} ${payload.title}`.trim(),
          owner_id: payload.ownerId ?? payload.assignedById ?? payload.changedById ?? '',
          department_id: payload.departmentId ?? null,
        },
      ]);
    }
  }
}
