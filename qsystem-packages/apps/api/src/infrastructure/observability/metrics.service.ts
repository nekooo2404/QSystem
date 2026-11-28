import { monitorEventLoopDelay, type IntervalHistogram } from 'node:perf_hooks';
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import type { QueueMetricsDto } from '@qsystem/contracts';

interface RouteBucket {
  count: number;
  errors: number;
  durationsMs: number[];
}

const MAX_SAMPLES_PER_ROUTE = 512;

export function percentile(samples: readonly number[], p: number): number {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

function normalizeRouteLabel(rawPath: string): string {
  const pathOnly = (rawPath || '/').split('?')[0];
  return pathOnly
    .replace(/\/c[a-z0-9]{20,}(?=\/|$)/gi, '/:id')
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gi, '/:id')
    .replace(/\/(?:deal|contact|task|job|evt)-[A-Za-z0-9_-]+(?=\/|$)/g, '/:id')
    .replace(/\/\d+(?=\/|$)/g, '/:id');
}

/**
 * Lightweight in-process observability & Prometheus metrics collector (Section 3.7).
 * Tracks HTTP p50/p95/p99 & error rate per route, Node.js CPU/RAM/event-loop delay,
 * cache hit rate, SQL query counts/slow queries, and worker queue depths.
 */
@Injectable()
export class MetricsService implements OnModuleDestroy {
  private readonly startedAt = Date.now();
  private readonly routes = new Map<string, RouteBucket>();
  private totalRequests = 0;
  private totalErrors = 0;
  private cacheHits = 0;
  private cacheMisses = 0;
  private sqlQueries = 0;
  private slowSqlQueries = 0;
  private readonly slowSqlThresholdMs = Math.max(
    10,
    Number(process.env.SLOW_SQL_THRESHOLD_MS ?? 100),
  );
  private elHistogram: IntervalHistogram | null = null;

  constructor() {
    if (process.env.NODE_ENV !== 'test' || process.env.ENABLE_EVENT_LOOP_MONITOR === 'true') {
      try {
        this.elHistogram = monitorEventLoopDelay({ resolution: 20 });
        this.elHistogram.enable();
      } catch {
        this.elHistogram = null;
      }
    }
  }

  recordHttpRequest(method: string, path: string, statusCode: number, durationMs: number): void {
    this.totalRequests += 1;
    const isError = statusCode >= 500;
    if (isError) this.totalErrors += 1;

    const key = `${method.toUpperCase()} ${normalizeRouteLabel(path)}`;
    let bucket = this.routes.get(key);
    if (!bucket) {
      if (this.routes.size >= 200) {
        const oldestKey = this.routes.keys().next().value;
        if (oldestKey) this.routes.delete(oldestKey);
      }
      bucket = { count: 0, errors: 0, durationsMs: [] };
      this.routes.set(key, bucket);
    }
    bucket.count += 1;
    if (isError) bucket.errors += 1;
    if (bucket.durationsMs.length >= MAX_SAMPLES_PER_ROUTE) {
      bucket.durationsMs.shift();
    }
    bucket.durationsMs.push(Math.max(0, durationMs));
  }

  recordCacheHit(): void {
    this.cacheHits += 1;
  }

  recordCacheMiss(): void {
    this.cacheMisses += 1;
  }

  recordSqlQuery(durationMs: number): void {
    this.sqlQueries += 1;
    if (durationMs >= this.slowSqlThresholdMs) {
      this.slowSqlQueries += 1;
    }
  }

  getSnapshot(queueMetrics?: QueueMetricsDto) {
    const mem = process.memoryUsage();
    const cpu = process.cpuUsage();
    const cacheTotal = this.cacheHits + this.cacheMisses;
    const routeStats = Array.from(this.routes.entries()).map(([route, bucket]) => ({
      route,
      count: bucket.count,
      errors: bucket.errors,
      errorRatePct: bucket.count > 0 ? Number(((bucket.errors / bucket.count) * 100).toFixed(2)) : 0,
      p50Ms: percentile(bucket.durationsMs, 50),
      p95Ms: percentile(bucket.durationsMs, 95),
      p99Ms: percentile(bucket.durationsMs, 99),
    }));

    return {
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
      http: {
        totalRequests: this.totalRequests,
        totalErrors: this.totalErrors,
        errorRatePct:
          this.totalRequests > 0
            ? Number(((this.totalErrors / this.totalRequests) * 100).toFixed(2))
            : 0,
        routes: routeStats,
      },
      cache: {
        hits: this.cacheHits,
        misses: this.cacheMisses,
        hitRatePct: cacheTotal > 0 ? Number(((this.cacheHits / cacheTotal) * 100).toFixed(2)) : 0,
      },
      sql: {
        totalQueries: this.sqlQueries,
        slowQueries: this.slowSqlQueries,
        slowThresholdMs: this.slowSqlThresholdMs,
        avgQueriesPerRequest:
          this.totalRequests > 0 ? Number((this.sqlQueries / this.totalRequests).toFixed(2)) : 0,
      },
      runtime: {
        rssBytes: mem.rss,
        heapUsedBytes: mem.heapUsed,
        heapTotalBytes: mem.heapTotal,
        cpuUserMicros: cpu.user,
        cpuSystemMicros: cpu.system,
        eventLoopDelayMs: this.elHistogram
          ? {
              mean: Number((this.elHistogram.mean / 1e6).toFixed(2)),
              p95: Number((this.elHistogram.percentile(95) / 1e6).toFixed(2)),
              p99: Number((this.elHistogram.percentile(99) / 1e6).toFixed(2)),
            }
          : null,
      },
      ...(queueMetrics ? { queues: queueMetrics } : {}),
    };
  }

