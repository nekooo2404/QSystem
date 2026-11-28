import { describe, expect, it } from 'vitest';
import {
  DOMAIN_EVENT_CONSUMERS,
  buildDomainEvent,
  parseDomainEvent,
} from '../src/index';

describe('@qsystem/domain-events', () => {
  it('builds and parses TaskAssigned.v1 with version metadata', () => {
    const evt = buildDomainEvent('TaskAssigned.v1', {
      aggregateType: 'Task',
      aggregateId: 'task-1',
      payload: {
        taskId: 'task-1',
        taskCode: 'CV-1001',
        title: 'Finalize Q4 plan',
        assigneeId: 'user-2',
        assigneeEmail: 'user2@qsystem.local',
        assignedById: 'user-1',
        isReassignment: false,
      },
      metadata: {
        actorId: 'user-1',
        traceId: '0123456789abcdef0123456789abcdef',
        requestId: 'req-1',
      },
    });

    expect(evt.eventType).toBe('TaskAssigned.v1');
    expect(evt.eventVersion).toBe(1);
    expect(evt.metadata.traceId).toBe('0123456789abcdef0123456789abcdef');

    const parsed = parseDomainEvent(evt);
    expect(parsed.aggregateId).toBe('task-1');
    expect(DOMAIN_EVENT_CONSUMERS.NOTIFY).toBe('notify-worker');
    expect(DOMAIN_EVENT_CONSUMERS.AUDIT).toBe('audit-worker');
    expect(DOMAIN_EVENT_CONSUMERS.SEARCH).toBe('search-worker');
    expect(DOMAIN_EVENT_CONSUMERS.REPORTING).toBe('reporting-worker');
  });

  it('rejects invalid payload for known domain event types', () => {
    expect(() =>
      buildDomainEvent('TaskAssigned.v1', {
        aggregateType: 'Task',
        aggregateId: 'task-1',
        payload: {
          taskId: '',
          taskCode: 'CV-1',
          title: 'x',
          assigneeId: 'u2',
          assignedById: 'u1',
          isReassignment: false,
        },
      }),
    ).toThrow();
  });
});
