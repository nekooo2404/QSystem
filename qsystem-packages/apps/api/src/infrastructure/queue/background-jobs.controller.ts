import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Param, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../../iam/current-user.decorator';
import type { RequestViewer } from '../../iam/iam.service';
import { AbilitiesFactory } from '../../org/abilities.factory';
import { Idempotent } from '../http/idempotent.decorator';
import { BackgroundJobsService } from './background-jobs.service';

@Controller('api/v1/jobs')
export class BackgroundJobsController {
  constructor(
    @Inject(BackgroundJobsService) private readonly jobs: BackgroundJobsService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  @Get('queue/metrics')
  async queueMetrics(@CurrentUser() user: RequestViewer | undefined) {
    return this.jobs.getQueueMetrics(await this.viewer(user));
  }

  @Get('dead-letter')
  async listDeadLetters(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('limit') limit?: string,
  ) {
    return this.jobs.listDeadLetters(await this.viewer(user), limit);
  }

  @Post('dead-letter/:id/retry')
  async retryDeadJob(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.jobs.retryDeadJob(await this.viewer(user), id);
  }

  @Post('outbox/dead-letter/:id/retry')
  async retryDeadDomainEvent(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.jobs.retryDeadDomainEvent(await this.viewer(user), id);
  }

  @Get()
  async list(
    @CurrentUser() user: RequestViewer | undefined,
    @Query() query: { cursor?: string; limit?: string; status?: string },
  ) {
    return this.jobs.list(await this.viewer(user), query);
  }

  @Post()
  @Idempotent()
  @HttpCode(HttpStatus.ACCEPTED)
  async enqueue(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.jobs.enqueue(await this.viewer(user), body);
  }

  @Get(':id')
  async getById(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.jobs.getById(await this.viewer(user), id);
  }
}
