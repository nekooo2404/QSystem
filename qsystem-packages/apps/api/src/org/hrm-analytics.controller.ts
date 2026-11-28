import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../iam/current-user.decorator';
import type { RequestViewer } from '../iam/iam.service';
import { AbilitiesFactory } from './abilities.factory';
import { HrmAnalyticsService } from './hrm-analytics.service';

@Controller(['api/v1/hrm', 'org/hrm'])
export class HrmAnalyticsController {
  // Explicit @Inject tokens — Vitest compiles via esbuild without decorator metadata.
  constructor(
    @Inject(HrmAnalyticsService) private readonly analytics: HrmAnalyticsService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  @Get('analytics/dashboard')
  async getDashboard(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('month') month?: string,
  ) {
    return this.analytics.getDashboard(await this.viewer(user), month);
  }

  @Get('privacy/status')
  async getPrivacyStatus(@CurrentUser() user: RequestViewer | undefined) {
    return this.analytics.getPrivacyStatus(await this.viewer(user));
  }

  @Get('privacy/export')
  async exportPersonalData(@CurrentUser() user: RequestViewer | undefined) {
    return this.analytics.exportPersonalData(await this.viewer(user));
  }

  @Post('privacy/deletion-request')
  async requestDeletion(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.analytics.requestAccountDeletion(await this.viewer(user), body);
  }

  @Delete('privacy/deletion-request')
  async cancelDeletion(@CurrentUser() user: RequestViewer | undefined) {
    return this.analytics.cancelAccountDeletion(await this.viewer(user));
  }

  @Get('privacy/governance')
  async getGovernance(@CurrentUser() user: RequestViewer | undefined) {
    return this.analytics.getGovernanceOverview(await this.viewer(user));
  }

  @Patch('privacy/legal-hold/:userId')
  async setLegalHold(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('userId') userId: string,
    @Body() body: unknown,
  ) {
    return this.analytics.setLegalHold(await this.viewer(user), userId, body);
  }

  @Post('privacy/purge-expired')
  async purgeExpired(@CurrentUser() user: RequestViewer | undefined) {
    return this.analytics.purgeExpiredData(await this.viewer(user));
  }
}
