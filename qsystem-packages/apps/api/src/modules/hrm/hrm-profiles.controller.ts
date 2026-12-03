import { Body, Controller, Delete, Get, Inject, Param, Patch, Post } from '@nestjs/common';
import { CurrentUser } from '../../iam';
import type { RequestViewer } from '../../iam';
import { AbilitiesFactory } from '../../common/abilities.factory';
import { HrmProfilesService } from './hrm-profiles.service';

@Controller(['api/v1/hrm', 'org/hrm'])
export class HrmProfilesController {
  // Explicit @Inject tokens — Vitest compiles via esbuild without decorator metadata.
  constructor(
    @Inject(HrmProfilesService) private readonly hrm: HrmProfilesService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  @Get('org-chart')
  async getOrgChart(@CurrentUser() user: RequestViewer | undefined) {
    return this.hrm.getOrgChart(await this.viewer(user));
  }

  @Get('profiles/:userId')
  async getEmployeeDetail(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('userId') userId: string,
  ) {
    return this.hrm.getEmployeeDetail(await this.viewer(user), userId);
  }

  @Patch('profiles/:userId')
  async updateEmployeeProfile(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('userId') userId: string,
    @Body() body: unknown,
  ) {
    return this.hrm.updateEmployeeProfile(await this.viewer(user), userId, body);
  }

  @Post('profiles/:userId/contracts')
  async createContract(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('userId') userId: string,
    @Body() body: unknown,
  ) {
    return this.hrm.createContract(await this.viewer(user), userId, body);
  }

  @Patch('contracts/:id')
  async updateContractStatus(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.hrm.updateContractStatus(await this.viewer(user), id, body);
  }

  @Post('profiles/:userId/documents')
  async addDocument(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('userId') userId: string,
    @Body() body: unknown,
  ) {
    return this.hrm.addDocument(await this.viewer(user), userId, body);
  }

  @Post('profiles/:userId/documents/presign')
  async presignDocument(@CurrentUser() user: RequestViewer | undefined, @Param('userId') userId: string, @Body() body: unknown) {
    return this.hrm.presignDocument(await this.viewer(user), userId, body);
  }

  @Get('documents/:id/download')
  async downloadDocument(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.hrm.downloadDocument(await this.viewer(user),id);
  }

  @Delete('documents/:id')
  async deleteDocument(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.hrm.deleteDocument(await this.viewer(user), id);
  }
}
