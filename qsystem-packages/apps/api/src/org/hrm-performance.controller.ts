import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../iam/current-user.decorator';
import type { RequestViewer } from '../iam/iam.service';
import { AbilitiesFactory } from './abilities.factory';
import { HrmPerformanceService } from './hrm-performance.service';

@Controller(['api/v1/hrm', 'org/hrm'])
export class HrmPerformanceController {
  // Explicit @Inject tokens — Vitest compiles via esbuild without decorator metadata.
  constructor(
    @Inject(HrmPerformanceService) private readonly performance: HrmPerformanceService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  // ---- Performance Review Cycles ----

  @Get('performance/cycles')
  async listCycles(@CurrentUser() user: RequestViewer | undefined) {
    return this.performance.listReviewCycles(await this.viewer(user));
  }

  @Post('performance/cycles')
  async createCycle(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.performance.createReviewCycle(await this.viewer(user), body);
  }

  @Patch('performance/cycles/:id')
  async updateCycle(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.performance.updateReviewCycle(await this.viewer(user), id, body);
  }

  @Delete('performance/cycles/:id')
  async deleteCycle(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.performance.deleteReviewCycle(await this.viewer(user), id);
  }

  // ---- Reviews, KPI/OKR Goals & 360 Feedback ----

  @Get('performance/reviews')
  async listReviews(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('cycleId') cycleId?: string,
  ) {
    return this.performance.listReviews(await this.viewer(user), cycleId);
  }

  @Patch('performance/reviews/:id')
  async updateReview(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.performance.updateReview(await this.viewer(user), id, body);
  }

  @Post('performance/reviews/:id/goals')
  async addGoal(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.performance.addGoal(await this.viewer(user), id, body);
  }

  @Patch('performance/goals/:goalId')
  async updateGoal(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('goalId') goalId: string,
    @Body() body: unknown,
  ) {
    return this.performance.updateGoal(await this.viewer(user), goalId, body);
  }

  @Delete('performance/goals/:goalId')
  async deleteGoal(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('goalId') goalId: string,
  ) {
    return this.performance.deleteGoal(await this.viewer(user), goalId);
  }

  @Post('performance/reviews/:id/feedback-360')
  async submitPeerFeedback(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.performance.submitPeerFeedback(await this.viewer(user), id, body);
  }

  // ---- Internal Training Courses & Enrollments ----

  @Get('training/courses')
  async listCourses(@CurrentUser() user: RequestViewer | undefined) {
    return this.performance.listCourses(await this.viewer(user));
  }

  @Post('training/courses')
  async createCourse(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.performance.createCourse(await this.viewer(user), body);
  }

  @Patch('training/courses/:id')
  async updateCourse(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.performance.updateCourse(await this.viewer(user), id, body);
  }

  @Delete('training/courses/:id')
  async deleteCourse(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.performance.deleteCourse(await this.viewer(user), id);
  }

  @Post('training/courses/:id/enroll')
  async enrollCourse(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.performance.enrollCourse(await this.viewer(user), id, body);
  }

  @Patch('training/enrollments/:id')
  async updateEnrollment(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.performance.updateEnrollment(await this.viewer(user), id, body);
  }

  @Delete('training/enrollments/:id')
  async deleteEnrollment(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.performance.deleteEnrollment(await this.viewer(user), id);
  }
}
