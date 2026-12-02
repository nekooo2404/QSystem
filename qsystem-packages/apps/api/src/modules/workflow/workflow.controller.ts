import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import type { FlowCategory, FlowRequestStatus } from '@prisma/client';
import { CurrentUser } from '../../iam';
import type { RequestViewer } from '../../iam';
import { AbilitiesFactory } from '../../common/abilities.factory';
import { listWorkflowTemplates } from './workflow-engine';
import { WorkflowService } from './workflow.service';

@Controller(['api/v1/workflow', 'api/v1/flow'])
export class WorkflowController {
  constructor(
    @Inject(WorkflowService) private readonly workflow: WorkflowService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  // ---- Legacy static templates (preserved for backward compatibility) ----

  @Get('templates')
  listTemplates() {
    return { templates: listWorkflowTemplates() };
  }

  // ---- Dynamic Workflow Definitions (QFlow Builder) ----

  @Get('definitions')
  async listDefinitions(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('activeOnly') activeOnly?: string,
  ) {
    return this.workflow.listDefinitions(await this.viewer(user), activeOnly === 'true');
  }

  @Post('definitions')
  async createDefinition(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.workflow.createDefinition(await this.viewer(user), body);
  }

  @Patch('definitions/:id')
  async updateDefinition(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.workflow.updateDefinition(await this.viewer(user), id, body);
  }

  @Delete('definitions/:id')
  async deleteDefinition(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.workflow.deleteDefinition(await this.viewer(user), id);
  }

  // ---- Generic Approval Requests (QFlow Portal) ----

  @Get('requests')
  async listRequests(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('scope') scope?: 'mine' | 'pending_approval' | 'all',
    @Query('status') status?: FlowRequestStatus,
    @Query('category') category?: FlowCategory,
    @Query('q') q?: string,
  ) {
    return this.workflow.listRequests(await this.viewer(user), {
      scope,
      status,
      category,
      q,
    });
  }

  @Get('requests/:id')
  async getRequest(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.workflow.getRequest(await this.viewer(user), id);
  }

  @Post('requests')
  async createRequest(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.workflow.createRequest(await this.viewer(user), body);
  }

  @Post('requests/:id/decide')
  async decideRequest(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.workflow.decideRequest(await this.viewer(user), id, body);
  }

  // ---- Approval Delegations ----

  @Get('delegations')
  async listDelegations(@CurrentUser() user: RequestViewer | undefined) {
    return this.workflow.listDelegations(await this.viewer(user));
  }

  @Post('delegations')
  async createDelegation(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.workflow.createDelegation(await this.viewer(user), body);
  }

  @Delete('delegations/:id')
  async deleteDelegation(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.workflow.deleteDelegation(await this.viewer(user), id);
  }
}
