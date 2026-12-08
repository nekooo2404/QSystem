import { Injectable } from '@nestjs/common';

@Injectable()
export class SsoMetricsService {
  private readonly counters = new Map<string, number>();

  inc(name: string, value = 1): void {
    this.counters.set(name, (this.counters.get(name) ?? 0) + value);
  }

  get(name: string): number {
    return this.counters.get(name) ?? 0;
  }

  renderPrometheus(): string {
    const lines: string[] = [
      '# HELP sso_events_total Total SSO security and protocol events',
      '# TYPE sso_events_total counter',
    ];
    for (const [key, val] of this.counters.entries()) {
      lines.push(`sso_events_total{event="${key}"} ${val}`);
    }
    return `${lines.join('\n')}\n`;
  }
}
