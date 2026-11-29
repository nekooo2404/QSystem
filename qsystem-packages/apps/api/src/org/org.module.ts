import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { IamModule } from '../iam';
import { CrmModule } from '../modules/crm';
import { HrmModule } from '../modules/hrm';
import { OrganizationModule } from '../modules/organization';
import { ReportingModule } from '../modules/reporting';
import { TaskModule } from '../modules/task';
import { WorkflowModule } from '../modules/workflow';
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
