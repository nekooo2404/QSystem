import { Body, Controller, Get, Inject, Param, Post, Query } from '@nestjs/common';
import type { AssetStatus } from '@prisma/client';
import { AbilitiesFactory } from '../../common/abilities.factory';
import { CurrentUser, type RequestViewer } from '../../iam';
import { AssetService } from './asset.service';

@Controller('api/v1/assets')
export class AssetController {
  constructor(
    @Inject(AssetService) private readonly assets: AssetService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  @Get()
  async listAssets(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('q') q?: string,
    @Query('status') status?: AssetStatus,
  ) {
    return this.assets.listAssets(await this.viewer(user), q, status);
  }

  @Get('sources')
  async listSources(@CurrentUser() user: RequestViewer | undefined) {
    return this.assets.listLinkableSources(await this.viewer(user));
  }

  @Post()
  async createAsset(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.assets.createAsset(await this.viewer(user), body);
  }

  @Post(':id/assign')
  async assignAsset(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.assets.assignAsset(await this.viewer(user), id, body);
  }

  @Post(':id/return')
  async returnAsset(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.assets.returnAsset(await this.viewer(user), id, body);
  }

  @Post(':id/maintenance')
  async addMaintenanceLog(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.assets.addMaintenanceLog(await this.viewer(user), id, body);
  }

  @Post('depreciation/run')
  async runDepreciation(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.assets.runMonthlyDepreciation(await this.viewer(user), body);
  }
}