  toPrometheusText(queueMetrics?: QueueMetricsDto): string {
    const snap = this.getSnapshot(queueMetrics);
    const lines: string[] = [
      '# HELP qsystem_http_requests_total Total HTTP requests handled by QSystem API',
      '# TYPE qsystem_http_requests_total counter',
      `qsystem_http_requests_total ${snap.http.totalRequests}`,
      '# HELP qsystem_http_errors_total Total HTTP 5xx errors',
      '# TYPE qsystem_http_errors_total counter',
      `qsystem_http_errors_total ${snap.http.totalErrors}`,
      '# HELP qsystem_http_route_p95_ms Observed p95 HTTP latency per normalized route',
      '# TYPE qsystem_http_route_p95_ms gauge',
    ];

    for (const r of snap.http.routes) {
      const escaped = r.route.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      lines.push(`qsystem_http_route_p95_ms{route="${escaped}"} ${r.p95Ms}`);
    }

    lines.push(
      '# HELP qsystem_cache_hits_total Cache hits',
      '# TYPE qsystem_cache_hits_total counter',
      `qsystem_cache_hits_total ${snap.cache.hits}`,
      '# HELP qsystem_cache_misses_total Cache misses',
      '# TYPE qsystem_cache_misses_total counter',
      `qsystem_cache_misses_total ${snap.cache.misses}`,
      '# HELP qsystem_sql_queries_total Observed SQL queries',
      '# TYPE qsystem_sql_queries_total counter',
      `qsystem_sql_queries_total ${snap.sql.totalQueries}`,
      '# HELP qsystem_sql_slow_queries_total SQL queries exceeding slow threshold',
      '# TYPE qsystem_sql_slow_queries_total counter',
      `qsystem_sql_slow_queries_total ${snap.sql.slowQueries}`,
      '# HELP qsystem_process_rss_bytes Node.js resident set size in bytes',
      '# TYPE qsystem_process_rss_bytes gauge',
      `qsystem_process_rss_bytes ${snap.runtime.rssBytes}`,
      '# HELP qsystem_process_heap_used_bytes Node.js V8 heap used in bytes',
      '# TYPE qsystem_process_heap_used_bytes gauge',
      `qsystem_process_heap_used_bytes ${snap.runtime.heapUsedBytes}`,
    );

    if (snap.runtime.eventLoopDelayMs) {
      lines.push(
        '# HELP qsystem_event_loop_delay_p95_ms Node.js event loop delay p95 in ms',
        '# TYPE qsystem_event_loop_delay_p95_ms gauge',
        `qsystem_event_loop_delay_p95_ms ${snap.runtime.eventLoopDelayMs.p95}`,
      );
    }

    if (queueMetrics) {
      lines.push(
        '# HELP qsystem_outbox_events_depth Outbox domain events by status',
        '# TYPE qsystem_outbox_events_depth gauge',
        `qsystem_outbox_events_depth{status="pending"} ${queueMetrics.domainEvents.pending}`,
        `qsystem_outbox_events_depth{status="processing"} ${queueMetrics.domainEvents.processing}`,
        `qsystem_outbox_events_depth{status="dead"} ${queueMetrics.domainEvents.dead}`,
        '# HELP qsystem_notifications_depth Notification outbox depth by status',
        '# TYPE qsystem_notifications_depth gauge',
        `qsystem_notifications_depth{status="pending"} ${queueMetrics.notifications.pending}`,
        `qsystem_notifications_depth{status="dead"} ${queueMetrics.notifications.dead}`,
        '# HELP qsystem_background_jobs_depth Durable background job depth by status',
        '# TYPE qsystem_background_jobs_depth gauge',
        `qsystem_background_jobs_depth{status="queued"} ${queueMetrics.backgroundJobs.queued}`,
        `qsystem_background_jobs_depth{status="running"} ${queueMetrics.backgroundJobs.running}`,
        `qsystem_background_jobs_depth{status="dead"} ${queueMetrics.backgroundJobs.dead}`,
      );
    }

    return `${lines.join('\n')}\n`;
  }

  onModuleDestroy(): void {
    this.elHistogram?.disable();
    this.elHistogram = null;
  }
}
