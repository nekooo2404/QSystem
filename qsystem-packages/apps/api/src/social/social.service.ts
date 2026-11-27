import { createReadStream, createWriteStream, promises as fs } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  Prisma,
  type SocialGroupMemberStatus,
  type SocialGroupPrivacy,
  type SocialGroupRole,
  type SocialMediaKind,
  type SocialMediaProvider,
  type SocialPostVisibility,
  type SocialReactionType,
} from '@prisma/client';
import {
  AddSocialGroupMemberSchema,
  CreateSocialAlbumSchema,
  CreateSocialCommentSchema,
  CreateSocialGroupSchema,
  CreateSocialPostSchema,
  PresignSocialMediaSchema,
  ReactSocialPostSchema,
  RespondFriendRequestSchema,
  RespondGroupJoinSchema,
  SocialFeedQuerySchema,
  UpdateSocialPostSchema,
  UpdateSocialProfileSchema,
} from '@qsystem/contracts';
import { AuditService } from '../common/audit.service';
import { PrismaService, type ScopeViewer } from '../prisma/prisma.service';
import { MAX_VIDEO_BYTES, SocialMediaAdapter } from './social-media.adapter';

const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const HASHTAG_RE = /(?:^|[\s(])#([\p{L}\p{N}_-]{1,50})/gu;

function error(code: string, message: string, status: HttpStatus, details?: unknown): HttpException {
  return new HttpException(details ? { code, message, details } : { code, message }, status);
}

function extractHashtags(content: string): string[] {
  const seen = new Set<string>();
  for (const match of content.matchAll(HASHTAG_RE)) {
    const tag = match[1]?.trim().toLowerCase();
    if (tag) seen.add(tag);
    if (seen.size >= 15) break;
  }
  return Array.from(seen);
}

function normalizeHashtag(raw: string): string {
  return raw.replace(/^#+/, '').trim().toLowerCase();
}

const POST_INCLUDE = {
  comments: {
    orderBy: { createdAt: 'asc' as const },
  },
  likes: {
    select: { userId: true, type: true },
  },
  media: {
    orderBy: { sortOrder: 'asc' as const },
  },
  poll: {
    include: {
      options: { orderBy: { sortOrder: 'asc' as const } },
      votes: { select: { optionId: true, userId: true } },
    },
  },
} as const;

type HydratedPost = Prisma.SocialPostGetPayload<{ include: typeof POST_INCLUDE }>;

export interface SocialPostMediaDto {
  id: string;
  postId: string | null;
  albumId: string | null;
  kind: SocialMediaKind;
  provider: SocialMediaProvider;
  url: string;
  thumbnailUrl: string | null;
  streamUid: string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  sortOrder: number;
  createdAt: string;
}

export interface SocialAlbumDto {
  id: string;
  ownerId: string;
  ownerName: string;
  title: string;
  description: string | null;
  coverUrl: string | null;
  mediaCount: number;
  media: SocialPostMediaDto[];
  createdAt: string;
  updatedAt: string;
}

export interface SocialCommentDto {
  id: string;
  postId: string;
  parentId: string | null;
  authorId: string;
  authorName: string;
  authorRole: 'DIRECTOR' | 'MANAGER' | 'EMPLOYEE';
  content: string;
  mentionedUserIds: string[];
  createdAt: string;
}

export interface SocialPollOptionDto {
  id: string;
  label: string;
  voteCount: number;
  votedByMe: boolean;
}

export interface SocialPollDto {
  id: string;
  postId: string;
  question: string;
  allowMultiple: boolean;
  endsAt: string | null;
  totalVotes: number;
  myOptionIds: string[];
  options: SocialPollOptionDto[];
}

export interface SocialPostDto {
  id: string;
  authorId: string;
  authorName: string;
  authorRole: 'DIRECTOR' | 'MANAGER' | 'EMPLOYEE';
  departmentId: string | null;
  departmentName: string | null;
  groupId: string | null;
  groupName: string | null;
  category: 'ANNOUNCEMENT' | 'SHARING' | 'KUDOS' | 'QUESTION';
  visibility: SocialPostVisibility;
  content: string;
  hashtags: string[];
  mentionedUserIds: string[];
  pinned: boolean;
  likeCount: number;
  likedByMe: boolean;
  myReaction: SocialReactionType | null;
  reactionCounts: Partial<Record<SocialReactionType, number>>;
  commentCount: number;
  comments: SocialCommentDto[];
  media: SocialPostMediaDto[];
  poll: SocialPollDto | null;
  deletedAt: string | null;
  purgeAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function formatMedia(m: {
  id: string;
  postId: string | null;
  albumId: string | null;
  kind: SocialMediaKind;
  provider: SocialMediaProvider;
  url: string;
  thumbnailUrl: string | null;
  streamUid: string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  sortOrder: number;
  createdAt: Date;
}): SocialPostMediaDto {
  return {
    id: m.id,
    postId: m.postId,
    albumId: m.albumId,
    kind: m.kind,
    provider: m.provider,
    url: m.url,
    thumbnailUrl: m.thumbnailUrl,
    streamUid: m.streamUid,
    fileName: m.fileName,
    mimeType: m.mimeType,
    sizeBytes: m.sizeBytes,
    width: m.width,
    height: m.height,
    durationSec: m.durationSec,
    sortOrder: m.sortOrder,
    createdAt: m.createdAt.toISOString(),
  };
}

export function formatPoll(
  poll: {
    id: string;
    postId: string;
    question: string;
    allowMultiple: boolean;
    endsAt: Date | null;
    options: Array<{ id: string; label: string }>;
    votes: Array<{ optionId: string; userId: string }>;
  } | null | undefined,
  viewerId: string,
): SocialPollDto | null {
  if (!poll) return null;
  const counts = new Map<string, number>();
  const myOptionIds: string[] = [];
  for (const v of poll.votes) {
    counts.set(v.optionId, (counts.get(v.optionId) ?? 0) + 1);
    if (v.userId === viewerId) myOptionIds.push(v.optionId);
  }
  const mySet = new Set(myOptionIds);
  return {
    id: poll.id,
    postId: poll.postId,
    question: poll.question,
    allowMultiple: poll.allowMultiple,
    endsAt: poll.endsAt ? poll.endsAt.toISOString() : null,
    totalVotes: poll.votes.length,
    myOptionIds,
    options: poll.options.map((opt) => ({
      id: opt.id,
      label: opt.label,
      voteCount: counts.get(opt.id) ?? 0,
      votedByMe: mySet.has(opt.id),
    })),
  };
}

function formatPost(row: HydratedPost, viewerId: string): SocialPostDto {
  const reactionCounts: Partial<Record<SocialReactionType, number>> = {};
  let myReaction: SocialReactionType | null = null;
  for (const like of row.likes) {
    const type = like.type ?? 'LIKE';
    reactionCounts[type] = (reactionCounts[type] ?? 0) + 1;
    if (like.userId === viewerId) {
      myReaction = type;
    }
  }

  return {
    id: row.id,
    authorId: row.authorId,
    authorName: row.authorName,
    authorRole: row.authorRole,
    departmentId: row.departmentId,
    departmentName: row.departmentName ?? null,
    groupId: row.groupId ?? null,
    groupName: row.groupName ?? null,
    category: (row.category as SocialPostDto['category']) ?? 'SHARING',
    visibility: row.visibility ?? 'COMPANY',
    content: row.content,
    hashtags: row.hashtags ?? [],
    mentionedUserIds: row.mentionedUserIds ?? [],
    pinned: row.pinned,
    likeCount: row.likes.length,
    likedByMe: myReaction !== null,
    myReaction,
    reactionCounts,
    commentCount: row.comments.length,
    comments: row.comments.map((comment) => ({
      id: comment.id,
      postId: comment.postId,
      parentId: comment.parentId ?? null,
      authorId: comment.authorId,
      authorName: comment.authorName,
      authorRole: comment.authorRole,
      content: comment.content,
      mentionedUserIds: comment.mentionedUserIds ?? [],
      createdAt: comment.createdAt.toISOString(),
    })),
    media: (row.media ?? []).map(formatMedia),
    poll: formatPoll(row.poll, viewerId),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    purgeAt: row.purgeAt ? row.purgeAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class SocialService {
  // Explicit @Inject tokens — Vitest compiles via esbuild without decorator metadata.
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SocialMediaAdapter) private readonly mediaAdapter: SocialMediaAdapter,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async listPosts(viewer: ScopeViewer, rawQuery: Record<string, unknown>) {
    const parsed = SocialFeedQuerySchema.safeParse(rawQuery ?? {});
    if (!parsed.success) {
      throw error('INVALID_INPUT', 'Invalid social feed query', HttpStatus.BAD_REQUEST, parsed.error.issues);
    }
    const { category, departmentId, groupId, authorId, hashtag, albumId, followingOnly, pinnedOnly, q, page, pageSize } = parsed.data;
    const trimmedQ = q?.trim();
    const normalizedTag = hashtag ? normalizeHashtag(hashtag) : '';

    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const [acceptedFriendships, followRows, activeGroupRows] = await Promise.all([
        tx.socialFriendship.findMany({
          where: {
            status: 'ACCEPTED',
            OR: [{ requesterId: viewer.id }, { addresseeId: viewer.id }],
          },
          select: { requesterId: true, addresseeId: true },
        }),
        followingOnly
          ? tx.socialFollow.findMany({
              where: { followerId: viewer.id },
              select: { followingId: true },
            })
          : Promise.resolve([]),
        tx.socialGroupMember.findMany({
          where: { userId: viewer.id, status: 'ACTIVE' },
          select: { groupId: true },
        }),
      ]);

      const activeGroupIds = activeGroupRows.map((g) => g.groupId);

      if (groupId) {
        const targetGroup = await tx.socialGroup.findFirst({
          where: { id: groupId, deletedAt: null },
          select: { id: true, privacy: true },
        });
        if (!targetGroup) {
          throw error('NOT_FOUND', 'Group not found', HttpStatus.NOT_FOUND);
        }
        if (targetGroup.privacy === 'PRIVATE' && !activeGroupIds.includes(targetGroup.id)) {
          throw error('FORBIDDEN', 'Only active members may view posts in a private group', HttpStatus.FORBIDDEN);
        }
      }

      const friendIds = acceptedFriendships.map((f) =>
        f.requesterId === viewer.id ? f.addresseeId : f.requesterId,
      );
      const visibleDeptIds = Array.from(
        new Set(
          [viewer.departmentId, ...(viewer.managedDepartmentIds ?? [])].filter(
            (id): id is string => Boolean(id),
          ),
        ),
      );
      const visibilityOr: Prisma.SocialPostWhereInput[] = [
        { authorId: viewer.id },
        { visibility: 'COMPANY' },
        ...(visibleDeptIds.length > 0
          ? [{ visibility: 'DEPARTMENT' as const, departmentId: { in: visibleDeptIds } }]
          : []),
        ...(friendIds.length > 0
          ? [{ visibility: 'FRIENDS' as const, authorId: { in: friendIds } }]
          : []),
      ];

      const groupScopeClause: Prisma.SocialPostWhereInput = groupId
        ? { groupId }
        : {
            OR: [
              { groupId: null },
              { group: { privacy: 'PUBLIC', deletedAt: null } },
              ...(activeGroupIds.length > 0
                ? [{ groupId: { in: activeGroupIds }, group: { deletedAt: null } }]
                : []),
            ],
          };

      const andClauses: Prisma.SocialPostWhereInput[] = [groupScopeClause, { OR: visibilityOr }];
      if (followingOnly) {
        const followedAuthorIds = Array.from(
          new Set([viewer.id, ...followRows.map((r) => r.followingId)]),
        );
        andClauses.push({ authorId: { in: followedAuthorIds } });
      }
      if (trimmedQ) {
        andClauses.push({
          OR: [
            { content: { contains: trimmedQ, mode: 'insensitive' } },
            { authorName: { contains: trimmedQ, mode: 'insensitive' } },
            { departmentName: { contains: trimmedQ, mode: 'insensitive' } },
            { groupName: { contains: trimmedQ, mode: 'insensitive' } },
          ],
        });
      }

      const where: Prisma.SocialPostWhereInput = {
        deletedAt: null,
        ...(category ? { category } : {}),
        ...(departmentId ? { departmentId } : {}),
        ...(authorId ? { authorId } : {}),
        ...(normalizedTag ? { hashtags: { has: normalizedTag } } : {}),
        ...(albumId ? { media: { some: { albumId } } } : {}),
        ...(pinnedOnly ? { pinned: true } : {}),
        AND: andClauses,
      };

      const rows = await tx.socialPost.findMany({
        where,
        orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: POST_INCLUDE,
      });
      const total = await tx.socialPost.count({ where });
      return {
        items: rows.map((row) => formatPost(row, viewer.id)),
        total,
        page,
        pageSize,
      };
    });
  }

  async listTrash(viewer: ScopeViewer) {
    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const rows = await tx.socialPost.findMany({
        where: {
          authorId: viewer.id,
          deletedAt: { not: null },
        },
        orderBy: { deletedAt: 'desc' },
        take: 50,
        include: POST_INCLUDE,
      });
      return {
        items: rows.map((row) => formatPost(row, viewer.id)),
        total: rows.length,
      };
    });
  }

  async listHashtags(viewer: ScopeViewer) {
    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const activeGroupRows = await tx.socialGroupMember.findMany({
        where: { userId: viewer.id, status: 'ACTIVE' },
        select: { groupId: true },
      });
      const activeGroupIds = activeGroupRows.map((g) => g.groupId);
      const rows = await tx.socialPost.findMany({
        where: {
          deletedAt: null,
          OR: [
            { groupId: null },
            { group: { privacy: 'PUBLIC', deletedAt: null } },
            ...(activeGroupIds.length > 0
              ? [{ groupId: { in: activeGroupIds }, group: { deletedAt: null } }]
              : []),
          ],
        },
        select: { hashtags: true },
        orderBy: { createdAt: 'desc' },
        take: 200,
      });
      const counts = new Map<string, number>();
      for (const row of rows) {
        for (const tag of row.hashtags ?? []) {
          counts.set(tag, (counts.get(tag) ?? 0) + 1);
        }
      }
      return Array.from(counts.entries())
        .map(([tag, count]) => ({ tag, count }))
        .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
        .slice(0, 10);
    });
  }

  async searchMentions(viewer: ScopeViewer, rawQuery?: string) {
    const q = (rawQuery ?? '').trim();
    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const users = await tx.user.findMany({
        where: q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { email: { contains: q, mode: 'insensitive' } },
              ],
            }
          : undefined,
        select: {
          id: true,
          name: true,
          role: true,
          avatarUrl: true,
          department: { select: { name: true } },
        },
        orderBy: { name: 'asc' },
        take: 8,
      });
      return users.map((u) => ({
        id: u.id,
        name: u.name,
        role: u.role,
        avatarUrl: u.avatarUrl ?? null,
        departmentName: u.department?.name ?? null,
      }));
    });
  }

  async presignMedia(viewer: ScopeViewer, raw: unknown) {
    const parsed = PresignSocialMediaSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw error('INVALID_INPUT', 'Invalid media presign payload', HttpStatus.BAD_REQUEST, parsed.error.issues);
    }
    const body = parsed.data;
    const kind = this.mediaAdapter.resolveKindAndValidate(body.mimeType, body.sizeBytes, body.kind);
    const mediaId = `sm_${randomUUID().replace(/-/g, '')}`;

    if (body.albumId) {
      const album = await this.prisma.withIdentity(viewer.id, (tx) =>
        tx.socialAlbum.findFirst({ where: { id: body.albumId!, deletedAt: null }, select: { id: true } }),
      );
      if (!album) {
        throw error('NOT_FOUND', 'Album not found', HttpStatus.NOT_FOUND);
      }
    }

    const plan = await this.mediaAdapter.createUploadPlan({
      mediaId,
      uploaderId: viewer.id,
      fileName: body.fileName,
      kind,
    });

    const created = await this.prisma.withIdentity(viewer.id, async (tx) => {
      const row = await tx.socialPostMedia.create({
        data: {
          id: mediaId,
          uploaderId: viewer.id,
          albumId: body.albumId ?? null,
          kind,
          provider: plan.provider,
          objectKey: plan.objectKey,
          url: plan.url,
          thumbnailUrl: plan.thumbnailUrl,
          streamUid: plan.streamUid,
          fileName: body.fileName,
          mimeType: body.mimeType,
          sizeBytes: body.sizeBytes,
          width: body.width ?? null,
          height: body.height ?? null,
          durationSec: body.durationSec ?? null,
        },
      });
      if (body.albumId && kind === 'IMAGE') {
        await tx.socialAlbum.updateMany({
          where: { id: body.albumId, coverUrl: null },
          data: { coverUrl: plan.url },
        });
      }
      return row;
    });

    return {
      ok: true as const,
      media: formatMedia(created),
      uploadUrl: plan.uploadUrl,
      uploadMethod: plan.uploadMethod,
      provider: plan.provider,
      expiresInSeconds: plan.expiresInSeconds,
    };
  }

  async uploadLocalMedia(viewer: ScopeViewer, mediaId: string, req: IncomingMessage) {
    const existing = await this.prisma.withIdentity(viewer.id, (tx) =>
      tx.socialPostMedia.findUnique({ where: { id: mediaId } }),
    );
    if (!existing) {
      throw error('NOT_FOUND', 'Media not found', HttpStatus.NOT_FOUND);
    }
    if (existing.uploaderId !== viewer.id) {
      throw error('FORBIDDEN', 'Only the media uploader may upload bytes', HttpStatus.FORBIDDEN);
    }
    if (existing.provider !== 'LOCAL') {
      throw error('BAD_REQUEST', 'Media uses external provider upload', HttpStatus.BAD_REQUEST);
    }

    await this.mediaAdapter.ensureLocalDir();
    const targetPath = this.mediaAdapter.localFilePath(mediaId);
    let totalBytes = 0;

    await new Promise<void>((resolve, reject) => {
      const ws = createWriteStream(targetPath);
      let aborted = false;

      req.on('data', (chunk: Buffer) => {
        totalBytes += chunk.length;
        if (totalBytes > MAX_VIDEO_BYTES) {
          aborted = true;
          ws.destroy();
          req.resume();
          void fs.unlink(targetPath).catch(() => {});
          reject(error('FILE_TOO_LARGE', 'Upload exceeds 100MB limit', HttpStatus.PAYLOAD_TOO_LARGE));
        }
      });

      req.on('error', (err) => {
        ws.destroy();
        void fs.unlink(targetPath).catch(() => {});
        reject(err);
      });

      ws.on('error', (err) => {
        void fs.unlink(targetPath).catch(() => {});
        reject(err);
      });

      ws.on('finish', () => {
        if (!aborted) resolve();
      });

      req.pipe(ws);
    });

    const updated = await this.prisma.withIdentity(viewer.id, (tx) =>
      tx.socialPostMedia.update({
        where: { id: mediaId },
        data: { sizeBytes: totalBytes || existing.sizeBytes },
      }),
    );

    return { ok: true as const, media: formatMedia(updated) };
  }

  async getLocalMediaStream(mediaId: string) {
    const media = await this.prisma.socialPostMedia.findUnique({
      where: { id: mediaId },
      select: { id: true, provider: true, mimeType: true, fileName: true, sizeBytes: true },
    });
    if (!media || media.provider !== 'LOCAL') {
      throw error('NOT_FOUND', 'Media not found', HttpStatus.NOT_FOUND);
    }
    const filePath = this.mediaAdapter.localFilePath(media.id);
    try {
      await fs.access(filePath);
    } catch {
      throw error('NOT_FOUND', 'Media file missing', HttpStatus.NOT_FOUND);
    }
    return {
      mimeType: media.mimeType,
      fileName: media.fileName,
      stream: createReadStream(filePath),
    };
  }

  async listAlbums(viewer: ScopeViewer): Promise<SocialAlbumDto[]> {
    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const albums = await tx.socialAlbum.findMany({
        where: { deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 30,
        include: {
          owner: { select: { name: true } },
          media: { orderBy: { createdAt: 'desc' }, take: 12 },
          _count: { select: { media: true } },
        },
      });
      return albums.map((a) => ({
        id: a.id,
        ownerId: a.ownerId,
        ownerName: a.owner.name,
        title: a.title,
        description: a.description ?? null,
        coverUrl: a.coverUrl ?? a.media.find((m) => m.kind === 'IMAGE')?.url ?? null,
        mediaCount: a._count.media,
        media: a.media.map(formatMedia),
        createdAt: a.createdAt.toISOString(),
        updatedAt: a.updatedAt.toISOString(),
      }));
    });
  }

  async createAlbum(viewer: ScopeViewer, raw: unknown) {
    const parsed = CreateSocialAlbumSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw error('INVALID_INPUT', 'Invalid album payload', HttpStatus.BAD_REQUEST, parsed.error.issues);
    }
    const body = parsed.data;
    const created = await this.prisma.withIdentity(viewer.id, (tx) =>
      tx.socialAlbum.create({
        data: {
          ownerId: viewer.id,
          title: body.title,
          description: body.description?.trim() || null,
        },
        include: {
          owner: { select: { name: true } },
          media: true,
          _count: { select: { media: true } },
        },
      }),
    );
    return {
      ok: true as const,
      album: {
        id: created.id,
        ownerId: created.ownerId,
        ownerName: created.owner.name,
        title: created.title,
        description: created.description ?? null,
        coverUrl: created.coverUrl ?? null,
        mediaCount: created._count.media,
        media: created.media.map(formatMedia),
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
      },
    };
  }

  async createPost(viewer: ScopeViewer, raw: unknown) {
    const parsed = CreateSocialPostSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw error('INVALID_INPUT', 'Invalid social post payload', HttpStatus.BAD_REQUEST, parsed.error.issues);
    }
    const body = parsed.data;
    if (body.pinned === true) {
      if (viewer.role === 'EMPLOYEE') {
        throw error('FORBIDDEN', 'Only DIRECTOR or MANAGER may pin posts', HttpStatus.FORBIDDEN);
      }
      if (
        viewer.role === 'MANAGER' &&
        (!body.departmentId || !viewer.managedDepartmentIds.includes(body.departmentId))
      ) {
        throw error(
          'FORBIDDEN',
          'MANAGER may only pin posts in their own managed department',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const hashtags = extractHashtags(body.content);
    const mentionedUserIds = Array.from(new Set(body.mentionedUserIds ?? []));
    const mediaIds = Array.from(new Set(body.mediaIds ?? []));

    try {
      const created = await this.prisma.withIdentity(viewer.id, async (tx) => {
        const author = await tx.user.findUnique({
          where: { id: viewer.id },
          select: { name: true, role: true },
        });
        if (!author) {
          throw error('UNAUTHORIZED', 'Unknown author', HttpStatus.UNAUTHORIZED);
        }

        let resolvedDepartmentId = body.departmentId ?? null;
        if (body.visibility === 'DEPARTMENT' && !resolvedDepartmentId) {
          resolvedDepartmentId = viewer.departmentId ?? null;
        }
        let departmentName: string | null = null;
        if (resolvedDepartmentId) {
          const rows = await tx.$queryRaw<Array<{ name: string | null }>>`
            SELECT app_department_name(${resolvedDepartmentId}) AS name
          `;
          departmentName = rows[0]?.name ?? null;
          if (!departmentName) {
            throw error('BAD_REQUEST', 'Unknown departmentId', HttpStatus.BAD_REQUEST);
          }
        }

        let resolvedGroupId: string | null = null;
        let resolvedGroupName: string | null = null;
        if (body.groupId) {
          const group = await tx.socialGroup.findFirst({
            where: { id: body.groupId, deletedAt: null },
            select: { id: true, name: true },
          });
          if (!group) {
            throw error('NOT_FOUND', 'Group not found', HttpStatus.NOT_FOUND);
          }
          const membership = await tx.socialGroupMember.findUnique({
            where: { groupId_userId: { groupId: group.id, userId: viewer.id } },
            select: { status: true },
          });
          if (!membership || membership.status !== 'ACTIVE') {
            throw error('FORBIDDEN', 'Only active group members may post in this group', HttpStatus.FORBIDDEN);
          }
          resolvedGroupId = group.id;
          resolvedGroupName = group.name;
        }

        const post = await tx.socialPost.create({
          data: {
            authorId: viewer.id,
            authorName: author.name,
            authorRole: author.role,
            departmentId: resolvedDepartmentId,
            departmentName,
            groupId: resolvedGroupId,
            groupName: resolvedGroupName,
            category: body.category,
            visibility: body.visibility ?? 'COMPANY',
            content: body.content,
            hashtags,
            mentionedUserIds,
            pinned: body.pinned ?? false,
            tenantId: null,
          },
        });

        if (mediaIds.length > 0) {
          const ownedMedia = await tx.socialPostMedia.findMany({
            where: { id: { in: mediaIds }, uploaderId: viewer.id, postId: null },
            select: { id: true, kind: true, url: true },
          });
          const ownedSet = new Set(ownedMedia.map((m) => m.id));
          let sortOrder = 0;
          for (const id of mediaIds) {
            if (!ownedSet.has(id)) continue;
            await tx.socialPostMedia.update({
              where: { id },
              data: {
                postId: post.id,
                sortOrder: sortOrder++,
                ...(body.albumId ? { albumId: body.albumId } : {}),
              },
            });
          }
          if (body.albumId) {
            const firstImage = ownedMedia.find((m) => m.kind === 'IMAGE');
            if (firstImage) {
              await tx.socialAlbum.updateMany({
                where: { id: body.albumId, coverUrl: null },
                data: { coverUrl: firstImage.url },
              });
            }
          }
        }

        if (body.poll) {
          await tx.socialPoll.create({
            data: {
              postId: post.id,
              question: body.poll.question,
              allowMultiple: Boolean(body.poll.allowMultiple),
              endsAt: body.poll.endsAt ? new Date(body.poll.endsAt) : null,
              options: {
                create: body.poll.options.map((label, idx) => ({
                  label,
                  sortOrder: idx,
                })),
              },
            },
          });
        }

        return tx.socialPost.findUniqueOrThrow({
          where: { id: post.id },
          include: POST_INCLUDE,
        });
      });
      return { ok: true as const, post: formatPost(created, viewer.id) };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
        throw error('BAD_REQUEST', 'Unknown departmentId', HttpStatus.BAD_REQUEST);
      }
      throw err;
    }
  }

  async updatePost(viewer: ScopeViewer, id: string, raw: unknown) {
    const parsed = UpdateSocialPostSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw error('INVALID_INPUT', 'Invalid social post update payload', HttpStatus.BAD_REQUEST, parsed.error.issues);
    }
    const body = parsed.data;

    const existing = await this.prisma.withIdentity(viewer.id, (tx) =>
      tx.socialPost.findUnique({ where: { id } }),
    );
    if (!existing || existing.deletedAt) {
      throw error('NOT_FOUND', 'Post not found', HttpStatus.NOT_FOUND);
    }

    if (body.pinned !== undefined) {
      if (viewer.role === 'EMPLOYEE') {
        throw error('FORBIDDEN', 'Only DIRECTOR or MANAGER may pin posts', HttpStatus.FORBIDDEN);
      }
      if (
        viewer.role === 'MANAGER' &&
        (!existing.departmentId || !viewer.managedDepartmentIds.includes(existing.departmentId))
      ) {
        throw error(
          'FORBIDDEN',
          'MANAGER may only pin posts in their own managed department',
          HttpStatus.FORBIDDEN,
        );
      }
    }
    if (
      (body.content !== undefined || body.category !== undefined) &&
      existing.authorId !== viewer.id &&
      viewer.role !== 'DIRECTOR'
    ) {
      throw error('FORBIDDEN', 'Only the post author or DIRECTOR may edit content', HttpStatus.FORBIDDEN);
    }

    const updated = await this.prisma.withIdentity(viewer.id, (tx) =>
      tx.socialPost.update({
        where: { id },
        data: {
          ...(body.content !== undefined
            ? { content: body.content, hashtags: extractHashtags(body.content) }
            : {}),
          ...(body.category !== undefined ? { category: body.category } : {}),
          ...(body.visibility !== undefined ? { visibility: body.visibility } : {}),
          ...(body.pinned !== undefined ? { pinned: body.pinned } : {}),
          ...(body.mentionedUserIds !== undefined
            ? { mentionedUserIds: Array.from(new Set(body.mentionedUserIds)) }
            : {}),
        },
        include: POST_INCLUDE,
      }),
    );

    if (body.pinned !== undefined && body.pinned !== existing.pinned) {
      try {
        await this.audit.writeAudit({
          actorId: viewer.id,
          action: body.pinned ? 'PIN' : 'UNPIN',
          entity: 'SocialPost',
          entityId: id,
          oldData: { pinned: existing.pinned },
          newData: { pinned: updated.pinned },
        });
      } catch (auditErr) {
        // eslint-disable-next-line no-console
        console.error('qsystem: audit write failed for social post pin', id, auditErr);
      }
    }

    return { ok: true as const, post: formatPost(updated, viewer.id) };
  }

  async deletePost(viewer: ScopeViewer, id: string, permanent = false) {
    const existing = await this.prisma.withIdentity(viewer.id, (tx) =>
      tx.socialPost.findUnique({
        where: { id },
        include: { media: { select: { id: true, provider: true, objectKey: true, streamUid: true } } },
      }),
    );
    if (!existing) {
      throw error('NOT_FOUND', 'Post not found', HttpStatus.NOT_FOUND);
    }
    if (existing.authorId !== viewer.id && viewer.role !== 'DIRECTOR') {
      throw error('FORBIDDEN', 'Only the post author or DIRECTOR may delete this post', HttpStatus.FORBIDDEN);
    }

    if (permanent || existing.deletedAt !== null) {
      for (const m of existing.media ?? []) {
        await this.mediaAdapter.deleteMediaObject(m);
      }
      await this.prisma.withIdentity(viewer.id, (tx) => tx.socialPost.delete({ where: { id } }));
      try {
        await this.audit.writeAudit({
          actorId: viewer.id,
          action: 'DELETE',
          entity: 'SocialPost',
          entityId: id,
          oldData: { authorId: existing.authorId, category: existing.category, permanent: true },
        });
      } catch (auditErr) {
        // eslint-disable-next-line no-console
        console.error('qsystem: audit write failed for social post permanent delete', id, auditErr);
      }
      return { ok: true as const, id, permanent: true as const };
    }

    const now = new Date();
    const purgeAt = new Date(now.getTime() + TRASH_RETENTION_MS);
    await this.prisma.withIdentity(viewer.id, (tx) =>
      tx.socialPost.update({
        where: { id },
        data: { deletedAt: now, purgeAt, pinned: false },
      }),
    );

    try {
      await this.audit.writeAudit({
        actorId: viewer.id,
        action: 'TRASH',
        entity: 'SocialPost',
        entityId: id,
        oldData: { authorId: existing.authorId, category: existing.category },
        newData: { deletedAt: now.toISOString(), purgeAt: purgeAt.toISOString() },
      });
    } catch (auditErr) {
      // eslint-disable-next-line no-console
      console.error('qsystem: audit write failed for social post trash', id, auditErr);
    }

    return { ok: true as const, id, trashed: true as const, purgeAt: purgeAt.toISOString() };
  }

  async restorePost(viewer: ScopeViewer, id: string) {
    const existing = await this.prisma.withIdentity(viewer.id, (tx) =>
      tx.socialPost.findUnique({ where: { id } }),
    );
    if (!existing || !existing.deletedAt) {
      throw error('NOT_FOUND', 'Trashed post not found', HttpStatus.NOT_FOUND);
    }
    if (existing.authorId !== viewer.id && viewer.role !== 'DIRECTOR') {
      throw error('FORBIDDEN', 'Only the post author or DIRECTOR may restore this post', HttpStatus.FORBIDDEN);
    }
    if (existing.purgeAt && existing.purgeAt.getTime() < Date.now()) {
      throw error('GONE', 'Post retention window has expired', HttpStatus.GONE);
    }

    const restored = await this.prisma.withIdentity(viewer.id, (tx) =>
      tx.socialPost.update({
        where: { id },
        data: { deletedAt: null, purgeAt: null },
        include: POST_INCLUDE,
      }),
    );

    try {
      await this.audit.writeAudit({
        actorId: viewer.id,
        action: 'RESTORE',
        entity: 'SocialPost',
        entityId: id,
        oldData: { deletedAt: existing.deletedAt.toISOString() },
        newData: { deletedAt: null },
      });
    } catch (auditErr) {
      // eslint-disable-next-line no-console
      console.error('qsystem: audit write failed for social post restore', id, auditErr);
    }

    return { ok: true as const, post: formatPost(restored, viewer.id) };
  }

  private async assertCanViewGroupPost(
    tx: Prisma.TransactionClient,
    viewerId: string,
    postId: string,
  ) {
    const post = await tx.socialPost.findFirst({
      where: { id: postId, deletedAt: null },
      select: { id: true, groupId: true, group: { select: { privacy: true, deletedAt: true } } },
    });
    if (!post || post.group?.deletedAt) {
      throw error('NOT_FOUND', 'Post not found', HttpStatus.NOT_FOUND);
    }
    if (post.groupId && post.group?.privacy === 'PRIVATE') {
      const membership = await tx.socialGroupMember.findUnique({
        where: { groupId_userId: { groupId: post.groupId, userId: viewerId } },
        select: { status: true },
      });
      if (!membership || membership.status !== 'ACTIVE') {
        throw error('FORBIDDEN', 'Only active members may interact with private group posts', HttpStatus.FORBIDDEN);
      }
    }
  }

  async reactPost(viewer: ScopeViewer, postId: string, raw: unknown) {
    const parsed = ReactSocialPostSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw error('INVALID_INPUT', 'Invalid reaction payload', HttpStatus.BAD_REQUEST, parsed.error.issues);
    }
    const reactionType = parsed.data.type;

    return this.prisma.withIdentity(viewer.id, async (tx) => {
      await this.assertCanViewGroupPost(tx, viewer.id, postId);

      const key = { postId, userId: viewer.id };
      const existingReaction = await tx.socialPostLike.findUnique({ where: { postId_userId: key } });
      let nextReaction: SocialReactionType | null = reactionType;

      if (existingReaction) {
        if (existingReaction.type === reactionType) {
          await tx.socialPostLike.delete({ where: { postId_userId: key } });
          nextReaction = null;
        } else {
          await tx.socialPostLike.update({
            where: { postId_userId: key },
            data: { type: reactionType },
          });
        }
      } else {
        await tx.socialPostLike.create({
          data: { postId, userId: viewer.id, type: reactionType },
        });
      }

      const hydrated = await tx.socialPost.findUniqueOrThrow({
        where: { id: postId },
        include: POST_INCLUDE,
      });
      return {
        ok: true as const,
        liked: nextReaction !== null,
        reaction: nextReaction,
        post: formatPost(hydrated, viewer.id),
      };
    });
  }

  async toggleLike(viewer: ScopeViewer, postId: string) {
    return this.prisma.withIdentity(viewer.id, async (tx) => {
      await this.assertCanViewGroupPost(tx, viewer.id, postId);

      const key = { postId, userId: viewer.id };
      const existingLike = await tx.socialPostLike.findUnique({ where: { postId_userId: key } });
      let liked = false;
      let reaction: SocialReactionType | null = null;
      if (existingLike) {
        await tx.socialPostLike.delete({ where: { postId_userId: key } });
      } else {
        await tx.socialPostLike.create({ data: { postId, userId: viewer.id, type: 'LIKE' } });
        liked = true;
        reaction = 'LIKE';
      }

      const hydrated = await tx.socialPost.findUniqueOrThrow({
        where: { id: postId },
        include: POST_INCLUDE,
      });
      return { ok: true as const, liked, reaction, post: formatPost(hydrated, viewer.id) };
    });
  }

  async addComment(viewer: ScopeViewer, postId: string, raw: unknown) {
    const parsed = CreateSocialCommentSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw error('INVALID_INPUT', 'Invalid comment payload', HttpStatus.BAD_REQUEST, parsed.error.issues);
    }
    const body = parsed.data;

    return this.prisma.withIdentity(viewer.id, async (tx) => {
      await this.assertCanViewGroupPost(tx, viewer.id, postId);

      let resolvedParentId: string | null = null;
      if (body.parentId) {
        const parent = await tx.socialComment.findUnique({
          where: { id: body.parentId },
          select: { id: true, postId: true, parentId: true },
        });
        if (!parent || parent.postId !== postId) {
          throw error('BAD_REQUEST', 'Parent comment does not belong to this post', HttpStatus.BAD_REQUEST);
        }
        resolvedParentId = parent.parentId ?? parent.id;
      }

      const author = await tx.user.findUnique({
        where: { id: viewer.id },
        select: { name: true, role: true },
      });
      if (!author) {
        throw error('UNAUTHORIZED', 'Unknown author', HttpStatus.UNAUTHORIZED);
      }

      const mentionedUserIds = Array.from(new Set(body.mentionedUserIds ?? []));
      const created = await tx.socialComment.create({
        data: {
          postId,
          parentId: resolvedParentId,
          authorId: viewer.id,
          authorName: author.name,
          authorRole: author.role,
          content: body.content,
          mentionedUserIds,
          tenantId: null,
        },
      });

      const hydrated = await tx.socialPost.findUniqueOrThrow({
        where: { id: postId },
        include: POST_INCLUDE,
      });

      return {
        ok: true as const,
        comment: {
          id: created.id,
          postId: created.postId,
          parentId: created.parentId ?? null,
          authorId: created.authorId,
          authorName: created.authorName,
          authorRole: created.authorRole,
          content: created.content,
          mentionedUserIds: created.mentionedUserIds ?? [],
          createdAt: created.createdAt.toISOString(),
        },
        post: formatPost(hydrated, viewer.id),
      };
    });
  }

  async toggleSave(viewer: ScopeViewer, postId: string) {
    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const existing = await tx.socialPostSave.findUnique({
        where: { postId_userId: { postId, userId: viewer.id } },
      });
      if (existing) {
        await tx.socialPostSave.delete({ where: { id: existing.id } });
        return { saved: false as const };
      }
      await tx.socialPostSave.create({ data: { postId, userId: viewer.id } });
      return { saved: true as const };
    });
  }

  async toggleHide(viewer: ScopeViewer, postId: string) {
    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const existing = await tx.socialPostHide.findUnique({
        where: { postId_userId: { postId, userId: viewer.id } },
      });
      if (existing) {
        await tx.socialPostHide.delete({ where: { id: existing.id } });
        return { hidden: false as const };
      }
      await tx.socialPostHide.create({ data: { postId, userId: viewer.id } });
      return { hidden: true as const };
    });
  }

  async listSavedIds(viewer: ScopeViewer): Promise<string[]> {
    const rows = await this.prisma.socialPostSave.findMany({ where: { userId: viewer.id }, select: { postId: true } });
    return rows.map((row) => row.postId);
  }

  async listHiddenIds(viewer: ScopeViewer): Promise<string[]> {
    const rows = await this.prisma.socialPostHide.findMany({ where: { userId: viewer.id }, select: { postId: true } });
    return rows.map((row) => row.postId);
  }

  async getProfile(viewer: ScopeViewer, userId: string) {
    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          avatarUrl: true,
          bio: true,
          coverUrl: true,
          jobTitle: true,
          departmentId: true,
          department: { select: { name: true } },
        },
      });
      if (!target) {
        throw error('NOT_FOUND', 'User profile not found', HttpStatus.NOT_FOUND);
      }

      const [postCount, followerCount, followingCount, friendCount, followRow, friendship] = await Promise.all([
        tx.socialPost.count({ where: { authorId: userId, deletedAt: null } }),
        tx.socialFollow.count({ where: { followingId: userId } }),
        tx.socialFollow.count({ where: { followerId: userId } }),
        tx.socialFriendship.count({
          where: {
            status: 'ACCEPTED',
            OR: [{ requesterId: userId }, { addresseeId: userId }],
          },
        }),
        viewer.id === userId
          ? Promise.resolve(null)
          : tx.socialFollow.findUnique({
              where: { followerId_followingId: { followerId: viewer.id, followingId: userId } },
              select: { id: true },
            }),
        viewer.id === userId
          ? Promise.resolve(null)
          : tx.socialFriendship.findFirst({
              where: {
                OR: [
                  { requesterId: viewer.id, addresseeId: userId },
                  { requesterId: userId, addresseeId: viewer.id },
                ],
              },
              select: { id: true, requesterId: true, status: true },
            }),
      ]);

      let friendshipStatus: 'NONE' | 'PENDING_SENT' | 'PENDING_RECEIVED' | 'ACCEPTED' = 'NONE';
      if (friendship) {
        if (friendship.status === 'ACCEPTED') {
          friendshipStatus = 'ACCEPTED';
        } else if (friendship.status === 'PENDING') {
          friendshipStatus = friendship.requesterId === viewer.id ? 'PENDING_SENT' : 'PENDING_RECEIVED';
        }
      }

      return {
        id: target.id,
        name: target.name,
        email: target.email,
        role: target.role,
        avatarUrl: target.avatarUrl ?? null,
        bio: target.bio ?? null,
        coverUrl: target.coverUrl ?? null,
        jobTitle: target.jobTitle ?? null,
        departmentId: target.departmentId ?? null,
        departmentName: target.department?.name ?? null,
        postCount,
        followerCount,
        followingCount,
        friendCount,
        isFollowedByMe: Boolean(followRow),
        friendshipStatus,
        friendshipId: friendship?.id ?? null,
      };
    });
  }

  async updateProfile(viewer: ScopeViewer, raw: unknown) {
    const parsed = UpdateSocialProfileSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw error('INVALID_INPUT', 'Invalid profile update payload', HttpStatus.BAD_REQUEST, parsed.error.issues);
    }
    const body = parsed.data;
    await this.prisma.withIdentity(viewer.id, (tx) =>
      tx.user.update({
        where: { id: viewer.id },
        data: {
          ...(body.bio !== undefined ? { bio: body.bio?.trim() || null } : {}),
          ...(body.coverUrl !== undefined ? { coverUrl: body.coverUrl?.trim() || null } : {}),
          ...(body.birthDate !== undefined
            ? { birthDate: body.birthDate ? new Date(`${body.birthDate}T00:00:00.000Z`) : null }
            : {}),
        },
      }),
    );
    return { ok: true as const, profile: await this.getProfile(viewer, viewer.id) };
  }

  async toggleFollow(viewer: ScopeViewer, targetUserId: string) {
    if (viewer.id === targetUserId) {
      throw error('BAD_REQUEST', 'Cannot follow yourself', HttpStatus.BAD_REQUEST);
    }
    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const target = await tx.user.findUnique({ where: { id: targetUserId }, select: { id: true } });
      if (!target) {
        throw error('NOT_FOUND', 'User not found', HttpStatus.NOT_FOUND);
      }
      const key = { followerId: viewer.id, followingId: targetUserId };
      const existing = await tx.socialFollow.findUnique({ where: { followerId_followingId: key } });
      let following = false;
      if (existing) {
        await tx.socialFollow.delete({ where: { id: existing.id } });
      } else {
        await tx.socialFollow.create({ data: key });
        following = true;
      }
      const followerCount = await tx.socialFollow.count({ where: { followingId: targetUserId } });
      return { ok: true as const, following, followerCount };
    });
  }

  async listFollowingIds(viewer: ScopeViewer): Promise<string[]> {
    const rows = await this.prisma.socialFollow.findMany({
      where: { followerId: viewer.id },
      select: { followingId: true },
    });
    return rows.map((row) => row.followingId);
  }

  async sendFriendRequest(viewer: ScopeViewer, targetUserId: string) {
    if (viewer.id === targetUserId) {
      throw error('BAD_REQUEST', 'Cannot add yourself as a friend', HttpStatus.BAD_REQUEST);
    }
    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const target = await tx.user.findUnique({ where: { id: targetUserId }, select: { id: true } });
      if (!target) {
        throw error('NOT_FOUND', 'User not found', HttpStatus.NOT_FOUND);
      }
      const existing = await tx.socialFriendship.findFirst({
        where: {
          OR: [
            { requesterId: viewer.id, addresseeId: targetUserId },
            { requesterId: targetUserId, addresseeId: viewer.id },
          ],
        },
      });
      if (existing) {
        if (existing.status === 'ACCEPTED') {
          return { ok: true as const, friendship: existing };
        }
        // Reverse pending request -> accept immediately
        if (existing.status === 'PENDING' && existing.requesterId === targetUserId) {
          const accepted = await tx.socialFriendship.update({
            where: { id: existing.id },
            data: { status: 'ACCEPTED' },
          });
          return { ok: true as const, friendship: accepted };
        }
        if (existing.status === 'DECLINED') {
          const reopened = await tx.socialFriendship.update({
            where: { id: existing.id },
            data: { requesterId: viewer.id, addresseeId: targetUserId, status: 'PENDING' },
          });
          return { ok: true as const, friendship: reopened };
        }
        return { ok: true as const, friendship: existing };
      }

      const created = await tx.socialFriendship.create({
        data: { requesterId: viewer.id, addresseeId: targetUserId, status: 'PENDING' },
      });
      return { ok: true as const, friendship: created };
    });
  }

  async respondFriendRequest(viewer: ScopeViewer, friendshipId: string, raw: unknown) {
    const parsed = RespondFriendRequestSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw error('INVALID_INPUT', 'Invalid friend response payload', HttpStatus.BAD_REQUEST, parsed.error.issues);
    }
    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const existing = await tx.socialFriendship.findUnique({ where: { id: friendshipId } });
      if (!existing || existing.status !== 'PENDING') {
        throw error('NOT_FOUND', 'Pending friend request not found', HttpStatus.NOT_FOUND);
      }
      if (existing.addresseeId !== viewer.id) {
        throw error('FORBIDDEN', 'Only the recipient may respond to this friend request', HttpStatus.FORBIDDEN);
      }
      const status = parsed.data.action === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED';
      const updated = await tx.socialFriendship.update({
        where: { id: friendshipId },
        data: { status },
      });
      return { ok: true as const, friendship: updated };
    });
  }

  async removeFriend(viewer: ScopeViewer, targetUserId: string) {
    return this.prisma.withIdentity(viewer.id, async (tx) => {
      await tx.socialFriendship.deleteMany({
        where: {
          OR: [
            { requesterId: viewer.id, addresseeId: targetUserId },
            { requesterId: targetUserId, addresseeId: viewer.id },
          ],
        },
      });
      return { ok: true as const };
    });
  }

  async listFriends(viewer: ScopeViewer) {
    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const rows = await tx.socialFriendship.findMany({
        where: {
          status: { in: ['ACCEPTED', 'PENDING'] },
          OR: [{ requesterId: viewer.id }, { addresseeId: viewer.id }],
        },
        include: {
          requester: {
            select: { id: true, name: true, role: true, avatarUrl: true, department: { select: { name: true } } },
          },
          addressee: {
            select: { id: true, name: true, role: true, avatarUrl: true, department: { select: { name: true } } },
          },
        },
        orderBy: { updatedAt: 'desc' },
      });

      const friends: Array<{
        id: string;
        friendshipId: string;
        name: string;
        role: 'DIRECTOR' | 'MANAGER' | 'EMPLOYEE';
        avatarUrl: string | null;
        departmentName: string | null;
      }> = [];
      const incomingRequests: Array<{
        friendshipId: string;
        user: {
          id: string;
          name: string;
          role: 'DIRECTOR' | 'MANAGER' | 'EMPLOYEE';
          avatarUrl: string | null;
          departmentName: string | null;
        };
        createdAt: string;
      }> = [];
      const outgoingRequests: typeof incomingRequests = [];

      for (const row of rows) {
        if (row.status === 'ACCEPTED') {
          const other = row.requesterId === viewer.id ? row.addressee : row.requester;
          friends.push({
            id: other.id,
            friendshipId: row.id,
            name: other.name,
            role: other.role,
            avatarUrl: other.avatarUrl ?? null,
            departmentName: other.department?.name ?? null,
          });
        } else if (row.status === 'PENDING') {
          if (row.addresseeId === viewer.id) {
            incomingRequests.push({
              friendshipId: row.id,
              user: {
                id: row.requester.id,
                name: row.requester.name,
                role: row.requester.role,
                avatarUrl: row.requester.avatarUrl ?? null,
                departmentName: row.requester.department?.name ?? null,
              },
              createdAt: row.createdAt.toISOString(),
            });
          } else {
            outgoingRequests.push({
              friendshipId: row.id,
              user: {
                id: row.addressee.id,
                name: row.addressee.name,
                role: row.addressee.role,
                avatarUrl: row.addressee.avatarUrl ?? null,
                departmentName: row.addressee.department?.name ?? null,
              },
              createdAt: row.createdAt.toISOString(),
            });
          }
        }
      }

      return { friends, incomingRequests, outgoingRequests };
    });
  }

  async listGroups(viewer: ScopeViewer) {
    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const groups = await tx.socialGroup.findMany({
        where: { deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: {
          owner: { select: { name: true } },
          members: {
            where: { userId: viewer.id },
            select: { role: true, status: true },
          },
          _count: {
            select: {
              members: { where: { status: 'ACTIVE' } },
              posts: { where: { deletedAt: null } },
            },
          },
        },
      });

      return groups.map((g) => {
        const mine = g.members[0];
        return {
          id: g.id,
          name: g.name,
          description: g.description ?? null,
          privacy: g.privacy as SocialGroupPrivacy,
          ownerId: g.ownerId,
          ownerName: g.owner.name,
          departmentId: g.departmentId ?? null,
          projectId: g.projectId ?? null,
          coverUrl: g.coverUrl ?? null,
          memberCount: g._count.members,
          postCount: g._count.posts,
          myRole: (mine?.role as SocialGroupRole | undefined) ?? null,
          myStatus: (mine?.status as SocialGroupMemberStatus | undefined) ?? 'NONE',
          createdAt: g.createdAt.toISOString(),
        };
      });
    });
  }

  async getGroup(viewer: ScopeViewer, groupId: string) {
    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const group = await tx.socialGroup.findFirst({
        where: { id: groupId, deletedAt: null },
        include: {
          owner: { select: { name: true } },
          members: {
            include: {
              user: {
                select: { id: true, name: true, role: true, avatarUrl: true, department: { select: { name: true } } },
              },
            },
            orderBy: { createdAt: 'asc' },
          },
          _count: {
            select: {
              posts: { where: { deletedAt: null } },
            },
          },
        },
      });
      if (!group) {
        throw error('NOT_FOUND', 'Group not found', HttpStatus.NOT_FOUND);
      }

      const mine = group.members.find((m) => m.userId === viewer.id);
      const myStatus: 'NONE' | 'PENDING' | 'ACTIVE' = mine?.status ?? 'NONE';
      const myRole: SocialGroupRole | null = mine?.status === 'ACTIVE' ? mine.role : null;
      const canViewPosts = group.privacy === 'PUBLIC' || myStatus === 'ACTIVE';
      const isAdmin = myRole === 'ADMIN';

      const activeMembers = group.members
        .filter((m) => m.status === 'ACTIVE')
        .map((m) => ({
          userId: m.userId,
          name: m.user.name,
          userRole: m.user.role,
          groupRole: m.role,
          avatarUrl: m.user.avatarUrl ?? null,
          departmentName: m.user.department?.name ?? null,
        }));

      const pendingRequests = isAdmin
        ? group.members
            .filter((m) => m.status === 'PENDING')
            .map((m) => ({
              userId: m.userId,
              name: m.user.name,
              userRole: m.user.role,
              avatarUrl: m.user.avatarUrl ?? null,
              departmentName: m.user.department?.name ?? null,
              requestedAt: m.createdAt.toISOString(),
            }))
        : [];

      return {
        id: group.id,
        name: group.name,
        description: group.description ?? null,
        privacy: group.privacy,
        ownerId: group.ownerId,
        ownerName: group.owner.name,
        coverUrl: group.coverUrl ?? null,
        memberCount: activeMembers.length,
        postCount: group._count.posts,
        myRole,
        myStatus,
        canViewPosts,
        members: canViewPosts ? activeMembers : [],
        pendingRequests,
        createdAt: group.createdAt.toISOString(),
      };
    });
  }

  async createGroup(viewer: ScopeViewer, raw: unknown) {
    const parsed = CreateSocialGroupSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw error('INVALID_INPUT', 'Invalid group payload', HttpStatus.BAD_REQUEST, parsed.error.issues);
    }
    const body = parsed.data;
    const created = await this.prisma.withIdentity(viewer.id, async (tx) => {
      const group = await tx.socialGroup.create({
        data: {
          name: body.name,
          description: body.description?.trim() || null,
          privacy: body.privacy ?? 'PUBLIC',
          departmentId: body.departmentId ?? null,
          projectId: body.projectId ?? null,
          ownerId: viewer.id,
          members: {
            create: {
              userId: viewer.id,
              role: 'ADMIN',
              status: 'ACTIVE',
            },
          },
        },
        include: {
          owner: { select: { name: true } },
        },
      });
      return group;
    });

    return {
      ok: true as const,
      group: {
        id: created.id,
        name: created.name,
        description: created.description ?? null,
        privacy: created.privacy,
        ownerId: created.ownerId,
        ownerName: created.owner.name,
        departmentId: created.departmentId ?? null,
        projectId: created.projectId ?? null,
        coverUrl: created.coverUrl ?? null,
        memberCount: 1,
        postCount: 0,
        myRole: 'ADMIN' as const,
        myStatus: 'ACTIVE' as const,
        createdAt: created.createdAt.toISOString(),
      },
    };
  }

  async joinGroup(viewer: ScopeViewer, groupId: string) {
    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const group = await tx.socialGroup.findFirst({
        where: { id: groupId, deletedAt: null },
        select: { id: true, privacy: true },
      });
      if (!group) {
        throw error('NOT_FOUND', 'Group not found', HttpStatus.NOT_FOUND);
      }

      const existing = await tx.socialGroupMember.findUnique({
        where: { groupId_userId: { groupId, userId: viewer.id } },
      });
      if (existing) {
        return { ok: true as const, status: existing.status };
      }

      const status: SocialGroupMemberStatus = group.privacy === 'PUBLIC' ? 'ACTIVE' : 'PENDING';
      const created = await tx.socialGroupMember.create({
        data: { groupId, userId: viewer.id, role: 'MEMBER', status },
      });
      return { ok: true as const, status: created.status };
    });
  }

  async addGroupMember(viewer: ScopeViewer, groupId: string, raw: unknown) {
    const parsed = AddSocialGroupMemberSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw error('INVALID_INPUT', 'Invalid add member payload', HttpStatus.BAD_REQUEST, parsed.error.issues);
    }
    const targetUserId = parsed.data.userId;

    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const group = await tx.socialGroup.findFirst({
        where: { id: groupId, deletedAt: null },
        select: { id: true },
      });
      if (!group) {
        throw error('NOT_FOUND', 'Group not found', HttpStatus.NOT_FOUND);
      }
      const caller = await tx.socialGroupMember.findUnique({
        where: { groupId_userId: { groupId, userId: viewer.id } },
      });
      if (!caller || caller.status !== 'ACTIVE' || caller.role !== 'ADMIN') {
        throw error('FORBIDDEN', 'Only group admins may add members directly', HttpStatus.FORBIDDEN);
      }
      const targetUser = await tx.user.findUnique({ where: { id: targetUserId }, select: { id: true } });
      if (!targetUser) {
        throw error('NOT_FOUND', 'User not found', HttpStatus.NOT_FOUND);
      }

      const member = await tx.socialGroupMember.upsert({
        where: { groupId_userId: { groupId, userId: targetUserId } },
        update: { status: 'ACTIVE' },
        create: { groupId, userId: targetUserId, role: 'MEMBER', status: 'ACTIVE' },
      });
      return { ok: true as const, member };
    });
  }

  async respondGroupJoin(viewer: ScopeViewer, groupId: string, targetUserId: string, raw: unknown) {
    const parsed = RespondGroupJoinSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw error('INVALID_INPUT', 'Invalid join response payload', HttpStatus.BAD_REQUEST, parsed.error.issues);
    }

    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const caller = await tx.socialGroupMember.findUnique({
        where: { groupId_userId: { groupId, userId: viewer.id } },
      });
      if (!caller || caller.status !== 'ACTIVE' || caller.role !== 'ADMIN') {
        throw error('FORBIDDEN', 'Only group admins may review join requests', HttpStatus.FORBIDDEN);
      }

      const pending = await tx.socialGroupMember.findUnique({
        where: { groupId_userId: { groupId, userId: targetUserId } },
      });
      if (!pending || pending.status !== 'PENDING') {
        throw error('NOT_FOUND', 'Pending join request not found', HttpStatus.NOT_FOUND);
      }

      if (parsed.data.action === 'DECLINE') {
        await tx.socialGroupMember.delete({ where: { id: pending.id } });
        return { ok: true as const, status: 'NONE' as const };
      }

      const approved = await tx.socialGroupMember.update({
        where: { id: pending.id },
        data: { status: 'ACTIVE' },
      });
      return { ok: true as const, status: approved.status };
    });
  }

  async leaveGroup(viewer: ScopeViewer, groupId: string) {
    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const existing = await tx.socialGroupMember.findUnique({
        where: { groupId_userId: { groupId, userId: viewer.id } },
      });
      if (!existing) {
        return { ok: true as const };
      }
      if (existing.role === 'ADMIN' && existing.status === 'ACTIVE') {
        const otherAdmins = await tx.socialGroupMember.count({
          where: { groupId, role: 'ADMIN', status: 'ACTIVE', userId: { not: viewer.id } },
        });
        if (otherAdmins === 0) {
          throw error(
            'BAD_REQUEST',
            'Sole group admin cannot leave without deleting the group or adding another admin',
            HttpStatus.BAD_REQUEST,
          );
        }
      }
      await tx.socialGroupMember.delete({ where: { id: existing.id } });
      return { ok: true as const };
    });
  }

  async deleteGroup(viewer: ScopeViewer, groupId: string) {
    return this.prisma.withIdentity(viewer.id, async (tx) => {
      const group = await tx.socialGroup.findFirst({ where: { id: groupId, deletedAt: null } });
      if (!group) {
        throw error('NOT_FOUND', 'Group not found', HttpStatus.NOT_FOUND);
      }
      const caller = await tx.socialGroupMember.findUnique({
        where: { groupId_userId: { groupId, userId: viewer.id } },
      });
      const isAdmin = caller?.status === 'ACTIVE' && caller.role === 'ADMIN';
      if (group.ownerId !== viewer.id && !isAdmin) {
        throw error('FORBIDDEN', 'Only group admin may delete this group', HttpStatus.FORBIDDEN);
      }
      const now = new Date();
      const purgeAt = new Date(now.getTime() + TRASH_RETENTION_MS);
      await tx.socialGroup.update({
        where: { id: groupId },
        data: { deletedAt: now, purgeAt },
      });
      return { ok: true as const, id: groupId };
    });
  }
}
