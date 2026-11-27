import { Body, Controller, Get, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../iam/current-user.decorator';
import type { RequestViewer } from '../iam/iam.service';
import { AbilitiesFactory } from './abilities.factory';
import { HrmPayrollService } from './hrm-payroll.service';

@Controller('org/hrm/payroll')
export class HrmPayrollController {
  // Explicit @Inject tokens — Vitest compiles via esbuild without decorator metadata.
  constructor(
    @Inject(HrmPayrollService) private readonly payroll: HrmPayrollService,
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
  async generate(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.payroll.generatePayroll(await this.viewer(user), body);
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
  async updateStatus(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('month') month: string,
    @Body() body: unknown,
  ) {
    return this.payroll.updatePayrollStatus(await this.viewer(user), month, body);
  }
}
