import { Body, Controller, Delete, Get, Inject, Param, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../iam/current-user.decorator';
import type { RequestViewer } from '../iam/iam.service';
import { AbilitiesFactory } from '../org/abilities.factory';
import { SocialExtrasService } from './social-extras.service';

@Controller('social')
export class SocialExtrasController {
  // Explicit @Inject tokens — Vitest compiles via esbuild without decorator metadata.
  constructor(
    @Inject(SocialExtrasService) private readonly extras: SocialExtrasService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  @Get('stories')
  async listStories(@CurrentUser() user: RequestViewer | undefined) {
    return this.extras.listStories(await this.viewer(user));
  }

  @Post('stories')
  async createStory(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.extras.createStory(await this.viewer(user), body);
  }

  @Post('stories/:id/view')
  async markStoryViewed(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.extras.markStoryViewed(await this.viewer(user), id);
  }

  @Delete('stories/:id')
  async deleteStory(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.extras.deleteStory(await this.viewer(user), id);
  }

  @Post('polls/:id/vote')
  async votePoll(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.extras.votePoll(await this.viewer(user), id, body);
  }

  @Get('events')
  async listEvents(@CurrentUser() user: RequestViewer | undefined) {
    return this.extras.listEvents(await this.viewer(user));
  }

  @Post('events')
  async createEvent(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.extras.createEvent(await this.viewer(user), body);
  }

  @Post('events/:id/rsvp')
  async rsvpEvent(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.extras.rsvpEvent(await this.viewer(user), id, body);
  }

  @Delete('events/:id')
  async deleteEvent(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.extras.deleteEvent(await this.viewer(user), id);
  }

  @Get('birthdays')
  async listBirthdays(@CurrentUser() user: RequestViewer | undefined, @Query('days') days?: string) {
    const parsed = days ? Math.min(Math.max(Number(days) || 14, 1), 60) : 14;
    return this.extras.listUpcomingBirthdays(await this.viewer(user), parsed);
  }
}
