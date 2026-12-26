import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PrismaService } from '../prisma/prisma.service';
import { IamController } from './iam.controller';
import { IamService } from './iam.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { LoginRateLimiter } from './login-rate-limit';
import { SessionStoreService } from './session-store.service';
import { SsoLifecycleConsumer } from './sso-lifecycle.consumer';
import { SsoHrmSyncController } from './sso-hrm-sync.controller';
import { SsoHrmSyncService } from './sso-hrm-sync.service';
import { SsoEntitlementService } from './sso-entitlement.service';
import { SsoEntitlementGuard } from './sso-entitlement.guard';

@Module({
  controllers: [IamController, SsoHrmSyncController],
  providers: [
    PrismaService,
    SessionStoreService,
    IamService,
    LoginRateLimiter,
    SsoLifecycleConsumer,
    SsoHrmSyncService,
    SsoEntitlementService,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: SsoEntitlementGuard },
  ],
  exports: [IamService, PrismaService, SessionStoreService, SsoHrmSyncService, SsoEntitlementService],
})
export class IamModule {}
