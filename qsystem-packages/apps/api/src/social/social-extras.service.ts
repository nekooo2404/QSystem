import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { SocialEventRsvpStatus } from '@prisma/client';
import {
  CreateSocialEventSchema,
  CreateSocialStorySchema,
  RsvpSocialEventSchema,
  VoteSocialPollSchema,
} from '@qsystem/contracts';
import { AuditService } from '../common/audit.service';
import { PrismaService, type ScopeViewer } from '../prisma/prisma.service';
import { SocialMediaAdapter } from './social-media.adapter';
import { formatPoll, type SocialPollDto } from './social.service';

const STORY_TTL_MS = 24 * 60 * 60 * 1000;

interface SafeParseSchema<T> {
  safeParse(
    input: unknown,
  ): { success: true; data: T } | { success: false; error: { issues: unknown } };
}

function parseOrBadRequest<T>(schema: SafeParseSchema<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new HttpException(
      { code: 'INVALID_INPUT', message: 'Validation failed', details: result.error.issues },
      HttpStatus.BAD_REQUEST,
    );
  }
  return result.data;
}

export interface SocialStoryDto {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl: string | null;
  caption: string | null;
  background: string | null;
  media: {
    id: string;
    kind: 'IMAGE' | 'VIDEO' | 'FILE';
    url: string;
    thumbnailUrl: string | null;
    fileName: string;
  } | null;
  viewedByMe: boolean;
  viewCount: number;
  viewers: Array<{ userId: string; name: string; avatarUrl: string | null; viewedAt: string }>;
  expiresAt: string;
  createdAt: string;
}

export interface SocialEventDto {
  id: string;
  organizerId: string;
  organizerName: string;
  title: string;
  description: string | null;
  location: string | null;
  coverUrl: string | null;
  departmentId: string | null;
  departmentName: string | null;
  groupId: string | null;
  groupName: string | null;
  startsAt: string;
  endsAt: string | null;
  goingCount: number;
  interestedCount: number;
  myRsvp: SocialEventRsvpStatus | null;
  attendees: Array<{ userId: string; name: string; avatarUrl: string | null; status: SocialEventRsvpStatus }>;
  createdAt: string;
}

export interface SocialBirthdayDto {
  userId: string;
  name: string;
  avatarUrl: string | null;
  departmentName: string | null;
  birthMonth: number;
  birthDay: number;
  daysUntil: number;
  isToday: boolean;
}

