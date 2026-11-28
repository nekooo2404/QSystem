import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../iam/current-user.decorator';
import type { RequestViewer } from '../iam/iam.service';
import { AbilitiesFactory } from './abilities.factory';
import { HrmRecruitmentService } from './hrm-recruitment.service';

@Controller(['api/v1/hrm', 'org/hrm'])
export class HrmRecruitmentController {
  // Explicit @Inject tokens — Vitest compiles via esbuild without decorator metadata.
  constructor(
    @Inject(HrmRecruitmentService) private readonly recruitment: HrmRecruitmentService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  // ---- Job Postings ----

  @Get('jobs')
  async listJobs(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('status') status?: string,
  ) {
    return this.recruitment.listJobs(await this.viewer(user), status);
  }

  @Post('jobs')
  async createJob(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.recruitment.createJob(await this.viewer(user), body);
  }

  @Patch('jobs/:id')
  async updateJob(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.recruitment.updateJob(await this.viewer(user), id, body);
  }

  @Delete('jobs/:id')
  async deleteJob(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.recruitment.deleteJob(await this.viewer(user), id);
  }

  // ---- Candidates ----

  @Get('candidates')
  async listCandidates(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('jobId') jobId?: string,
    @Query('stage') stage?: string,
  ) {
    return this.recruitment.listCandidates(await this.viewer(user), jobId, stage);
  }

  @Post('candidates')
  async createCandidate(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.recruitment.createCandidate(await this.viewer(user), body);
  }

  @Patch('candidates/:id')
  async updateCandidate(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.recruitment.updateCandidate(await this.viewer(user), id, body);
  }

  @Delete('candidates/:id')
  async deleteCandidate(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.recruitment.deleteCandidate(await this.viewer(user), id);
  }

  // ---- Interviews ----

  @Get('interviews')
  async listInterviews(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('candidateId') candidateId?: string,
  ) {
    return this.recruitment.listInterviews(await this.viewer(user), candidateId);
  }

  @Post('interviews')
  async createInterview(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.recruitment.createInterview(await this.viewer(user), body);
  }

  @Patch('interviews/:id')
  async updateInterview(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.recruitment.updateInterview(await this.viewer(user), id, body);
  }

  // ---- Onboarding & Offboarding ----

  @Get('onboarding')
  async listOnboarding(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('type') type?: string,
  ) {
    return this.recruitment.listOnboardingPlans(await this.viewer(user), type);
  }

  @Post('onboarding')
  async createOnboarding(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.recruitment.createOnboardingPlan(await this.viewer(user), body);
  }

  @Patch('onboarding/:id')
  async updateOnboarding(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.recruitment.updateOnboardingPlan(await this.viewer(user), id, body);
  }

  @Delete('onboarding/:id')
  async deleteOnboarding(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.recruitment.deleteOnboardingPlan(await this.viewer(user), id);
  }

  @Post('onboarding/:id/tasks')
  async addOnboardingTask(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.recruitment.addOnboardingTask(await this.viewer(user), id, body);
  }

  @Patch('onboarding/tasks/:taskId')
  async toggleOnboardingTask(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('taskId') taskId: string,
    @Body() body: unknown,
  ) {
    return this.recruitment.toggleOnboardingTask(await this.viewer(user), taskId, body);
  }

  @Delete('onboarding/tasks/:taskId')
  async deleteOnboardingTask(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('taskId') taskId: string,
  ) {
    return this.recruitment.deleteOnboardingTask(await this.viewer(user), taskId);
  }
}
