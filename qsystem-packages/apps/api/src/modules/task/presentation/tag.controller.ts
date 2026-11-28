import { Body, Controller, Delete, Get, Inject, Param, Patch, Post } from '@nestjs/common';
import { CurrentUser } from '../../../iam/current-user.decorator';
import type { RequestViewer } from '../../../iam/iam.service';
import { AbilitiesFactory } from '../../../org/abilities.factory';
import { TagService } from '../application/tag.service';

@Controller(['api/v1/tags', 'org/tags'])
export class TagController {
  constructor(
    @Inject(TagService) private readonly tags: TagService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  @Get()
  async listTags(@CurrentUser() user: RequestViewer | undefined) {
    return this.tags.listTags(await this.viewer(user));
  }

  @Post()
  async createTag(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.tags.createTag(await this.viewer(user), body);
  }

  @Patch(':id')
  async updateTag(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.tags.updateTag(await this.viewer(user), id, body);
  }

  @Delete(':id')
  async deleteTag(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.tags.deleteTag(await this.viewer(user), id);
  }
}
