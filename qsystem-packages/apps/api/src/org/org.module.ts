import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { IamModule } from '../iam/iam.module';
import { CrmModule } from '../modules/crm/crm.module';
import { HrmModule } from '../modules/hrm/hrm.module';
import { OrganizationModule } from '../modules/organization/organization.module';
import { ReportingModule } from '../modules/reporting/reporting.module';
import { TaskModule } from '../modules/task/task.module';
import { WorkflowModule } from '../modules/workflow/workflow.module';
import { OrgService } from './org.service';
import { SensorsInterceptor } from './sensors.interceptor';

/**
 * Transitional aggregator module preserving legacy imports of `OrgModule` and
 * `OrgService` while all domain logic, controllers, and routes now live cleanly
 * inside dedicated bounded-context modules under `src/modules/`.
 */
@Module({
  imports: [
    IamModule,
    OrganizationModule,
    TaskModule,
    HrmModule,
    CrmModule,
    ReportingModule,
    WorkflowModule,
  ],
  providers: [
    OrgService,
    { provide: APP_INTERCEPTOR, useClass: SensorsInterceptor },
  ],
  exports: [
    OrgService,
    OrganizationModule,
    TaskModule,
    HrmModule,
    CrmModule,
    ReportingModule,
    WorkflowModule,
  ],
})
export class OrgModule {}
