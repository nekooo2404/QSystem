import { describe, expect, it, vi } from 'vitest';
import { WorkerRunner } from '../src/worker-runner';

describe('WorkerRunner', () => {
  it('runs outbox dispatcher, notification worker, and background jobs sequentially in each cycle', async () => {
    const order: string[] = [];
    const logs: string[] = [];

    const dispatcher = {
      tick: vi.fn(async () => {
        order.push('events');
        return { reaped: 0, picked: 2, processed: 2, retried: 0, deadLettered: 0 };
      }),
    };
    const notifyWorker = {
      tick: vi.fn(async () => {
        order.push('notify');
      }),
    };
    const jobs = {
      tick: vi.fn(async () => {
        order.push('jobs');
        return { reaped: 0, picked: 1, completed: 1, retried: 0, deadLettered: 0 };
      }),
    };

    const runner = new WorkerRunner(dispatcher, notifyWorker, jobs, {
      pollIntervalMs: 500,
      logger: (line) => logs.push(line),
    });

    const summary = await runner.runCycle();

    expect(order).toEqual(['events', 'notify', 'jobs']);
    expect(summary).toEqual({
      eventsProcessed: 2,
      eventsDead: 0,
      jobsCompleted: 1,
      jobsDead: 0,
    });
    expect(logs).toHaveLength(1);
    expect(JSON.parse(logs[0]).type).toBe('worker_cycle');
  });
});
