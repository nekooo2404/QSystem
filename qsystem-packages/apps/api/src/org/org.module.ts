import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AuditService } from '../common/audit.service';
import { IamModule } from '../iam/iam.module';
import { AbilitiesFactory } from './abilities.factory';
import { HrmAnalyticsController } from './hrm-analytics.controller';
import { HrmAnalyticsService } from './hrm-analytics.service';
import { HrmAttendanceController } from './hrm-attendance.controller';
import { HrmAttendanceService } from './hrm-attendance.service';
import { HrmLeaveController } from './hrm-leave.controller';
import { HrmLeaveService } from './hrm-leave.service';
import { HrmPayrollController } from './hrm-payroll.controller';
import { HrmPayrollService } from './hrm-payroll.service';
import { HrmPerformanceController } from './hrm-performance.controller';
import { HrmPerformanceService } from './hrm-performance.service';
import { HrmProfilesController } from './hrm-profiles.controller';
import { HrmProfilesService } from './hrm-profiles.service';
import { HrmRecruitmentController } from './hrm-recruitment.controller';
import { HrmRecruitmentService } from './hrm-recruitment.service';
import { OrgController } from './org.controller';
import { OrgService } from './org.service';
import { SensorsInterceptor } from './sensors.interceptor';

@Module({
  // IamModule exports the single PrismaService instance — re-providing it in
  // each module created 5 pools, of which only one got onModuleDestroy.
  imports: [IamModule],
  controllers: [
    OrgController,
    HrmProfilesController,
    HrmAttendanceController,
    HrmLeaveController,
    HrmPayrollController,
    HrmRecruitmentController,
    HrmPerformanceController,
    HrmAnalyticsController,
  ],
  providers: [
    AuditService,
    OrgService,
    HrmProfilesService,
    HrmAttendanceService,
    HrmLeaveService,
    HrmPayrollService,
    HrmRecruitmentService,
    HrmPerformanceService,
    HrmAnalyticsService,
    AbilitiesFactory,
    { provide: APP_INTERCEPTOR, useClass: SensorsInterceptor },
  ],
  exports: [
    AbilitiesFactory,
    OrgService,
    HrmProfilesService,
    HrmAttendanceService,
    HrmLeaveService,
    HrmPayrollService,
    HrmRecruitmentService,
    HrmPerformanceService,
    HrmAnalyticsService,
  ],
})
export class OrgModule {}
