import { Controller, Get, Header, Headers, HttpException, HttpStatus, Inject } from '@nestjs/common';
import { CurrentUser } from '../../iam/current-user.decorator';
import type { RequestViewer } from '../../iam/iam.service';
import { Public } from '../../iam/jwt-auth.guard';
import { AbilitiesFactory } from '../../org/abilities.factory';
import { OutboxService } from '../queue/outbox.service';
import { MetricsService } from './metrics.service';

@Controller()
export class MetricsController {
  constructor(
    @Inject(MetricsService) private readonly metrics: MetricsService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  /** Prometheus text exposition endpoint (protected by METRICS_AUTH_TOKEN when set). */
  @Public()
  @Get('metrics')
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  async prometheusMetrics(@Headers('authorization') authHeader?: string) {
    const requiredToken = process.env.METRICS_AUTH_TOKEN?.trim();
    if (requiredToken && authHeader !== `Bearer ${requiredToken}`) {
      throw new HttpException(
        { code: 'UNAUTHORIZED', message: 'Invalid metrics scrape token' },
        HttpStatus.UNAUTHORIZED,
      );
    }
    const queueMetrics = await this.outbox.getQueueMetrics().catch(() => undefined);
    return this.metrics.toPrometheusText(queueMetrics);
  }

  /** Structured JSON observability snapshot for DIRECTOR dashboards. */
  @Get('api/v1/observability/metrics')
  async jsonMetrics(@CurrentUser() user: RequestViewer | undefined) {
    const viewer = await this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
    if (viewer.role !== 'DIRECTOR') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only DIRECTOR may view system observability metrics' },
        HttpStatus.FORBIDDEN,
      );
    }
    const queueMetrics = await this.outbox.getQueueMetrics();
    return this.metrics.getSnapshot(queueMetrics);
  }
}
