import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../iam/current-user.decorator';
import type { RequestViewer } from '../iam/iam.service';
import { AbilitiesFactory } from '../org/abilities.factory';
import { SocialChatService } from './social-chat.service';

@Controller(['api/v1/social/chat', 'social/chat'])
export class SocialChatController {
  // Explicit @Inject tokens — Vitest compiles via esbuild without decorator metadata.
  constructor(
    @Inject(SocialChatService) private readonly chat: SocialChatService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  @Get('conversations')
  async listConversations(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('archived') archived?: string,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.chat.listConversations(await this.viewer(user), {
      archived: archived === 'true' || archived === '1',
      q,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Post('conversations')
  async createConversation(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.chat.createConversation(await this.viewer(user), body);
  }

  @Post('conversations/:id/members')
  async addMembers(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.chat.addMembers(await this.viewer(user), id, body);
  }

  @Get('conversations/:id/messages')
  async listMessages(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Query('limit') limit?: string,
    @Query('before') before?: string,
  ) {
    return this.chat.listMessages(await this.viewer(user), id, {
      limit: limit ? Number(limit) : undefined,
      before,
    });
  }

  @Post('conversations/:id/messages')
  async sendMessage(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.chat.sendMessage(await this.viewer(user), id, body);
  }

  @Post('conversations/:id/read')
  async markRead(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.chat.markRead(await this.viewer(user), id);
  }

  @Patch('conversations/:id/archive')
  async setArchived(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.chat.setConversationArchived(await this.viewer(user), id, body);
  }

  @Delete('conversations/:id/history')
  async clearHistory(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.chat.clearConversationHistory(await this.viewer(user), id);
  }

  @Delete('messages/:id')
  async deleteMessage(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Query('mode') mode?: string,
  ) {
    return this.chat.deleteMessage(await this.viewer(user), id, mode);
  }

  @Get('friends-presence')
  async listFriendsPresence(@CurrentUser() user: RequestViewer | undefined) {
    return this.chat.listFriendsPresence(await this.viewer(user));
  }
}
