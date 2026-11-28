import { timingSafeEqual } from 'node:crypto';
import {
  Controller,
  Get,
  Header,
  Headers,
  HttpException,
  HttpStatus,
  Inject,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { isProductionLike, readSecretOrEnv } from '../../config/env.config';
import { CurrentUser } from '../../iam/current-user.decorator';
import type { RequestViewer } from '../../iam/iam.service';
import { Public } from '../../iam/jwt-auth.guard';
import { AbilitiesFactory } from '../../org/abilities.factory';
import { OutboxService } from '../queue/outbox.service';
import { MetricsService } from './metrics.service';

export function isPrivateOrLoopbackIp(rawIp?: string | null): boolean {
  if (!rawIp) return false;
  const ip = rawIp.trim().replace(/^::ffff:/i, '');
  if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') return true;
  if (ip.startsWith('10.') || ip.startsWith('192.168.')) return true;
  const m = ip.match(/^172\.(\d+)\./);
  if (m) {
    const second = Number(m[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function constantTimeBearerMatch(authHeader: string | undefined, expectedToken: string): boolean {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const supplied = Buffer.from(authHeader.slice(7).trim(), 'utf8');
  const expected = Buffer.from(expectedToken, 'utf8');
  if (supplied.length !== expected.length) return false;
  return timingSafeEqual(supplied, expected);
}

@Controller()
export class MetricsController {
  constructor(
    @Inject(MetricsService) private readonly metrics: MetricsService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  /**
   * P1 Security (Section 5.2): Fail-closed Prometheus metrics exposition.
   * - When `METRICS_AUTH_TOKEN` is set: requires timing-safe `Authorization: Bearer <token>`.
   * - When `METRICS_AUTH_TOKEN` is NOT set:
   *     * In production/staging: fails closed with 403 FORBIDDEN.
   *     * In dev/test: only allows loopback/private-network scrape clients.
   */
  @Public()
  @Get('metrics')
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  async prometheusMetrics(
    @Headers('authorization') authHeader?: string,
    @Req() req?: Request,
  ) {
    const requiredToken = readSecretOrEnv('METRICS_AUTH_TOKEN');
    if (requiredToken) {
      if (!constantTimeBearerMatch(authHeader, requiredToken)) {
        throw new HttpException(
          { code: 'UNAUTHORIZED', message: 'Invalid metrics scrape token' },
          HttpStatus.UNAUTHORIZED,
        );
      }
    } else if (isProductionLike()) {
      throw new HttpException(
        {
          code: 'FORBIDDEN',
          message: 'Metrics endpoint is disabled in production until METRICS_AUTH_TOKEN is configured',
        },
        HttpStatus.FORBIDDEN,
      );
    } else {
      const clientIp = req?.ip ?? req?.socket?.remoteAddress;
      if (clientIp && !isPrivateOrLoopbackIp(clientIp)) {
        throw new HttpException(
          { code: 'FORBIDDEN', message: 'Metrics endpoint is restricted to private networks' },
          HttpStatus.FORBIDDEN,
        );
      }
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
