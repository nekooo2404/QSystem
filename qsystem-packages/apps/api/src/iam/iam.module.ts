import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PrismaService } from '../prisma/prisma.service';
import { IamController } from './iam.controller';
import { IamService } from './iam.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { LoginRateLimiter } from './login-rate-limit';
import { SessionStoreService } from './session-store.service';
import { SsoLifecycleConsumer } from './sso-lifecycle.consumer';

@Module({
  controllers: [IamController],
  providers: [
    PrismaService,
    SessionStoreService,
    IamService,
    LoginRateLimiter,
    SsoLifecycleConsumer,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
  exports: [IamService, PrismaService, SessionStoreService],
})
export class IamModule {}
