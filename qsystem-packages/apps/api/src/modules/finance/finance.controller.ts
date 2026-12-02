import { Body, Controller, Get, Inject, Param, Post, Query } from '@nestjs/common';
import type { CashVoucherStatus, CashVoucherType } from '@prisma/client';
import { AbilitiesFactory } from '../../common/abilities.factory';
import { CurrentUser, type RequestViewer } from '../../iam';
import { FinanceService } from './finance.service';

@Controller('api/v1/finance')
export class FinanceController {
  constructor(
    @Inject(FinanceService) private readonly finance: FinanceService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  @Get('accounts')
  async listAccounts(@CurrentUser() user: RequestViewer | undefined) {
    return this.finance.listAccounts(await this.viewer(user));
  }

  @Post('accounts')
  async createAccount(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.finance.createAccount(await this.viewer(user), body);
  }

  @Get('vouchers')
  async listVouchers(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('type') type?: CashVoucherType,
    @Query('status') status?: CashVoucherStatus,
  ) {
    return this.finance.listVouchers(await this.viewer(user), type, status);
  }

  @Post('vouchers')
  async createVoucher(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.finance.createVoucher(await this.viewer(user), body);
  }

  @Post('vouchers/:id/approve')
  async approveVoucher(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.finance.approveVoucher(await this.viewer(user), id);
  }

  @Post('vouchers/:id/post')
  async postVoucher(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.finance.postVoucher(await this.viewer(user), id);
  }

  @Post('vouchers/:id/cancel')
  async cancelVoucher(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.finance.cancelVoucher(await this.viewer(user), id);
  }

  @Get('sources')
  async listSources(@CurrentUser() user: RequestViewer | undefined) {
    return this.finance.listLinkableSources(await this.viewer(user));
  }

  @Post('links/flow-requests/:requestId')
  async linkFlowRequest(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('requestId') requestId: string,
    @Body() body: unknown,
  ) {
    return this.finance.createVoucherFromFlowRequest(await this.viewer(user), requestId, body);
  }

  @Post('links/sales-invoices/:invoiceId')
  async linkSalesInvoice(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('invoiceId') invoiceId: string,
    @Body() body: unknown,
  ) {
    return this.finance.createVoucherFromSalesInvoice(await this.viewer(user), invoiceId, body);
  }

  @Post('links/purchase-orders/:poId')
  async linkPurchaseOrder(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('poId') poId: string,
    @Body() body: unknown,
  ) {
    return this.finance.createVoucherFromPurchaseOrder(await this.viewer(user), poId, body);
  }

  @Post('links/payroll-periods/:periodId')
  async linkPayrollPeriod(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('periodId') periodId: string,
    @Body() body: unknown,
  ) {
    return this.finance.createVoucherFromPayrollPeriod(await this.viewer(user), periodId, body);
  }
}
