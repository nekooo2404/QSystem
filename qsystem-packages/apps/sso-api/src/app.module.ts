import { Controller, Get, Header, Headers, Inject, Module, UnauthorizedException } from '@nestjs/common';
import { getSsoConfig } from './config/sso.config';
import { SsoPrismaService } from './prisma/sso-prisma.service';
import { JwksService } from './crypto/jwks.service';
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

@Controller()
class SsoOpsController {
  constructor(
    @Inject(SsoPrismaService) private readonly prisma: SsoPrismaService,
    @Inject(SsoMetricsService) private readonly metrics: SsoMetricsService,
  ) {}

  @Get('health/live')
  live() {
    return { status: 'ok', service: 'qsystem-sso-api' };
  }

  @Get('health/ready')
  async ready() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { status: 'ready', service: 'qsystem-sso-api' };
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
    UpstreamIdpController,
    SsoAdminController,
    ScimController,
  ],
  providers: [
    SsoPrismaService,
    JwksService,
    SsoAuditService,
    SsoMetricsService,
    SsoAuthService,
    UpstreamIdpService,
    OidcService,
  ],
})
export class SsoAppModule {}
