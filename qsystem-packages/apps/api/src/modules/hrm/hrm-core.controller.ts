import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../../iam/current-user.decorator';
import type { RequestViewer } from '../../iam/iam.service';
import { AbilitiesFactory } from '../../org/abilities.factory';
import { HrmCoreService } from './hrm-core.service';

@Controller()
export class HrmCoreController {
  constructor(
    @Inject(HrmCoreService) private readonly hrmCore: HrmCoreService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  @Get(['api/v1/hrm/leaves', 'org/leaves'])
  async listLeaves(@CurrentUser() user: RequestViewer | undefined) {
    return this.hrmCore.listLeaves(await this.viewer(user));
  }

  @Post(['api/v1/hrm/leaves', 'org/leaves'])
  async createLeave(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.hrmCore.createLeave(await this.viewer(user), body);
  }

  @Patch(['api/v1/hrm/leaves/:id', 'org/leaves/:id'])
  async reviewLeave(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.hrmCore.reviewLeave(await this.viewer(user), id, body);
  }

  @Get(['api/v1/hrm/events', 'org/events'])
  async listCalendarEvents(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.hrmCore.listCalendarEvents(await this.viewer(user), from, to);
  }

  @Post(['api/v1/hrm/events', 'org/events'])
  async createCalendarEvent(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.hrmCore.createCalendarEvent(await this.viewer(user), body);
  }

  @Patch(['api/v1/hrm/events/:id', 'org/events/:id'])
  async updateCalendarEvent(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.hrmCore.updateCalendarEvent(await this.viewer(user), id, body);
  }

  @Delete(['api/v1/hrm/events/:id', 'org/events/:id'])
  async deleteCalendarEvent(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.hrmCore.deleteCalendarEvent(await this.viewer(user), id);
  }

  @Get(['api/v1/hrm/attendance', 'org/attendance'])
  async listAttendance(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('date') date?: string,
  ) {
    return this.hrmCore.listAttendance(await this.viewer(user), date);
  }

  // Legacy simple check-in/out; /api/v1/hrm/attendance/check-in|check-out is served by HrmAttendanceController
  @Post('org/attendance/check-in')
  async attendanceCheckIn(@CurrentUser() user: RequestViewer | undefined) {
    return this.hrmCore.attendanceCheckIn(await this.viewer(user));
  }

  @Post('org/attendance/check-out')
  async attendanceCheckOut(@CurrentUser() user: RequestViewer | undefined) {
    return this.hrmCore.attendanceCheckOut(await this.viewer(user));
  }
}
