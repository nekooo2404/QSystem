import { Inject, Module, OnModuleInit } from '@nestjs/common';
import type { BackgroundJob } from '@prisma/client';
import { HealthModule } from './health';
import { IamModule } from './iam';
import { InfrastructureModule } from './infrastructure/infrastructure.module';
import { BackgroundJobsService } from './infrastructure/queue/background-jobs.service';
import { CrmModule } from './modules/crm';
import { HrmModule } from './modules/hrm';
import { OrganizationModule } from './modules/organization';
import { ReportingModule } from './modules/reporting';
import { ReportingService } from './modules/reporting';
import { TaskService } from './modules/task';
import { TaskModule } from './modules/task';
import { WorkflowModule } from './modules/workflow';
import { NotifyModule } from './notify';
import { AbilitiesFactory } from './common/abilities.factory';
import { HrmPayrollService } from './modules/hrm';
import { OrgModule } from './org';
import { SearchModule } from './search';
import { SearchSyncWorker } from './search';

/**
 * Headless NestJS module booted by the standalone `apps/worker` process.
 * Shares domain services, outbox dispatcher, notification worker, and Prisma
 * models with `apps/api`, without binding an HTTP listener.
 */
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
    ReportingModule,
    OrgModule,
    NotifyModule,
    SearchModule,
  ],
})
export class WorkerRuntimeModule implements OnModuleInit {
  constructor(
    @Inject(BackgroundJobsService) private readonly jobs: BackgroundJobsService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
    @Inject(ReportingService) private readonly reporting: ReportingService,
    @Inject(TaskService) private readonly tasks: TaskService,
    @Inject(SearchSyncWorker) private readonly searchSync: SearchSyncWorker,
    @Inject(HrmPayrollService) private readonly payroll: HrmPayrollService,
  ) {}

  onModuleInit(): void {
    this.jobs.registerHandler('REPORT_EXPORT', async (job: BackgroundJob) => {
      const viewer = await this.abilities.resolveViewer({ id: job.actorId, role: 'EMPLOYEE' });
      const payload = (job.payload && typeof job.payload === 'object'
        ? job.payload
        : {}) as { reportType?: string; month?: string };
      const reportType = payload.reportType ?? 'tasks';
      if (reportType === 'crm') {
        const data = await this.reporting.crmSummary(viewer);
        return { reportType, generatedAt: new Date().toISOString(), data };
      }
      if (reportType === 'hrm') {
        const data = await this.reporting.hrmOverview(viewer, payload.month);
        return { reportType, generatedAt: new Date().toISOString(), data };
      }
      const data = await this.reporting.taskAnalytics(viewer);
      return { reportType: 'tasks', generatedAt: new Date().toISOString(), data };
    });

    this.jobs.registerHandler('RECURRING_TASKS_SWEEP', async (job: BackgroundJob) => {
      const viewer = await this.abilities.resolveViewer({ id: job.actorId, role: 'EMPLOYEE' });
      const result = await this.tasks.runDueRecurringTasks(viewer);
      return {
        spawnedCount: result.spawnedCount,
        spawnedIds: result.spawned.map((t) => t.id),
      };
    });

    this.jobs.registerHandler('SEARCH_REINDEX', async (job: BackgroundJob) => {
      const viewer = await this.abilities.resolveViewer({ id: job.actorId, role: 'EMPLOYEE' });
      await this.searchSync.syncAll(viewer);
      return { reindexed: true, completedAt: new Date().toISOString() };
    });

    this.jobs.registerHandler('PAYROLL_CALCULATE', async (job: BackgroundJob) => {
      const viewer = await this.abilities.resolveViewer({ id: job.actorId, role: 'EMPLOYEE' });
      const payload = (job.payload && typeof job.payload === 'object'
        ? job.payload
        : {}) as Record<string, unknown>;
      const period = await this.payroll.generatePayroll(viewer, payload);
      return { periodId: (period as { id?: string }).id ?? null, completedAt: new Date().toISOString() };
    });
  }
}