@Injectable()
export class SocialExtrasService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SocialMediaAdapter) private readonly mediaAdapter: SocialMediaAdapter,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------------------
  // Stories 24h
  // ---------------------------------------------------------------------------
  private mapStory(
    row: {
      id: string;
      authorId: string;
      caption: string | null;
      background: string | null;
      expiresAt: Date;
      createdAt: Date;
      author?: { id: string; name: string; avatarUrl: string | null } | null;
      media: {
        id: string;
        kind: 'IMAGE' | 'VIDEO' | 'FILE';
        url: string;
        thumbnailUrl: string | null;
        fileName: string;
      } | null;
      views: Array<{
        viewerId: string;
        viewedAt: Date;
        viewer?: { id: string; name: string; avatarUrl: string | null } | null;
      }>;
    },
    viewerId: string,
    userMap?: Map<string, { name: string; avatarUrl: string | null }>,
  ): SocialStoryDto {
    const isAuthor = row.authorId === viewerId;
    const viewedByMe = isAuthor || row.views.some((v) => v.viewerId === viewerId);
    const authorInfo = row.author ?? userMap?.get(row.authorId);
    return {
      id: row.id,
      authorId: row.authorId,
      authorName: authorInfo?.name ?? 'Thành viên',
      authorAvatarUrl: authorInfo?.avatarUrl ?? null,
      caption: row.caption,
      background: row.background,
      media: row.media
        ? {
            id: row.media.id,
            kind: row.media.kind,
            url: row.media.url,
            thumbnailUrl: row.media.thumbnailUrl,
            fileName: row.media.fileName,
          }
        : null,
      viewedByMe,
      viewCount: row.views.length,
      viewers: isAuthor
        ? row.views.map((v) => {
            const vi = v.viewer ?? userMap?.get(v.viewerId);
            return {
              userId: v.viewerId,
              name: vi?.name ?? 'Thành viên',
              avatarUrl: vi?.avatarUrl ?? null,
              viewedAt: v.viewedAt.toISOString(),
            };
          })
        : [],
      expiresAt: row.expiresAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listStories(viewer: ScopeViewer): Promise<SocialStoryDto[]> {
    const now = new Date();
    const rows = await this.prisma.forIdentity(viewer.id).socialStory.findMany({
      where: { expiresAt: { gt: now } },
      orderBy: { createdAt: 'desc' },
      take: 40,
      include: {
        media: { select: { id: true, kind: true, url: true, thumbnailUrl: true, fileName: true } },
        views: {
          orderBy: { viewedAt: 'desc' },
        },
      },
    });
    const userIds = Array.from(
      new Set([
        ...rows.map((r) => r.authorId),
        ...rows.flatMap((r) => r.views.map((v) => v.viewerId)),
      ]),
    );
    const dirUsers = userIds.length
      ? await this.prisma.lookupPublicUsers({ ids: userIds, limit: userIds.length })
      : [];
    const userMap = new Map(dirUsers.map((u) => [u.id, { name: u.name, avatarUrl: u.avatarUrl }]));
    return rows.map((r) => this.mapStory(r, viewer.id, userMap));
  }

  async createStory(viewer: ScopeViewer, raw: unknown): Promise<SocialStoryDto> {
    const input = parseOrBadRequest(CreateSocialStorySchema, raw);
    if (input.mediaId) {
      const media = await this.prisma.forIdentity(viewer.id).socialPostMedia.findUnique({
        where: { id: input.mediaId },
        select: { id: true, uploaderId: true },
      });
      if (!media || media.uploaderId !== viewer.id) {
        throw new HttpException(
          { code: 'INVALID_INPUT', message: 'Invalid media attachment for story' },
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const expiresAt = new Date(Date.now() + STORY_TTL_MS);
    const created = await this.prisma.forIdentity(viewer.id).socialStory.create({
      data: {
        authorId: viewer.id,
        caption: input.caption?.trim() || null,
        background: input.background ?? 'blue',
        mediaId: input.mediaId ?? null,
        expiresAt,
      },
      include: {
        author: { select: { id: true, name: true, avatarUrl: true } },
        media: { select: { id: true, kind: true, url: true, thumbnailUrl: true, fileName: true } },
        views: {
          include: { viewer: { select: { id: true, name: true, avatarUrl: true } } },
        },
      },
    });
    return this.mapStory(created, viewer.id);
  }

  async markStoryViewed(
    viewer: ScopeViewer,
    storyId: string,
  ): Promise<{ viewed: true; viewCount: number }> {
    const story = await this.prisma.forIdentity(viewer.id).socialStory.findUnique({
      where: { id: storyId },
      select: { id: true, authorId: true, expiresAt: true },
    });
    if (!story || story.expiresAt <= new Date()) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Story not found' }, HttpStatus.NOT_FOUND);
    }

    if (story.authorId !== viewer.id) {
      await this.prisma.forIdentity(viewer.id).socialStoryView.upsert({
        where: { storyId_viewerId: { storyId, viewerId: viewer.id } },
        create: { storyId, viewerId: viewer.id },
        update: { viewedAt: new Date() },
      });
    }

    const viewCount = await this.prisma.forIdentity(viewer.id).socialStoryView.count({ where: { storyId } });
    return { viewed: true, viewCount };
  }

  async deleteStory(viewer: ScopeViewer, storyId: string): Promise<{ deleted: true; id: string }> {
    const story = await this.prisma.forIdentity(viewer.id).socialStory.findUnique({
      where: { id: storyId },
      include: { media: true },
    });
    if (!story) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Story not found' }, HttpStatus.NOT_FOUND);
    }
    if (story.authorId !== viewer.id && viewer.role !== 'DIRECTOR') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only the author or director can delete this story' },
        HttpStatus.FORBIDDEN,
      );
    }

    await this.prisma.forIdentity(viewer.id).socialStory.delete({ where: { id: storyId } });

    if (story.media && !story.media.postId && !story.media.albumId) {
      await this.mediaAdapter.deleteMediaObject(story.media);
      await this.prisma.forIdentity(viewer.id).socialPostMedia.delete({ where: { id: story.media.id } }).catch(() => {
        /* ignore */
      });
    }

    await this.audit.writeAudit({
      actorId: viewer.id,
      action: 'STORY_DELETE',
      entity: 'SocialStory',
      entityId: storyId,
    });
    return { deleted: true, id: storyId };
  }

  // ---------------------------------------------------------------------------
  // Poll Voting
  // ---------------------------------------------------------------------------
  async votePoll(viewer: ScopeViewer, pollId: string, raw: unknown): Promise<SocialPollDto> {
    const input = parseOrBadRequest(VoteSocialPollSchema, raw);
    const poll = await this.prisma.forIdentity(viewer.id).socialPoll.findUnique({
      where: { id: pollId },
      include: {
        options: { orderBy: { sortOrder: 'asc' } },
        post: {
          select: {
            id: true,
            deletedAt: true,
            groupId: true,
            group: { select: { privacy: true } },
          },
        },
      },
    });
    if (!poll || poll.post.deletedAt) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Poll not found' }, HttpStatus.NOT_FOUND);
    }
    if (poll.endsAt && poll.endsAt < new Date()) {
      throw new HttpException({ code: 'POLL_ENDED', message: 'Poll has ended' }, HttpStatus.BAD_REQUEST);
    }
    if (!poll.options.some((o) => o.id === input.optionId)) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Unknown poll option' },
        HttpStatus.BAD_REQUEST,
      );
    }

    // Respect private group isolation for polls inside private groups
    if (poll.post.groupId && poll.post.group?.privacy === 'PRIVATE') {
      const member = await this.prisma.forIdentity(viewer.id).socialGroupMember.findUnique({
        where: { groupId_userId: { groupId: poll.post.groupId, userId: viewer.id } },
        select: { status: true },
      });
      if (!member || member.status !== 'ACTIVE') {
        throw new HttpException(
          { code: 'FORBIDDEN', message: 'Private group members only' },
          HttpStatus.FORBIDDEN,
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.socialPollVote.findUnique({
        where: {
          pollId_optionId_userId: {
            pollId,
            optionId: input.optionId,
            userId: viewer.id,
          },
        },
      });

      if (poll.allowMultiple) {
        if (existing) {
          await tx.socialPollVote.delete({ where: { id: existing.id } });
        } else {
          await tx.socialPollVote.create({
            data: { pollId, optionId: input.optionId, userId: viewer.id },
          });
        }
      } else {
        await tx.socialPollVote.deleteMany({
          where: { pollId, userId: viewer.id },
        });
        if (!existing) {
          await tx.socialPollVote.create({
            data: { pollId, optionId: input.optionId, userId: viewer.id },
          });
        }
      }
    });

    const refreshed = await this.prisma.forIdentity(viewer.id).socialPoll.findUniqueOrThrow({
      where: { id: pollId },
      include: {
        options: { orderBy: { sortOrder: 'asc' } },
        votes: { select: { optionId: true, userId: true } },
      },
    });
    return formatPoll(refreshed, viewer.id)!;
  }

  // ---------------------------------------------------------------------------
  // Internal Events & RSVP
  // ---------------------------------------------------------------------------
  private mapEvent(
    row: {
      id: string;
      organizerId: string;
      title: string;
      description: string | null;
      location: string | null;
      coverUrl: string | null;
      departmentId: string | null;
      groupId: string | null;
      startsAt: Date;
      endsAt: Date | null;
      createdAt: Date;
      organizer?: { name: string } | null;
      department: { name: string } | null;
      group: { name: string } | null;
      rsvps: Array<{
        userId: string;
        status: SocialEventRsvpStatus;
        user?: { id: string; name: string; avatarUrl: string | null } | null;
      }>;
    },
    viewerId: string,
    userMap?: Map<string, { name: string; avatarUrl: string | null }>,
  ): SocialEventDto {
    let goingCount = 0;
    let interestedCount = 0;
    let myRsvp: SocialEventRsvpStatus | null = null;
    for (const r of row.rsvps) {
      if (r.status === 'GOING') goingCount += 1;
      if (r.status === 'INTERESTED') interestedCount += 1;
      if (r.userId === viewerId) myRsvp = r.status;
    }
    return {
      id: row.id,
      organizerId: row.organizerId,
      organizerName: row.organizer?.name ?? userMap?.get(row.organizerId)?.name ?? 'Ban tổ chức',
      title: row.title,
      description: row.description,
      location: row.location,
      coverUrl: row.coverUrl,
      departmentId: row.departmentId,
      departmentName: row.department?.name ?? null,
      groupId: row.groupId,
      groupName: row.group?.name ?? null,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt ? row.endsAt.toISOString() : null,
      goingCount,
      interestedCount,
      myRsvp,
      attendees: row.rsvps
        .filter((r) => r.status !== 'NOT_GOING')
        .slice(0, 12)
        .map((r) => {
          const u = r.user ?? userMap?.get(r.userId);
          return {
            userId: r.userId,
            name: u?.name ?? 'Thành viên',
            avatarUrl: u?.avatarUrl ?? null,
            status: r.status,
          };
        }),
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listEvents(viewer: ScopeViewer): Promise<SocialEventDto[]> {
    const activeMemberships = await this.prisma.forIdentity(viewer.id).socialGroupMember.findMany({
      where: { userId: viewer.id, status: 'ACTIVE' },
      select: { groupId: true },
    });
    const activeGroupIds = activeMemberships.map((m) => m.groupId);

    const rows = await this.prisma.forIdentity(viewer.id).socialEvent.findMany({
      where: {
        OR: [
          { groupId: null },
          { group: { privacy: 'PUBLIC' } },
          ...(activeGroupIds.length > 0 ? [{ groupId: { in: activeGroupIds } }] : []),
        ],
      },
      orderBy: { startsAt: 'asc' },
      take: 40,
      include: {
        organizer: { select: { name: true } },
        department: { select: { name: true } },
        group: { select: { name: true } },
        rsvps: {
          include: { user: { select: { id: true, name: true, avatarUrl: true } } },
        },
      },
    });
    return rows.map((r) => this.mapEvent(r, viewer.id));
  }

  async createEvent(viewer: ScopeViewer, raw: unknown): Promise<SocialEventDto> {
    const input = parseOrBadRequest(CreateSocialEventSchema, raw);
    const created = await this.prisma.forIdentity(viewer.id).socialEvent.create({
      data: {
        organizerId: viewer.id,
        title: input.title,
        description: input.description?.trim() || null,
        location: input.location?.trim() || null,
        departmentId: input.departmentId ?? null,
        groupId: input.groupId ?? null,
        startsAt: new Date(input.startsAt),
        endsAt: input.endsAt ? new Date(input.endsAt) : null,
        rsvps: {
          create: { userId: viewer.id, status: 'GOING' },
        },
      },
      include: {
        organizer: { select: { name: true } },
        department: { select: { name: true } },
        group: { select: { name: true } },
        rsvps: {
          include: { user: { select: { id: true, name: true, avatarUrl: true } } },
        },
      },
    });
    return this.mapEvent(created, viewer.id);
  }

  async rsvpEvent(viewer: ScopeViewer, eventId: string, raw: unknown): Promise<SocialEventDto> {
    const input = parseOrBadRequest(RsvpSocialEventSchema, raw);
    const existing = await this.prisma.forIdentity(viewer.id).socialEvent.findUnique({
      where: { id: eventId },
      select: { id: true },
    });
    if (!existing) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Event not found' }, HttpStatus.NOT_FOUND);
    }

    await this.prisma.forIdentity(viewer.id).socialEventRsvp.upsert({
      where: { eventId_userId: { eventId, userId: viewer.id } },
      create: { eventId, userId: viewer.id, status: input.status },
      update: { status: input.status },
    });

    const refreshed = await this.prisma.forIdentity(viewer.id).socialEvent.findUniqueOrThrow({
      where: { id: eventId },
      include: {
        department: { select: { name: true } },
        group: { select: { name: true } },
        rsvps: true,
      },
    });
    const userIds = Array.from(
      new Set([refreshed.organizerId, ...refreshed.rsvps.map((r) => r.userId)]),
    );
    const dirUsers = userIds.length
      ? await this.prisma.lookupPublicUsers({ ids: userIds, limit: userIds.length })
      : [];
    const userMap = new Map(dirUsers.map((u) => [u.id, { name: u.name, avatarUrl: u.avatarUrl }]));
    return this.mapEvent(refreshed, viewer.id, userMap);
  }

  async deleteEvent(viewer: ScopeViewer, eventId: string): Promise<{ deleted: true; id: string }> {
    const existing = await this.prisma.forIdentity(viewer.id).socialEvent.findUnique({
      where: { id: eventId },
      select: { id: true, organizerId: true },
    });
    if (!existing) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Event not found' }, HttpStatus.NOT_FOUND);
    }
    if (existing.organizerId !== viewer.id && viewer.role !== 'DIRECTOR') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only the organizer or director can delete this event' },
        HttpStatus.FORBIDDEN,
      );
    }
    await this.prisma.forIdentity(viewer.id).socialEvent.delete({ where: { id: eventId } });
    await this.audit.writeAudit({
      actorId: viewer.id,
      action: 'EVENT_DELETE',
      entity: 'SocialEvent',
      entityId: eventId,
    });
    return { deleted: true, id: eventId };
  }

  // ---------------------------------------------------------------------------
  // Colleague Birthdays (today & next 14 days)
  // ---------------------------------------------------------------------------
  async listUpcomingBirthdays(viewer: ScopeViewer, daysAhead = 14): Promise<SocialBirthdayDto[]> {
    const users = await this.prisma.forIdentity(viewer.id).user.findMany({
      where: { status: 'ACTIVE', birthDate: { not: null } },
      select: {
        id: true,
        name: true,
        avatarUrl: true,
        birthDate: true,
        department: { select: { name: true } },
      },
    });

    // Compare dates in UTC day precision (birthDate stored as DATE)
    const now = new Date();
    const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const msPerDay = 24 * 60 * 60 * 1000;

    const results: SocialBirthdayDto[] = [];
    for (const u of users) {
      if (!u.birthDate) continue;
      const month = u.birthDate.getUTCMonth();
      const day = u.birthDate.getUTCDate();
      let candidate = Date.UTC(now.getUTCFullYear(), month, day);
      if (candidate < todayUtc) {
        candidate = Date.UTC(now.getUTCFullYear() + 1, month, day);
      }
      const daysUntil = Math.round((candidate - todayUtc) / msPerDay);
      if (daysUntil >= 0 && daysUntil <= daysAhead) {
        results.push({
          userId: u.id,
          name: u.name,
          avatarUrl: u.avatarUrl,
          departmentName: u.department?.name ?? null,
          birthMonth: month + 1,
          birthDay: day,
          daysUntil,
          isToday: daysUntil === 0,
        });
      }
    }

    results.sort((a, b) => a.daysUntil - b.daysUntil || a.name.localeCompare(b.name, 'vi'));
    return results;
  }
}
