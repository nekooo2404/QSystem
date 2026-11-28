import { Inject, Module, OnModuleInit } from '@nestjs/common';
import type { BackgroundJob } from '@prisma/client';
import { HealthModule } from './health/health.module';
import { IamModule } from './iam/iam.module';
import { InfrastructureModule } from './infrastructure/infrastructure.module';
import { BackgroundJobsService } from './infrastructure/queue/background-jobs.service';
import { CrmModule } from './modules/crm/crm.module';
import { HrmModule } from './modules/hrm/hrm.module';
import { OrganizationModule } from './modules/organization/organization.module';
import { ReportingModule } from './modules/reporting/reporting.module';
import { ReportingService } from './modules/reporting/reporting.service';
import { TaskService } from './modules/task/application/task.service';
import { TaskModule } from './modules/task/task.module';
import { WorkflowModule } from './modules/workflow/workflow.module';
import { NotifyModule } from './notify/notify.module';
import { AbilitiesFactory } from './org/abilities.factory';
import { HrmPayrollService } from './org/hrm-payroll.service';
import { OrgModule } from './org/org.module';
import { SearchModule } from './search/search.module';
import { SearchSyncWorker } from './search/sync.worker';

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
