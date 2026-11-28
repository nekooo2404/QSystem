import type {
  BackgroundJobsService,
  NotifyWorker,
  OutboxEventDispatcher,
  QueueLimits,
} from 'api';

export interface WorkerRunnerOptions {
  pollIntervalMs?: number;
  limits?: Partial<QueueLimits>;
  logger?: (line: string) => void;
}

/**
 * Coordinates the standalone worker process polling loops:
 * 1. Domain Event Outbox Dispatcher (Notify, Audit, Search, Reporting consumers)
 * 2. Notification Delivery Worker (Email, Viber fallback, Redis/Socket.IO)
 * 3. Durable Background Jobs Worker (Report Export, Recurring Tasks, Search Reindex, Payroll)
 */
export class WorkerRunner {
  private timer: ReturnType<typeof setInterval> | null = null;
  private stopping = false;
  private inFlight = false;
  private readonly pollIntervalMs: number;
  private readonly limits?: Partial<QueueLimits>;
  private readonly log: (line: string) => void;

  constructor(
    private readonly dispatcher: Pick<OutboxEventDispatcher, 'tick'>,
    private readonly notifyWorker: Pick<NotifyWorker, 'tick'>,
    private readonly jobs: Pick<BackgroundJobsService, 'tick'>,
    options: WorkerRunnerOptions = {},
  ) {
    this.pollIntervalMs = Math.max(
      250,
      options.pollIntervalMs ?? Number(process.env.WORKER_POLL_INTERVAL_MS ?? 2000),
    );
    this.limits = options.limits;
    this.log = options.logger ?? ((line) => console.log(line));
  }

  async runCycle(): Promise<{
    eventsProcessed: number;
    eventsDead: number;
    jobsCompleted: number;
    jobsDead: number;
  }> {
    const eventSummary = await this.dispatcher.tick(this.limits);
    await this.notifyWorker.tick();
    const jobSummary = await this.jobs.tick(this.limits);

    if (
      eventSummary.picked > 0 ||
      eventSummary.reaped > 0 ||
      jobSummary.picked > 0 ||
      jobSummary.reaped > 0
    ) {
      this.log(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          level: eventSummary.deadLettered > 0 || jobSummary.deadLettered > 0 ? 'warn' : 'info',
          type: 'worker_cycle',
          events: eventSummary,
          jobs: jobSummary,
        }),
      );
    }

    return {
      eventsProcessed: eventSummary.processed,
      eventsDead: eventSummary.deadLettered,
      jobsCompleted: jobSummary.completed,
      jobsDead: jobSummary.deadLettered,
    };
  }

  start(): void {
    if (this.timer) return;
    this.stopping = false;
    const tickSafe = async () => {
      if (this.stopping || this.inFlight) return;
      this.inFlight = true;
      try {
        await this.runCycle();
      } catch (err) {
        this.log(
          JSON.stringify({
            timestamp: new Date().toISOString(),
            level: 'error',
            type: 'worker_cycle_error',
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      } finally {
        this.inFlight = false;
      }
    };

    void tickSafe();
    this.timer = setInterval(() => void tickSafe(), this.pollIntervalMs);
    this.log(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'info',
        type: 'worker_started',
        pollIntervalMs: this.pollIntervalMs,
      }),
    );
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    while (this.inFlight) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    this.log(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'info',
        type: 'worker_stopped',
      }),
    );
  }
}
