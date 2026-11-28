import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../../iam/current-user.decorator';
import type { RequestViewer } from '../../iam/iam.service';
import { AbilitiesFactory } from '../../org/abilities.factory';
import { Idempotent } from '../../infrastructure/http/idempotent.decorator';
import { CrmService } from './crm.service';

@Controller(['api/v1/crm', 'org/crm'])
export class CrmController {
  constructor(
    @Inject(CrmService) private readonly crm: CrmService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  @Get('customers')
  async listCustomers(
    @CurrentUser() user: RequestViewer | undefined,
    @Query() query: { q?: string; segment?: string; stage?: string; cursor?: string; limit?: string },
  ) {
    return this.crm.listCustomers(await this.viewer(user), query);
  }

  @Post('customers')
  @Idempotent()
  async createCustomer(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.crm.createCustomer(await this.viewer(user), body);
  }

  @Patch('customers/:id')
  async updateCustomer(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.crm.updateCustomer(await this.viewer(user), id, body);
  }

  @Delete('customers/:id')
  async deleteCustomer(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.crm.deleteCustomer(await this.viewer(user), id);
  }

  // Standardized /api/v1/crm/deals endpoints + legacy /org/crm/opportunities aliases
  @Get(['deals', 'opportunities'])
  async listDeals(
    @CurrentUser() user: RequestViewer | undefined,
    @Query() query: { q?: string; stage?: string; ownerId?: string; customerId?: string; cursor?: string; limit?: string },
  ) {
    return this.crm.listDeals(await this.viewer(user), query);
  }

  @Post(['deals', 'opportunities'])
  @Idempotent()
  async createDeal(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.crm.createDeal(await this.viewer(user), body);
  }

  @Patch(['deals/:id', 'opportunities/:id'])
  async updateDeal(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.crm.updateDeal(await this.viewer(user), id, body);
  }

  @Delete(['deals/:id', 'opportunities/:id'])
  async deleteDeal(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.crm.deleteDeal(await this.viewer(user), id);
  }

  @Get('contacts')
  async listContacts(
    @CurrentUser() user: RequestViewer | undefined,
    @Query() query: { q?: string; customerId?: string; contactRole?: string; channel?: string; cursor?: string; limit?: string },
  ) {
    return this.crm.listContacts(await this.viewer(user), query);
  }

  @Post('contacts')
  async createContact(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.crm.createContact(await this.viewer(user), body);
  }

  @Patch('contacts/:id')
  async updateContact(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.crm.updateContact(await this.viewer(user), id, body);
  }

  @Post('contacts/:id/interactions')
  async addContactInteraction(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.crm.addContactInteraction(await this.viewer(user), id, body);
  }

  @Delete('contacts/:id')
  async deleteContact(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.crm.deleteContact(await this.viewer(user), id);
  }
}
