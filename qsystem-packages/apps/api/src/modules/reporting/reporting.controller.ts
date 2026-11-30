import { Controller, Get, Inject, Query } from '@nestjs/common';
import { CurrentUser } from '../../iam';
import type { RequestViewer } from '../../iam';
import { AbilitiesFactory } from '../../common/abilities.factory';
import { ReportingService } from './reporting.service';

@Controller()
export class ReportingController {
  constructor(
    @Inject(ReportingService) private readonly reporting: ReportingService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  @Get(['api/v1/reports/tasks/overview', 'org/analytics/overview'])
  async taskOverview(@CurrentUser() user: RequestViewer | undefined) {
    return this.reporting.taskAnalytics(await this.viewer(user));
  }

  @Get(['api/v1/reports/crm/summary', 'org/crm/summary'])
  async crmSummary(@CurrentUser() user: RequestViewer | undefined) {
    return this.reporting.crmSummary(await this.viewer(user));
  }

  @Get('api/v1/reports/hrm/overview')
  async hrmOverview(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('month') month?: string,
  ) {
    return this.reporting.hrmOverview(await this.viewer(user), month);
  }

  @Get(['api/v1/reports/executive', 'org/dashboard/executive'])
  async executiveDashboard(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('month') month?: string,
  ) {
    return this.reporting.executiveDashboard(await this.viewer(user), month);
  }
}
