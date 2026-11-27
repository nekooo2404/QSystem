import type { IncomingMessage } from 'node:http';
import type { Response } from 'express';
import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import { CurrentUser } from '../iam/current-user.decorator';
import type { RequestViewer } from '../iam/iam.service';
import { Public } from '../iam/jwt-auth.guard';
import { AbilitiesFactory } from '../org/abilities.factory';
import { SocialService } from './social.service';

@Controller('social')
export class SocialController {
  // Explicit @Inject tokens — Vitest compiles via esbuild without decorator metadata.
  constructor(
    @Inject(SocialService) private readonly social: SocialService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  @Get('posts')
  async listPosts(
    @CurrentUser() user: RequestViewer | undefined,
    @Query() query: Record<string, unknown>,
  ) {
    return this.social.listPosts(await this.viewer(user), query);
  }

  @Get('trash')
  async listTrash(@CurrentUser() user: RequestViewer | undefined) {
    return this.social.listTrash(await this.viewer(user));
  }

  @Get('hashtags')
  async listHashtags(@CurrentUser() user: RequestViewer | undefined) {
    return this.social.listHashtags(await this.viewer(user));
  }

  @Get('mentions')
  async searchMentions(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('q') q?: string,
  ) {
    return this.social.searchMentions(await this.viewer(user), q);
  }

  @Get('albums')
  async listAlbums(@CurrentUser() user: RequestViewer | undefined) {
    return this.social.listAlbums(await this.viewer(user));
  }

  @Post('albums')
  async createAlbum(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.social.createAlbum(await this.viewer(user), body);
  }

  @Post('media/presign')
  async presignMedia(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.social.presignMedia(await this.viewer(user), body);
  }

  @Put('media/:id/upload')
  async uploadLocalMedia(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Req() req: IncomingMessage,
  ) {
    return this.social.uploadLocalMedia(await this.viewer(user), id, req);
  }

  @Public()
  @Get('media/:id/content')
  async streamLocalMedia(@Param('id') id: string, @Res() res: Response) {
    const file = await this.social.getLocalMediaStream(id);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    file.stream.pipe(res);
  }

  @Post('posts')
  async createPost(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.social.createPost(await this.viewer(user), body);
  }

  @Patch('posts/:id')
  async updatePost(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.social.updatePost(await this.viewer(user), id, body);
  }

  @Delete('posts/:id')
  async deletePost(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Query('permanent') permanent?: string,
  ) {
    return this.social.deletePost(await this.viewer(user), id, permanent === 'true');
  }

  @Post('posts/:id/restore')
  async restorePost(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.social.restorePost(await this.viewer(user), id);
  }

  @Post('posts/:id/like')
  async toggleLike(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.social.toggleLike(await this.viewer(user), id);
  }

  @Post('posts/:id/react')
  async reactPost(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.social.reactPost(await this.viewer(user), id, body);
  }

  @Post('posts/:id/comments')
  async addComment(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.social.addComment(await this.viewer(user), id, body);
  }

  @Post('posts/:id/save')
  async toggleSave(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.social.toggleSave(await this.viewer(user), id);
  }

  @Post('posts/:id/hide')
  async toggleHide(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.social.toggleHide(await this.viewer(user), id);
  }

  @Get('saved')
  async listSaved(@CurrentUser() user: RequestViewer | undefined) {
    return this.social.listSavedIds(await this.viewer(user));
  }

  @Get('hidden')
  async listHidden(@CurrentUser() user: RequestViewer | undefined) {
    return this.social.listHiddenIds(await this.viewer(user));
  }

  @Get('profiles/:userId')
  async getProfile(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('userId') userId: string,
  ) {
    return this.social.getProfile(await this.viewer(user), userId);
  }

  @Patch('profile')
  async updateProfile(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.social.updateProfile(await this.viewer(user), body);
  }

  @Post('users/:userId/follow')
  async toggleFollow(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('userId') userId: string,
  ) {
    return this.social.toggleFollow(await this.viewer(user), userId);
  }

  @Get('following')
  async listFollowing(@CurrentUser() user: RequestViewer | undefined) {
    return this.social.listFollowingIds(await this.viewer(user));
  }

  @Get('friends')
  async listFriends(@CurrentUser() user: RequestViewer | undefined) {
    return this.social.listFriends(await this.viewer(user));
  }

  @Post('friends/request/:userId')
  async sendFriendRequest(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('userId') userId: string,
  ) {
    return this.social.sendFriendRequest(await this.viewer(user), userId);
  }

  @Post('friends/:friendshipId/respond')
  async respondFriendRequest(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('friendshipId') friendshipId: string,
    @Body() body: unknown,
  ) {
    return this.social.respondFriendRequest(await this.viewer(user), friendshipId, body);
  }

  @Delete('friends/:userId')
  async removeFriend(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('userId') userId: string,
  ) {
    return this.social.removeFriend(await this.viewer(user), userId);
  }

  @Get('groups')
  async listGroups(@CurrentUser() user: RequestViewer | undefined) {
    return this.social.listGroups(await this.viewer(user));
  }

  @Get('groups/:id')
  async getGroup(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.social.getGroup(await this.viewer(user), id);
  }

  @Post('groups')
  async createGroup(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.social.createGroup(await this.viewer(user), body);
  }

  @Post('groups/:id/join')
  async joinGroup(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.social.joinGroup(await this.viewer(user), id);
  }

  @Post('groups/:id/members')
  async addGroupMember(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.social.addGroupMember(await this.viewer(user), id, body);
  }

  @Post('groups/:id/members/:userId/respond')
  async respondGroupJoin(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Param('userId') userId: string,
    @Body() body: unknown,
  ) {
    return this.social.respondGroupJoin(await this.viewer(user), id, userId, body);
  }

  @Delete('groups/:id/leave')
  async leaveGroup(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.social.leaveGroup(await this.viewer(user), id);
  }

  @Delete('groups/:id')
  async deleteGroup(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.social.deleteGroup(await this.viewer(user), id);
  }
}
