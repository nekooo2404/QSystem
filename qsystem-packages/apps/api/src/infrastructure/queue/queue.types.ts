import type { Prisma } from '@prisma/client';
import type { DomainEventEnvelope } from '@qsystem/domain-events';

export interface QueueLimits {
  batchSize: number;
  concurrency: number;
  leaseMs: number;
  reapGraceMs: number;
  baseBackoffMs: number;
  maxBackoffMs: number;
}

export const DEFAULT_QUEUE_LIMITS: QueueLimits = {
  batchSize: Math.max(1, Number(process.env.WORKER_BATCH_SIZE ?? 20)),
  concurrency: Math.max(1, Number(process.env.WORKER_CONCURRENCY ?? 5)),
  leaseMs: Math.max(5_000, Number(process.env.WORKER_LEASE_MS ?? 30_000)),
  reapGraceMs: Math.max(10_000, Number(process.env.WORKER_REAP_GRACE_MS ?? 60_000)),
  baseBackoffMs: Math.max(250, Number(process.env.WORKER_BACKOFF_BASE_MS ?? 2_000)),
  maxBackoffMs: Math.max(5_000, Number(process.env.WORKER_BACKOFF_MAX_MS ?? 300_000)),
};

/** Exponential backoff with bounded jitter to prevent retry thundering herds. */
export function computeBackoffMs(
  attempt: number,
  baseMs = DEFAULT_QUEUE_LIMITS.baseBackoffMs,
  maxMs = DEFAULT_QUEUE_LIMITS.maxBackoffMs,
  randomFn: () => number = Math.random,
): number {
  const exp = Math.min(maxMs, baseMs * Math.pow(2, Math.max(0, attempt - 1)));
  const jitter = Math.floor(exp * 0.2 * randomFn());
  return Math.min(maxMs, exp + jitter);
}

/** Run async work over items with a strict concurrency ceiling. */
export async function runWithConcurrency<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  const limit = Math.max(1, Math.min(concurrency, items.length || 1));
  let index = 0;
  const runners = Array.from({ length: limit }, async () => {
    while (true) {
      const current = index;
      index += 1;
      if (current >= items.length) return;
      await worker(items[current]);
    }
  });
  await Promise.all(runners);
}

/**
 * Contract for idempotent domain-event consumers (Notify, Audit, Search, Reporting).
 * Every consumer declares a stable `consumerName` and the event types it handles.
 */
export interface DomainEventConsumer {
  readonly consumerName: string;
  /**
   * When true, `OutboxEventDispatcher` executes `handle(event, tx)` and marks
   * `domain_event_deliveries` as `PROCESSED` inside a single PostgreSQL
   * transaction so internal DB side effects and inbox state commit atomically.
   */
  readonly transactional?: boolean;
  supports(eventType: string): boolean;
  handle(event: DomainEventEnvelope, tx?: Prisma.TransactionClient): Promise<void>;
}

/**
 * Queue driver abstraction: PostgreSQL Transactional Outbox is the default driver.
 * A Redis/BullMQ driver can implement this same interface when queue complexity grows,
 * without touching domain producers or consumer handlers.
 */
export interface QueueDriver {
  readonly driverName: 'postgres-outbox' | 'redis-bullmq';
  notifyNewEvent?(eventType: string, eventId: string): Promise<void>;
  notifyNewJob?(jobType: string, jobId: string): Promise<void>;
}
