import { Injectable } from '@nestjs/common';

interface LatencyStat {
  count: number;
  sumMs: number;
}

@Injectable()
export class SsoMetricsService {
  private readonly counters = new Map<string, number>();
  private readonly httpLatency = new Map<string, LatencyStat>();
  private readonly startedAt = Date.now();

  inc(name: string, value = 1): void {
    this.counters.set(name, (this.counters.get(name) ?? 0) + value);
  }

  get(name: string): number {
    return this.counters.get(name) ?? 0;
  }

  observeHttp(route: string, statusCode: number, durationMs: number): void {
    const key = `${route}|${Math.floor(statusCode / 100)}xx`;
    const cur = this.httpLatency.get(key) ?? { count: 0, sumMs: 0 };
    cur.count += 1;
    cur.sumMs += durationMs;
    this.httpLatency.set(key, cur);
  }

  renderPrometheus(): string {
    const lines: string[] = [
      '# HELP sso_uptime_seconds Process uptime in seconds',
      '# TYPE sso_uptime_seconds gauge',
      `sso_uptime_seconds ${Math.floor((Date.now() - this.startedAt) / 1000)}`,
      '# HELP sso_events_total Total SSO security and protocol events',
      '# TYPE sso_events_total counter',
    ];
    for (const [key, val] of this.counters.entries()) {
      const safeKey = key.replace(/"/g, '\\"');
      lines.push(`sso_events_total{event="${safeKey}"} ${val}`);
    }
    if (this.httpLatency.size > 0) {
      lines.push('# HELP sso_http_requests_total Total HTTP requests handled by SSO API');
      lines.push('# TYPE sso_http_requests_total counter');
      lines.push('# HELP sso_http_request_duration_ms_sum Sum of HTTP request durations in milliseconds');
      lines.push('# TYPE sso_http_request_duration_ms_sum counter');
      for (const [key, stat] of this.httpLatency.entries()) {
        const [route, statusClass] = key.split('|');
        const safeRoute = route.replace(/"/g, '\\"');
        lines.push(`sso_http_requests_total{route="${safeRoute}",status="${statusClass}"} ${stat.count}`);
        lines.push(
          `sso_http_request_duration_ms_sum{route="${safeRoute}",status="${statusClass}"} ${stat.sumMs.toFixed(2)}`,
        );
      }
    }
    return `${lines.join('\n')}\n`;
  }
}
