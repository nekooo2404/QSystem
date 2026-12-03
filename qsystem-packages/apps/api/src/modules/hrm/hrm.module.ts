import { Module } from '@nestjs/common';
import { IamModule } from '../../iam';
import { HrmRecordsController } from './hrm-records.controller';
import { HrmRecordsService } from './hrm-records.service';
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
import { HrmCoreController } from './hrm-core.controller';
import { HrmCoreService } from './hrm-core.service';

@Module({
  imports: [IamModule],
  controllers: [
    HrmRecordsController,
    HrmCoreController,
    HrmProfilesController,
    HrmAttendanceController,
    HrmLeaveController,
    HrmPayrollController,
    HrmRecruitmentController,
    HrmPerformanceController,
    HrmAnalyticsController,
  ],
  providers: [
    HrmRecordsService,
    HrmCoreService,
    HrmProfilesService,
    HrmAttendanceService,
    HrmLeaveService,
    HrmPayrollService,
    HrmRecruitmentService,
    HrmPerformanceService,
    HrmAnalyticsService,
  ],
  exports: [
    HrmCoreService,
    HrmProfilesService,
    HrmAttendanceService,
    HrmLeaveService,
    HrmPayrollService,
    HrmRecruitmentService,
    HrmPerformanceService,
    HrmAnalyticsService,
  ],
})
export class HrmModule {}
