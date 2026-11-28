import { randomUUID } from 'node:crypto';
import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Notification } from '@prisma/client';
import {
  DEFAULT_QUEUE_LIMITS,
  computeBackoffMs,
  runWithConcurrency,
} from '../infrastructure/queue/queue.types';
import { PrismaService } from '../prisma/prisma.service';
import type {
  NotificationProvider,
  NotificationSendInput,
  NotificationSendResult,
} from './providers/notification-provider.interface';

/** Retry budget: a row is attempted at most 3 times, then dead-lettered. */
export const MAX_ATTEMPTS = 3;

/**
 * How long an out-of-budget PENDING row must sit untouched before the reaper
 * dead-letters it. Another instance may be delivering that row right now, so
 * only rows whose last write is older than this are provably abandoned.
 */
export const REAP_GRACE_MS = 60_000;
export const DELIVERY_LEASE_MS = 30_000;

/**
 * Poll-based PostgreSQL outbox worker with batch size limits, bounded
 * concurrency, lease locking, exponential backoff (`nextAttemptAt`), and DLQ.
 *
 * When deployed with the standalone `apps/worker` process, set
 * `API_EMBEDDED_WORKERS=false` (or `NOTIFY_WORKER_ENABLED=false`) on the API
 * process so only worker instances poll the outbox.
 */
@Injectable()
export class NotifyWorker implements OnModuleInit, OnModuleDestroy {
  /** In-process overlap guard for tick(). */
  private running = false;
  private readonly workerId = randomUUID();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    // Explicit tokens — esbuild (vitest) does not emit decorator metadata.
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject('NOTIFY_PROVIDERS') private readonly providers: NotificationProvider[],
  ) {}

  onModuleInit(): void {
    if (
      process.env.NODE_ENV === 'test' ||
      process.env.NOTIFY_WORKER_ENABLED === 'false' ||
      process.env.API_EMBEDDED_WORKERS === 'false'
    ) {
      return;
    }
    const interval = Math.max(1000, Number(process.env.NOTIFY_WORKER_INTERVAL_MS ?? 5000));
    this.timer = setInterval(() => void this.tick(), interval);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** One poll pass over eligible PENDING outbox rows. */
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.runPass();
    } finally {
      this.running = false;
    }
  }

  private backoffBaseMs(): number {
    if (process.env.NOTIFY_BACKOFF_BASE_MS !== undefined) {
      return Math.max(0, Number(process.env.NOTIFY_BACKOFF_BASE_MS));
    }
    // Preserve deterministic back-to-back tick() retries in test suites.
    return process.env.NODE_ENV === 'test' ? 0 : DEFAULT_QUEUE_LIMITS.baseBackoffMs;
  }

  /** The actual pass: reap zombies, then deliver eligible rows with bounded batch & concurrency. */
  private async runPass(): Promise<void> {
    const now = new Date();
    const batchSize = Math.max(1, Number(process.env.NOTIFY_WORKER_BATCH_SIZE ?? DEFAULT_QUEUE_LIMITS.batchSize));
    const concurrency = Math.max(1, Number(process.env.NOTIFY_WORKER_CONCURRENCY ?? DEFAULT_QUEUE_LIMITS.concurrency));

    await this.prisma.notification.updateMany({
      where: {
        status: 'PENDING',
        attempts: { gte: MAX_ATTEMPTS },
        updatedAt: { lt: new Date(Date.now() - REAP_GRACE_MS) },
        OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
      },
      data: { status: 'DEAD', lockedBy: null, lockedUntil: null },
    });

    const rows = await this.prisma.notification.findMany({
      where: {
        status: 'PENDING',
        attempts: { lt: MAX_ATTEMPTS },
        AND: [
          { OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
          { OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] },
        ],
      },
      orderBy: { createdAt: 'asc' },
      take: batchSize,
    });

    await runWithConcurrency(rows, concurrency, async (row) => {
      await this.processRow(row);
    });
  }

  /** Claim (attempts+1) → deliver → SENT or retry/DEAD bookkeeping. */
  private async processRow(row: Notification): Promise<void> {
    const now = new Date();
    const claimed = await this.prisma.notification.updateMany({
      where: {
        id: row.id,
        status: 'PENDING',
        attempts: row.attempts,
        AND: [
          { OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
          { OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] },
        ],
      },
      data: {
        attempts: { increment: 1 },
        lockedBy: this.workerId,
        lockedUntil: new Date(Date.now() + DELIVERY_LEASE_MS),
      },
    });
    if (claimed.count === 0) {
      return;
    }
    const attempts = row.attempts + 1;
    const input: NotificationSendInput = {
      id: row.id,
      recipient: row.recipient,
      recipientId: row.recipientId,
      payload: (row.payload ?? null) as Record<string, unknown> | null,
    };
    try {
      const outcome = (await this.deliver(row, input)) as NotificationSendResult | undefined;
      if (outcome?.note) {
        await this.prisma.notification.update({
          where: { id: row.id },
          data: {
            status: 'SENT',
            lockedBy: null,
            lockedUntil: null,
            nextAttemptAt: null,
            payload: { ...((row.payload ?? {}) as Record<string, unknown>), worker_note: outcome.note },
          },
        });
      } else {
        await this.prisma.notification.update({
          where: { id: row.id },
          data: { status: 'SENT', lockedBy: null, lockedUntil: null, nextAttemptAt: null },
        });
      }
    } catch (deliveryErr) {
      // eslint-disable-next-line no-console
      console.error(
        `qsystem: notification ${row.id} delivery failed (attempt ${attempts}/${MAX_ATTEMPTS}) on ${row.channel}`,
        deliveryErr,
      );
      const nextStatus = attempts >= MAX_ATTEMPTS ? 'DEAD' : 'PENDING';
      const baseMs = this.backoffBaseMs();
      const nextAttemptAt =
        nextStatus === 'PENDING' && baseMs > 0
          ? new Date(Date.now() + computeBackoffMs(attempts, baseMs))
          : null;
      try {
        await this.prisma.notification.update({
          where: { id: row.id },
          data: { status: nextStatus, lockedBy: null, lockedUntil: null, nextAttemptAt },
        });
      } catch (bookkeepingErr) {
        // eslint-disable-next-line no-console
        console.error(`qsystem: notification ${row.id} bookkeeping failed; left for the reaper`, bookkeepingErr);
      }
    }
  }

  /** Route to the provider for this row's channel. */
  private async deliver(
    row: Notification,
    input: NotificationSendInput,
  ): Promise<NotificationSendResult | undefined> {
    const provider = this.providers.find((p) => p.channel === row.channel);
    if (!provider) {
      throw new Error(`no provider for channel ${row.channel}`);
    }
    return (await provider.send(input)) as NotificationSendResult | undefined;
  }
}
