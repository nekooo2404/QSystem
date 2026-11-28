import { Body, Controller, Delete, Get, Inject, Param, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../iam/current-user.decorator';
import type { RequestViewer } from '../iam/iam.service';
import { AbilitiesFactory } from './abilities.factory';
import { HrmAttendanceService } from './hrm-attendance.service';

@Controller(['api/v1/hrm', 'org/hrm'])
export class HrmAttendanceController {
  // Explicit @Inject tokens — Vitest compiles via esbuild without decorator metadata.
  constructor(
    @Inject(HrmAttendanceService) private readonly attendance: HrmAttendanceService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  @Get('shifts')
  async listShifts() {
    return this.attendance.listShifts();
  }

  @Post('shifts')
  async createShift(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.attendance.createShift(await this.viewer(user), body);
  }

  @Delete('shifts/:id')
  async deleteShift(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.attendance.deleteShift(await this.viewer(user), id);
  }

  @Post('attendance/check-in')
  async checkIn(@CurrentUser() user: RequestViewer | undefined) {
    return this.attendance.checkInWithShift(await this.viewer(user));
  }

  @Post('attendance/check-out')
  async checkOut(@CurrentUser() user: RequestViewer | undefined) {
    return this.attendance.checkOutWithShift(await this.viewer(user));
  }

  @Get('overtime')
  async listOvertime(@CurrentUser() user: RequestViewer | undefined) {
    return this.attendance.listOvertimeRequests(await this.viewer(user));
  }

  @Post('overtime')
  async createOvertime(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.attendance.createOvertimeRequest(await this.viewer(user), body);
  }

  @Post('overtime/:id/review')
  async reviewOvertime(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.attendance.reviewOvertimeRequest(await this.viewer(user), id, body);
  }

  @Get('timesheet')
  async getMonthlyTimesheet(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('month') month?: string,
  ) {
    return this.attendance.getMonthlyTimesheet(await this.viewer(user), month);
  }
}
