import {
  Controller,
  Get,
  Header,
  Headers,
  Inject,
  MiddlewareConsumer,
  Module,
  NestModule,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request as ExpressRequest, Response as ExpressResponse, NextFunction } from 'express';
import { getSsoConfig } from './config/sso.config';
import { SsoPrismaService } from './prisma/sso-prisma.service';
import { SsoKmsService } from './crypto/kms.service';
import { JwksService } from './crypto/jwks.service';
import { SsoRedisService } from './infrastructure/sso-redis.service';
import { SsoWebhookService } from './webhooks/sso-webhook.service';
import { SsoAuditService } from './audit/sso-audit.service';
import { SsoMetricsService } from './observability/sso-metrics.service';
import { SsoAuthService } from './auth/sso-auth.service';
import { SsoAuthController } from './auth/sso-auth.controller';
import { UpstreamIdpService } from './federation/upstream-idp.service';
import { UpstreamIdpController } from './federation/upstream-idp.controller';
import { OidcService } from './oidc/oidc.service';
import { OidcController } from './oidc/oidc.controller';
import { SsoAdminController } from './admin/sso-admin.controller';
import { ScimController } from './scim/scim.controller';
import { WebAuthnService } from './webauthn/webauthn.service';
import { WebAuthnController } from './webauthn/webauthn.controller';

@Controller()
class SsoOpsController {
  constructor(
    @Inject(SsoPrismaService) private readonly prisma: SsoPrismaService,
    @Inject(SsoMetricsService) private readonly metrics: SsoMetricsService,
    @Inject(SsoRedisService) private readonly redis: SsoRedisService,
  ) {}

  @Get('health/live')
  live() {
    return { status: 'ok', service: 'qsystem-sso-api' };
  }

  @Get('health/ready')
  async ready() {
    await this.prisma.$queryRaw`SELECT 1`;
    const redisOk = await this.redis.ping();
    if (!redisOk) {
      throw new ServiceUnavailableException({
        status: 'degraded',
        service: 'qsystem-sso-api',
        redis: 'unreachable',
      });
    }
    return {
      status: 'ready',
      service: 'qsystem-sso-api',
      redis: this.redis.isRedisBacked() ? 'connected' : 'in-memory',
    };
  }

  @Get('metrics')
  @Header('Content-Type', 'text/plain; version=0.0.4')
  prometheusMetrics(@Headers('authorization') authHeader: string | undefined) {
    const token = getSsoConfig().metricsAuthToken;
    if (token) {
      const provided = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (provided !== token) {
        throw new UnauthorizedException({ code: 'METRICS_UNAUTHORIZED', message: 'Invalid metrics token' });
      }
    }
    return this.metrics.renderPrometheus();
  }
}

@Module({
  controllers: [
    SsoOpsController,
    OidcController,
    SsoAuthController,
    WebAuthnController,
    UpstreamIdpController,
    SsoAdminController,
    ScimController,
  ],
  providers: [
    SsoPrismaService,
    SsoKmsService,
    SsoRedisService,
    SsoWebhookService,
    JwksService,
    SsoAuditService,
    SsoMetricsService,
    SsoAuthService,
    WebAuthnService,
    UpstreamIdpService,
    OidcService,
  ],
})
export class SsoAppModule implements NestModule {
  constructor(@Inject(SsoMetricsService) private readonly metrics: SsoMetricsService) {}

  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply((req: ExpressRequest, res: ExpressResponse, next: NextFunction) => {
        const started = performance.now();
        res.on('finish', () => {
          const path = (req.path || '/').replace(/\/[a-zA-Z0-9_-]{12,}/g, '/:id');
          this.metrics.observeHttp(`${req.method} ${path}`, res.statusCode, performance.now() - started);
        });
        next();
      })
      .forRoutes('*');
  }
}
