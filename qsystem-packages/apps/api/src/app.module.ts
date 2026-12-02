import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ExceptionFilter } from './common/exception.filter';
import { HealthModule } from './health';
import { IamModule } from './iam';
import { InfrastructureModule } from './infrastructure/infrastructure.module';
import { AssetModule } from './modules/asset';
import { CrmModule } from './modules/crm';
import { FinanceModule } from './modules/finance';
import { HrmModule } from './modules/hrm';
import { OrganizationModule } from './modules/organization';
import { ReportingModule } from './modules/reporting';
import { SupplyModule } from './modules/supply';
import { TaskModule } from './modules/task';
import { WorkflowModule } from './modules/workflow';
import { NotifyModule } from './notify';
import { OrgModule } from './org';
import { RegistryModule } from './registry';
import { SearchModule } from './search';
import { SocialModule } from './social';
import { StorageModule } from './storage';

@Module({
  imports: [
    InfrastructureModule,
    HealthModule,
    IamModule,
    OrganizationModule,
    TaskModule,
    HrmModule,
    CrmModule,
    WorkflowModule,
    SupplyModule,
    AssetModule,
    FinanceModule,
    ReportingModule,
    OrgModule,
    NotifyModule,
    RegistryModule,
    SearchModule,
    SocialModule,
    StorageModule,
  ],
  providers: [{ provide: APP_FILTER, useClass: ExceptionFilter }],
})
export class AppModule {}
