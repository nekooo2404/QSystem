import { Body, Controller, Delete, Get, Inject, Param, Post } from '@nestjs/common';
import { CurrentUser } from '../../iam/current-user.decorator';
import type { RequestViewer } from '../../iam/iam.service';
import { AbilitiesFactory } from '../../org/abilities.factory';
import { listWorkflowTemplates } from './workflow-engine';
import { WorkflowService } from './workflow.service';

@Controller('api/v1/workflow')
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

  @Get('templates')
  listTemplates() {
    return { templates: listWorkflowTemplates() };
  }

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
