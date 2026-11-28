import { Controller, Get, Inject, Query } from '@nestjs/common';
import { CurrentUser } from '../../iam/current-user.decorator';
import type { RequestViewer } from '../../iam/iam.service';
import { AbilitiesFactory } from '../../org/abilities.factory';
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
}
