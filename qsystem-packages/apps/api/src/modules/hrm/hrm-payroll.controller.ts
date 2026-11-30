import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../../iam';
import type { RequestViewer } from '../../iam';
import { BackgroundJobsService } from '../../infrastructure/queue/background-jobs.service';
import { Idempotent } from '../../infrastructure/http/idempotent.decorator';
import { AbilitiesFactory } from '../../common/abilities.factory';
import { HrmPayrollService } from './hrm-payroll.service';

@Controller(['api/v1/hrm/payroll', 'org/hrm/payroll'])
export class HrmPayrollController {
  // Explicit @Inject tokens — Vitest compiles via esbuild without decorator metadata.
  constructor(
    @Inject(HrmPayrollService) private readonly payroll: HrmPayrollService,
    @Inject(BackgroundJobsService) private readonly jobs: BackgroundJobsService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  @Get()
  async getByMonth(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('month') month?: string,
  ) {
    return this.payroll.getPayrollByMonth(await this.viewer(user), month);
  }

  @Post('generate')
  @Idempotent()
  async generate(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.payroll.generatePayroll(await this.viewer(user), body);
  }

  /**
   * Non-blocking payroll generation for large organizations:
   * enqueues a durable `PAYROLL_CALCULATE` background job (`202 Accepted`)
   * processed by `apps/worker` and trackable via `GET /api/v1/jobs/:id`.
   */
  @Post('generate-async')
  @Idempotent()
  @HttpCode(HttpStatus.ACCEPTED)
  async generateAsync(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    const resolved = await this.viewer(user);
    return this.jobs.enqueue(resolved, {
      type: 'PAYROLL_CALCULATE',
      payload: (body && typeof body === 'object' ? body : {}) as Record<string, unknown>,
    });
  }

  @Patch('payslips/:id')
  async updatePayslip(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.payroll.updatePayslip(await this.viewer(user), id, body);
  }

  @Patch(':month/status')
  @Idempotent()
  async updateStatus(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('month') month: string,
    @Body() body: unknown,
  ) {
    return this.payroll.updatePayrollStatus(await this.viewer(user), month, body);
  }
}
