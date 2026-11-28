import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../iam/current-user.decorator';
import type { RequestViewer } from '../iam/iam.service';
import { AbilitiesFactory } from './abilities.factory';
import { HrmLeaveService } from './hrm-leave.service';

@Controller(['api/v1/hrm', 'org/hrm'])
export class HrmLeaveController {
  // Explicit @Inject tokens — Vitest compiles via esbuild without decorator metadata.
  constructor(
    @Inject(HrmLeaveService) private readonly leave: HrmLeaveService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  @Get('leave/balances')
  async listAnnualBalances(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('year') year?: string,
  ) {
    return this.leave.listAnnualBalances(await this.viewer(user), year ? Number(year) : undefined);
  }

  @Patch('leave/balances/:userId')
  async updateAnnualBalance(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('userId') userId: string,
    @Body() body: unknown,
  ) {
    return this.leave.updateAnnualBalance(await this.viewer(user), userId, body);
  }

  @Get('holidays')
  async listHolidays(@Query('year') year?: string) {
    return this.leave.listHolidays(year ? Number(year) : undefined);
  }

  @Post('holidays')
  async createHoliday(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.leave.createHoliday(await this.viewer(user), body);
  }

  @Delete('holidays/:id')
  async deleteHoliday(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.leave.deleteHoliday(await this.viewer(user), id);
  }
}
