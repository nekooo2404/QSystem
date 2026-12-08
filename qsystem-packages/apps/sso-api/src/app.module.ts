import { Controller, Get, Module } from '@nestjs/common';
import { SsoPrismaService } from './prisma/sso-prisma.service';
import { JwksService } from './crypto/jwks.service';
import { SsoAuditService } from './audit/sso-audit.service';
import { SsoAuthService } from './auth/sso-auth.service';
import { SsoAuthController } from './auth/sso-auth.controller';
import { UpstreamIdpService } from './federation/upstream-idp.service';
import { UpstreamIdpController } from './federation/upstream-idp.controller';
import { OidcService } from './oidc/oidc.service';
import { OidcController } from './oidc/oidc.controller';
import { SsoAdminController } from './admin/sso-admin.controller';

@Controller('health')
class SsoHealthController {
  @Get('live')
  live() {
    return { status: 'ok', service: 'qsystem-sso-api' };
  }
}

@Module({
  controllers: [
    SsoHealthController,
    OidcController,
    SsoAuthController,
    UpstreamIdpController,
    SsoAdminController,
  ],
  providers: [
    SsoPrismaService,
    JwksService,
    SsoAuditService,
    SsoAuthService,
    UpstreamIdpService,
    OidcService,
  ],
})
export class SsoAppModule {}
