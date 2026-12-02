import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import type {
  MarketingCampaignStatus,
  SalesInvoiceStatus,
  SalesOrderStatus,
  SalesQuoteStatus,
} from '@prisma/client';
import { AbilitiesFactory } from '../../common/abilities.factory';
import { CurrentUser, type RequestViewer } from '../../iam';
import { CrmSalesMarketingService } from './crm-sales-marketing.service';

@Controller(['api/v1/crm', 'org/crm'])
export class CrmSalesMarketingController {
  constructor(
    @Inject(CrmSalesMarketingService) private readonly service: CrmSalesMarketingService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  // ---- Marketing Campaigns ----

  @Get('campaigns')
  async listCampaigns(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('status') status?: MarketingCampaignStatus,
    @Query('q') q?: string,
  ) {
    return this.service.listCampaigns(await this.viewer(user), { status, q });
  }

  @Post('campaigns')
  async createCampaign(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.service.createCampaign(await this.viewer(user), body);
  }

  @Patch('campaigns/:id')
  async updateCampaign(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.service.updateCampaign(await this.viewer(user), id, body);
  }

  @Delete('campaigns/:id')
  async deleteCampaign(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.service.deleteCampaign(await this.viewer(user), id);
  }

  // ---- Sales Quotes ----

  @Get('quotes')
  async listQuotes(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('status') status?: SalesQuoteStatus,
    @Query('q') q?: string,
  ) {
    return this.service.listQuotes(await this.viewer(user), { status, q });
  }

  @Post('quotes')
  async createQuote(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.service.createQuote(await this.viewer(user), body);
  }

  @Patch('quotes/:id')
  async updateQuote(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.service.updateQuote(await this.viewer(user), id, body);
  }

  @Post('quotes/:id/convert-to-order')
  async convertQuoteToOrder(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.service.convertQuoteToOrder(await this.viewer(user), id);
  }

  // ---- Sales Orders ----

  @Get('orders')
  async listOrders(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('status') status?: SalesOrderStatus,
    @Query('q') q?: string,
  ) {
    return this.service.listOrders(await this.viewer(user), { status, q });
  }

  @Post('orders')
  async createOrder(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.service.createOrder(await this.viewer(user), body);
  }

  @Patch('orders/:id/status')
  async updateOrderStatus(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.service.updateOrderStatus(await this.viewer(user), id, body);
  }

  @Post('orders/:id/create-invoice')
  async createInvoiceFromOrder(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: { dueAt?: string | null } | undefined,
  ) {
    return this.service.createInvoiceFromOrder(await this.viewer(user), id, body);
  }

  // ---- Sales Invoices & Payments ----

  @Get('invoices')
  async listInvoices(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('status') status?: SalesInvoiceStatus,
    @Query('q') q?: string,
  ) {
    return this.service.listInvoices(await this.viewer(user), { status, q });
  }

  @Post('invoices')
  async createInvoice(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.service.createInvoice(await this.viewer(user), body);
  }

  @Post('invoices/:id/payments')
  async recordInvoicePayment(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.service.recordInvoicePayment(await this.viewer(user), id, body);
  }
}
