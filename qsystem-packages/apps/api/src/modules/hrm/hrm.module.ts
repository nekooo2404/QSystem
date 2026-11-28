import { Module } from '@nestjs/common';
import { IamModule } from '../../iam/iam.module';
import { HrmAnalyticsController } from '../../org/hrm-analytics.controller';
import { HrmAnalyticsService } from '../../org/hrm-analytics.service';
import { HrmAttendanceController } from '../../org/hrm-attendance.controller';
import { HrmAttendanceService } from '../../org/hrm-attendance.service';
import { HrmLeaveController } from '../../org/hrm-leave.controller';
import { HrmLeaveService } from '../../org/hrm-leave.service';
import { HrmPayrollController } from '../../org/hrm-payroll.controller';
import { HrmPayrollService } from '../../org/hrm-payroll.service';
import { HrmPerformanceController } from '../../org/hrm-performance.controller';
import { HrmPerformanceService } from '../../org/hrm-performance.service';
import { HrmProfilesController } from '../../org/hrm-profiles.controller';
import { HrmProfilesService } from '../../org/hrm-profiles.service';
import { HrmRecruitmentController } from '../../org/hrm-recruitment.controller';
import { HrmRecruitmentService } from '../../org/hrm-recruitment.service';
import { HrmCoreController } from './hrm-core.controller';
import { HrmCoreService } from './hrm-core.service';

@Module({
  imports: [IamModule],
  controllers: [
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
