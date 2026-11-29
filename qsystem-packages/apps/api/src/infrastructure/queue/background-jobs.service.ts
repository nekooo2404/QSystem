import { randomUUID } from 'node:crypto';
import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Prisma, type BackgroundJob } from '@prisma/client';
import {
  CreateBackgroundJobSchema,
  type BackgroundJobDto,
  type BackgroundJobType,
  type CreateBackgroundJobInput,
} from '@qsystem/contracts';
import { PrismaService, type ScopeViewer } from '../../prisma/prisma.service';
import { buildCursorPage, parseCursorOrThrow } from '../http/pagination.util';
import { getTraceContext } from '../observability/trace-context';
import { OutboxService } from './outbox.service';
import {
  DEFAULT_QUEUE_LIMITS,
  computeBackoffMs,
  runWithConcurrency,
  type QueueLimits,
} from './queue.types';

export type BackgroundJobHandler = (
  job: BackgroundJob,
) => Promise<Record<string, unknown>>;

export interface JobTickSummary {
  reaped: number;
  picked: number;
  completed: number;
  retried: number;
  deadLettered: number;
}

function serializeJob(row: BackgroundJob): BackgroundJobDto {
  return {
    id: row.id,
    type: row.type as BackgroundJobType,
    status: row.status,
    actorId: row.actorId,
    payload: (row.payload ?? null) as Record<string, unknown> | null,
    result: (row.result ?? null) as Record<string, unknown> | null,
    error: row.error ?? null,
    attempts: row.attempts,
    maxAttempts: row.maxAttempts,
    traceId: row.traceId ?? null,
    createdAt: row.createdAt.toISOString(),
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Durable async job service for long-running work (`/api/v1/jobs`, `/api/v1/jobs/:id`).
 * Keeps HTTP requests fast (`202 Accepted`) while workers process heavy tasks
 * (report exports, recurring task sweeps, search reindexing, payroll calculation)
 * with lease locking, batch/concurrency limits, exponential backoff, and DLQ.
 */
@Injectable()
export class BackgroundJobsService {
  private readonly handlers = new Map<string, BackgroundJobHandler>();
  private readonly workerId = `job-${randomUUID()}`;
  private running = false;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  registerHandler(type: BackgroundJobType | string, handler: BackgroundJobHandler): void {
    this.handlers.set(type, handler);
  }

  async enqueue(viewer: ScopeViewer, raw: unknown): Promise<{ ok: true; job: BackgroundJobDto }> {
    const parsed = CreateBackgroundJobSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid background job payload', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    const input: CreateBackgroundJobInput = parsed.data;
    if (
      (input.type === 'SEARCH_REINDEX' || input.type === 'PAYROLL_CALCULATE') &&
      viewer.role !== 'DIRECTOR'
    ) {
      throw new HttpException(
        { code: 'FORBIDDEN', message: `Only DIRECTOR may enqueue ${input.type} jobs` },
        HttpStatus.FORBIDDEN,
      );
    }
    if (input.type === 'RECURRING_TASKS_SWEEP' && viewer.role === 'EMPLOYEE') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only DIRECTOR or MANAGER may run recurring task sweeps' },
        HttpStatus.FORBIDDEN,
      );
    }

    const trace = getTraceContext();
    const dedupKey = input.dedupKey?.trim();
    const job = await this.prisma.withIdentity(viewer.id, async (tx) => {
      if (dedupKey) {
        const existing = await tx.backgroundJob.findFirst({
          where: {
            type: input.type,
            actorId: viewer.id,
            status: { in: ['QUEUED', 'RUNNING'] },
            payload: { path: ['_dedupKey'], equals: dedupKey },
          },
          orderBy: { createdAt: 'desc' },
        });
        if (existing) {
          return existing;
        }
      }

      const payloadWithDedup: Record<string, unknown> = {
        ...(input.payload ?? {}),
        ...(dedupKey ? { _dedupKey: dedupKey } : {}),
      };

      const created = await tx.backgroundJob.create({
        data: {
          type: input.type,
          status: 'QUEUED',
          actorId: viewer.id,
          payload: payloadWithDedup as Prisma.InputJsonValue,
          traceId: trace?.traceId ?? null,
        },
      });
      await this.outbox.publishInTx(tx, 'BackgroundJobRequested.v1', {
        aggregateType: 'BackgroundJob',
        aggregateId: created.id,
        actorId: viewer.id,
        payload: {
          jobId: created.id,
          jobType: created.type,
          actorId: viewer.id,
        },
      });
      return created;
    });

    return { ok: true as const, job: serializeJob(job) };
  }

  async getById(viewer: ScopeViewer, id: string): Promise<BackgroundJobDto> {
    const row = await this.prisma.withIdentity(viewer.id, (tx) =>
      tx.backgroundJob.findUnique({ where: { id } }),
    );
    if (!row) {
      throw new HttpException(
        { code: 'NOT_FOUND', message: 'Background job not found' },
        HttpStatus.NOT_FOUND,
      );
    }
    if (viewer.role !== 'DIRECTOR' && row.actorId !== viewer.id) {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Insufficient permission to view this job' },
        HttpStatus.FORBIDDEN,
      );
    }
    return serializeJob(row);
  }

  async list(
    viewer: ScopeViewer,
    query?: { cursor?: string; limit?: string | number; status?: string },
  ) {
    const limit = Math.max(1, Math.min(100, Number(query?.limit ?? 20) || 20));
    const decodedCursor = parseCursorOrThrow(query?.cursor);
    const validStatuses = new Set(['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'DEAD']);
    const statusFilter =
      typeof query?.status === 'string' && validStatuses.has(query.status)
        ? (query.status as BackgroundJob['status'])
        : undefined;

    const where: Prisma.BackgroundJobWhereInput = {
      ...(viewer.role === 'DIRECTOR' ? {} : { actorId: viewer.id }),
      ...(statusFilter ? { status: statusFilter } : {}),
    };

    const [rowsPlusOne, total] = await this.prisma.withIdentity(viewer.id, (tx) =>
      Promise.all([
        tx.backgroundJob.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: limit + 1,
          ...(decodedCursor ? { cursor: { id: decodedCursor.id }, skip: 1 } : {}),
        }),
        tx.backgroundJob.count({ where }),
      ]),
    );

    const page = buildCursorPage(rowsPlusOne, limit, (r) => r.createdAt);
    return {
      items: page.items.map(serializeJob),
      total,
      pageInfo: page.pageInfo,
    };
  }

  async getQueueMetrics(viewer: ScopeViewer) {
    if (viewer.role !== 'DIRECTOR') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only DIRECTOR may view queue metrics' },
        HttpStatus.FORBIDDEN,
      );
    }
    return this.outbox.getQueueMetrics();
  }

  /**
   * Controlled Dead-Letter Queue (DLQ) inspection for operators (DIRECTOR-only).
   */
  async listDeadLetters(viewer: ScopeViewer, limitParam?: string | number) {
    if (viewer.role !== 'DIRECTOR') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only DIRECTOR may inspect dead-letter queues' },
        HttpStatus.FORBIDDEN,
      );
    }
    const limit = Math.max(1, Math.min(100, Number(limitParam ?? 50) || 50));
    const [deadJobs, deadEvents] = await this.prisma.withIdentity(viewer.id, (tx) =>
      Promise.all([
        tx.backgroundJob.findMany({
          where: { status: 'DEAD' },
          orderBy: { updatedAt: 'desc' },
          take: limit,
        }),
        tx.domainEvent.findMany({
          where: { status: 'DEAD' },
          orderBy: { updatedAt: 'desc' },
          take: limit,
        }),
      ]),
    );
    return {
      jobs: deadJobs.map(serializeJob),
      domainEvents: deadEvents.map((e) => ({
        id: e.id,
        eventType: e.eventType,
        aggregateType: e.aggregateType,
        aggregateId: e.aggregateId,
        attempts: e.attempts,
        maxAttempts: e.maxAttempts,
        lastError: e.lastError,
        createdAt: e.createdAt.toISOString(),
        updatedAt: e.updatedAt.toISOString(),
      })),
    };
  }

  /**
   * Controlled retry of a single DEAD background job (DIRECTOR-only).
   */
  async retryDeadJob(viewer: ScopeViewer, jobId: string): Promise<{ ok: true; job: BackgroundJobDto }> {
    if (viewer.role !== 'DIRECTOR') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only DIRECTOR may retry dead-letter jobs' },
        HttpStatus.FORBIDDEN,
      );
    }
    const updated = await this.prisma.withIdentity(viewer.id, async (tx) => {
      const existing = await tx.backgroundJob.findUnique({ where: { id: jobId } });
      if (!existing) {
        throw new HttpException({ code: 'NOT_FOUND', message: 'Background job not found' }, HttpStatus.NOT_FOUND);
      }
      if (existing.status !== 'DEAD') {
        throw new HttpException(
          { code: 'INVALID_STATE', message: `Only DEAD jobs can be retried (current: ${existing.status})` },
          HttpStatus.CONFLICT,
        );
      }
      return tx.backgroundJob.update({
        where: { id: jobId },
        data: {
          status: 'QUEUED',
          attempts: 0,
          error: null,
          nextAttemptAt: new Date(),
          finishedAt: null,
          lockedBy: null,
          lockedUntil: null,
        },
      });
    });
    return { ok: true, job: serializeJob(updated) };
  }

  /**
   * Controlled retry of a single DEAD outbox domain event (DIRECTOR-only).
   */
  async retryDeadDomainEvent(viewer: ScopeViewer, eventId: string): Promise<{ ok: true; id: string; status: string }> {
    if (viewer.role !== 'DIRECTOR') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only DIRECTOR may retry dead-letter domain events' },
        HttpStatus.FORBIDDEN,
      );
    }
    const updated = await this.prisma.withIdentity(viewer.id, async (tx) => {
      const existing = await tx.domainEvent.findUnique({ where: { id: eventId } });
      if (!existing) {
        throw new HttpException({ code: 'NOT_FOUND', message: 'Domain event not found' }, HttpStatus.NOT_FOUND);
      }
      if (existing.status !== 'DEAD') {
        throw new HttpException(
          { code: 'INVALID_STATE', message: `Only DEAD domain events can be retried (current: ${existing.status})` },
          HttpStatus.CONFLICT,
        );
      }
      return tx.domainEvent.update({
        where: { id: eventId },
        data: {
          status: 'PENDING',
          attempts: 0,
          lastError: null,
          nextAttemptAt: new Date(),
          lockedBy: null,
          lockedUntil: null,
        },
        select: { id: true, status: true },
      });
    });
    return { ok: true, id: updated.id, status: updated.status };
  }

  async tick(overrides?: Partial<QueueLimits>): Promise<JobTickSummary> {
    if (this.running) {
      return { reaped: 0, picked: 0, completed: 0, retried: 0, deadLettered: 0 };
    }
    this.running = true;
    const cfg: QueueLimits = { ...DEFAULT_QUEUE_LIMITS, ...(overrides ?? {}) };
    try {
      const now = new Date();
      // Release stale leases on RUNNING jobs so another worker can recover them
      const reapedRes = await this.prisma.backgroundJob.updateMany({
        where: {
          status: 'RUNNING',
          lockedUntil: { lt: now },
        },
        data: {
          status: 'QUEUED',
          lockedBy: null,
          lockedUntil: null,
        },
      });

      const rows = await this.prisma.backgroundJob.findMany({
        where: {
          status: 'QUEUED',
          AND: [
            { OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] },
            { OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
          ],
        },
        orderBy: { createdAt: 'asc' },
        take: cfg.batchSize,
      });

      let completed = 0;
      let retried = 0;
      let deadLettered = 0;

      await runWithConcurrency(rows, cfg.concurrency, async (row) => {
        const outcome = await this.processJob(row, cfg);
        if (outcome === 'completed') completed += 1;
        else if (outcome === 'retried') retried += 1;
        else if (outcome === 'dead') deadLettered += 1;
      });

      return {
        reaped: reapedRes.count,
        picked: rows.length,
        completed,
        retried,
        deadLettered,
      };
    } finally {
      this.running = false;
    }
  }

  private async processJob(
    row: BackgroundJob,
    cfg: QueueLimits,
  ): Promise<'skipped' | 'completed' | 'retried' | 'dead'> {
    const now = new Date();
    // Per-claim fencing token guarantees only the current lease owner can finalize this job
    const leaseToken = `${this.workerId}:${randomUUID().slice(0, 8)}`;
    const claimed = await this.prisma.backgroundJob.updateMany({
      where: {
        id: row.id,
        status: 'QUEUED',
        attempts: row.attempts,
        OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
      },
      data: {
        status: 'RUNNING',
        attempts: { increment: 1 },
        startedAt: row.startedAt ?? now,
        lockedBy: leaseToken,
        lockedUntil: new Date(now.getTime() + cfg.leaseMs),
      },
    });
    if (claimed.count === 0) return 'skipped';

    const nextAttemptNumber = row.attempts + 1;
    const handler = this.handlers.get(row.type);

    // Fail-closed: NEVER mark a job COMPLETED when no handler is registered for its type
    if (!handler) {
      await this.prisma.backgroundJob.updateMany({
        where: { id: row.id, status: 'RUNNING', lockedBy: leaseToken },
        data: {
          status: 'DEAD',
          error: `NO_HANDLER_REGISTERED:${row.type}`,
          finishedAt: new Date(),
          nextAttemptAt: null,
          lockedBy: null,
          lockedUntil: null,
        },
      });
      return 'dead';
    }

    let leaseLost = false;
    const heartbeatIntervalMs = Math.max(1_000, Math.floor(cfg.leaseMs / 3));
    const heartbeatTimer = setInterval(() => {
      void this.prisma.backgroundJob
        .updateMany({
          where: { id: row.id, status: 'RUNNING', lockedBy: leaseToken },
          data: { lockedUntil: new Date(Date.now() + cfg.leaseMs) },
        })
        .then((res) => {
          if (res.count === 0) leaseLost = true;
        })
        .catch(() => undefined);
    }, heartbeatIntervalMs);
    heartbeatTimer.unref?.();

    try {
      const result = await handler(row);
      clearInterval(heartbeatTimer);

      if (leaseLost) {
        return 'skipped';
      }

      const finalized = await this.prisma.$transaction(async (tx) => {
        // Fencing check: only complete if we still hold the active lease
        const updated = await tx.backgroundJob.updateMany({
          where: { id: row.id, status: 'RUNNING', lockedBy: leaseToken },
          data: {
            status: 'COMPLETED',
            result: result as Prisma.InputJsonValue,
            error: null,
            finishedAt: new Date(),
            lockedBy: null,
            lockedUntil: null,
          },
        });
        if (updated.count === 0) return false;

        await this.outbox.publishInTx(tx, 'BackgroundJobCompleted.v1', {
          aggregateType: 'BackgroundJob',
          aggregateId: row.id,
          actorId: row.actorId,
          payload: {
            jobId: row.id,
            jobType: row.type,
            status: 'COMPLETED',
            actorId: row.actorId,
          },
        });
        return true;
      });
      return finalized ? 'completed' : 'skipped';
    } catch (err) {
      clearInterval(heartbeatTimer);
      if (leaseLost) return 'skipped';

      const errorMessage = err instanceof Error ? err.message : String(err);
      const exhausted = nextAttemptNumber >= row.maxAttempts;
      const backoffMs = computeBackoffMs(nextAttemptNumber, cfg.baseBackoffMs, cfg.maxBackoffMs);
      await this.prisma.backgroundJob.updateMany({
        where: { id: row.id, status: 'RUNNING', lockedBy: leaseToken },
        data: {
          status: exhausted ? 'DEAD' : 'QUEUED',
          error: errorMessage.slice(0, 2000),
          nextAttemptAt: exhausted ? null : new Date(Date.now() + backoffMs),
          finishedAt: exhausted ? new Date() : null,
          lockedBy: null,
          lockedUntil: null,
        },
      });
      return exhausted ? 'dead' : 'retried';
    }
  }
}
