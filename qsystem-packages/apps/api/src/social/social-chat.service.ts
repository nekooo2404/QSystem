import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Prisma, Role, SocialConversationType, SocialGroupRole } from '@prisma/client';
import {
  AddConversationMembersSchema,
  ArchiveConversationSchema,
  CreateSocialConversationSchema,
  DeleteSocialMessageModeSchema,
  SendSocialMessageSchema,
} from '@qsystem/contracts';
import { AuditService } from '../common/audit.service';
import { PrismaService, type ScopeViewer } from '../prisma/prisma.service';
import { SocialChatGateway } from './social-chat.gateway';
import { SocialMediaAdapter } from './social-media.adapter';

interface SafeParseSchema<T> {
  safeParse(
    input: unknown,
  ): { success: true; data: T } | { success: false; error: { issues: unknown } };
}

function parseOrBadRequest<T>(schema: SafeParseSchema<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new HttpException(
      {
        code: 'INVALID_INPUT',
        message: 'Validation failed',
        details: result.error.issues,
      },
      HttpStatus.BAD_REQUEST,
    );
  }
  return result.data;
}

export interface ChatMediaDto {
  id: string;
  kind: 'IMAGE' | 'VIDEO' | 'FILE';
  provider: 'LOCAL' | 'R2' | 'CLOUDFLARE_STREAM';
  url: string;
  thumbnailUrl: string | null;
  streamUid: string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
}

export interface ChatMemberDto {
  userId: string;
  name: string;
  role: Role;
  avatarUrl: string | null;
  departmentName: string | null;
  groupRole: SocialGroupRole;
  lastReadAt: string | null;
}

export interface ChatMessageDto {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderAvatarUrl: string | null;
  content: string;
  revoked: boolean;
  revokedAt: string | null;
  media: ChatMediaDto | null;
  createdAt: string;
}

export interface ChatConversationDto {
  id: string;
  type: SocialConversationType;
  title: string | null;
  displayName: string;
  avatarUrl: string | null;
  members: ChatMemberDto[];
  lastMessage: ChatMessageDto | null;
  unreadCount: number;
  archived: boolean;
  archivedAt: string | null;
  clearedBeforeAt: string | null;
  lastMessageAt: string | null;
  createdAt: string;
}

const MEMBER_SELECT = {
  userId: true,
  role: true,
  archivedAt: true,
  clearedBeforeAt: true,
  lastReadAt: true,
} as const;

const MESSAGE_INCLUDE = {
  media: true,
} as const;

type PublicChatUser = {
  id: string;
  name: string;
  role: Role;
  avatarUrl: string | null;
};

@Injectable()
export class SocialChatService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SocialMediaAdapter) private readonly mediaAdapter: SocialMediaAdapter,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SocialChatGateway) private readonly gateway: SocialChatGateway,
  ) {}

  private mapMedia(m: {
    id: string;
    kind: 'IMAGE' | 'VIDEO' | 'FILE';
    provider: 'LOCAL' | 'R2' | 'CLOUDFLARE_STREAM';
    url: string;
    thumbnailUrl: string | null;
    streamUid: string | null;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    width: number | null;
    height: number | null;
    durationSec: number | null;
  }): ChatMediaDto {
    return {
      id: m.id,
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
    };
  }

  private async loadChatUserMap(
    ids: string[],
    tx?: Prisma.TransactionClient,
  ): Promise<Map<string, PublicChatUser>> {
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (unique.length === 0 || typeof this.prisma.lookupPublicUsers !== 'function') return new Map();
    const rows = await this.prisma.lookupPublicUsers({ ids: unique, limit: unique.length }, tx);
    return new Map(
      rows.map((u) => [
        u.id,
        { id: u.id, name: u.name, role: u.role as Role, avatarUrl: u.avatarUrl },
      ]),
    );
  }

  private mapMessage(
    row: {
      id: string;
      conversationId: string;
      senderId: string;
      content: string;
      revokedAt: Date | null;
      createdAt: Date;
      sender?: { id: string; name: string; avatarUrl: string | null } | null;
      media: {
        id: string;
        kind: 'IMAGE' | 'VIDEO' | 'FILE';
        provider: 'LOCAL' | 'R2' | 'CLOUDFLARE_STREAM';
        url: string;
        thumbnailUrl: string | null;
        streamUid: string | null;
        fileName: string;
        mimeType: string;
        sizeBytes: number;
        width: number | null;
        height: number | null;
        durationSec: number | null;
      } | null;
    },
    userMap?: Map<string, PublicChatUser>,
  ): ChatMessageDto {
    const revoked = row.revokedAt !== null;
    const senderInfo = row.sender ?? userMap?.get(row.senderId);
    return {
      id: row.id,
      conversationId: row.conversationId,
      senderId: row.senderId,
      senderName: senderInfo?.name ?? 'Thành viên',
      senderAvatarUrl: senderInfo?.avatarUrl ?? null,
      content: revoked ? '' : row.content,
      revoked,
      revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
      media: revoked || !row.media ? null : this.mapMedia(row.media),
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async requireMembershipTx(
    tx: Prisma.TransactionClient,
    viewerId: string,
    conversationId: string,
  ) {
    const member = await tx.socialConversationMember.findUnique({
      where: { conversationId_userId: { conversationId, userId: viewerId } },
      include: {
        conversation: {
          include: {
            members: { select: MEMBER_SELECT },
          },
        },
      },
    });
    if (!member) {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'You are not a member of this conversation' },
        HttpStatus.FORBIDDEN,
      );
    }
    return member;
  }

  private mapConversationDto(
    viewerId: string,
    conv: {
      id: string;
      type: SocialConversationType;
      title: string | null;
      lastMessageId?: string | null;
      lastMessageAt: Date | null;
      createdAt: Date;
      members: Array<{
        userId: string;
        role: SocialGroupRole;
        archivedAt: Date | null;
        clearedBeforeAt: Date | null;
        lastReadAt: Date | null;
        user?: {
          id: string;
          name: string;
          role: Role;
          avatarUrl: string | null;
          department: { name: string } | null;
        } | null;
      }>;
    },
    latestMsg: Parameters<SocialChatService['mapMessage']>[0] | null,
    unreadCount: number,
    userMap?: Map<string, PublicChatUser>,
  ): ChatConversationDto {
    const myRow = conv.members.find((m) => m.userId === viewerId);
    const clearedBeforeAt = myRow?.clearedBeforeAt ?? null;

    const members: ChatMemberDto[] = conv.members.map((m) => {
      const u = m.user ?? userMap?.get(m.userId);
      return {
        userId: m.userId,
        name: u?.name ?? 'Thành viên',
        role: (u?.role as Role) ?? 'EMPLOYEE',
        avatarUrl: u?.avatarUrl ?? null,
        departmentName: m.user?.department?.name ?? null,
        groupRole: m.role,
        lastReadAt: m.lastReadAt ? m.lastReadAt.toISOString() : null,
      };
    });

    const peer = conv.type === 'DIRECT' ? members.find((m) => m.userId !== viewerId) ?? members[0] : null;
    const displayName =
      conv.type === 'DIRECT'
        ? (peer?.name ?? 'Cuộc trò chuyện')
        : (conv.title?.trim() || members.map((m) => m.name).slice(0, 3).join(', '));
    const avatarUrl = conv.type === 'DIRECT' ? (peer?.avatarUrl ?? null) : null;

    return {
      id: conv.id,
      type: conv.type,
      title: conv.title,
      displayName,
      avatarUrl,
      members,
      lastMessage: latestMsg ? this.mapMessage(latestMsg, userMap) : null,
      unreadCount,
      archived: Boolean(myRow?.archivedAt),
      archivedAt: myRow?.archivedAt ? myRow.archivedAt.toISOString() : null,
      clearedBeforeAt: clearedBeforeAt ? clearedBeforeAt.toISOString() : null,
      lastMessageAt: latestMsg
        ? latestMsg.createdAt.toISOString()
        : conv.lastMessageAt
          ? conv.lastMessageAt.toISOString()
          : null,
      createdAt: conv.createdAt.toISOString(),
    };
  }

  /**
   * Batched DTO hydration: replaces the previous 1 + 2N per-conversation queries
   * with O(1) batched queries (1 latest-message lookup + 1 grouped unread count)
   * while preserving per-user `hiddenBy`, `clearedBeforeAt`, `revokedAt`, and membership rules.
   */
  private async buildConversationDtosBatch(
    tx: Prisma.TransactionClient,
    viewerId: string,
    conversations: Array<{
      id: string;
      type: SocialConversationType;
      title: string | null;
      lastMessageId?: string | null;
      lastMessageAt: Date | null;
      createdAt: Date;
      members: Array<{
        userId: string;
        role: SocialGroupRole;
        archivedAt: Date | null;
        clearedBeforeAt: Date | null;
        lastReadAt: Date | null;
        user?: {
          id: string;
          name: string;
          role: Role;
          avatarUrl: string | null;
          department: { name: string } | null;
        } | null;
      }>;
    }>,
  ): Promise<ChatConversationDto[]> {
    if (conversations.length === 0) return [];

    const clearedByConv = new Map<string, Date | null>();
    const unreadAfterByConv = new Map<string, Date | null>();
    const fastLastMessageIds: string[] = [];

    for (const conv of conversations) {
      const myRow = conv.members.find((m) => m.userId === viewerId);
      const clearedBeforeAt = myRow?.clearedBeforeAt ?? null;
      const lastReadAt = myRow?.lastReadAt ?? null;
      clearedByConv.set(conv.id, clearedBeforeAt);

      const unreadAfter =
        lastReadAt && clearedBeforeAt
          ? lastReadAt > clearedBeforeAt
            ? lastReadAt
            : clearedBeforeAt
          : (lastReadAt ?? clearedBeforeAt);
      unreadAfterByConv.set(conv.id, unreadAfter);

      if (conv.lastMessageId) {
        fastLastMessageIds.push(conv.lastMessageId);
      }
    }

    // Batch Query 2: hydrate latest messages via `lastMessageId` fast-path
    const latestByConv = new Map<string, Parameters<SocialChatService['mapMessage']>[0]>();
    if (fastLastMessageIds.length > 0) {
      const fastRows = await tx.socialMessage.findMany({
        where: {
          id: { in: fastLastMessageIds },
          hiddenBy: { none: { userId: viewerId } },
        },
        include: MESSAGE_INCLUDE,
      });
      for (const row of fastRows) {
        const cleared = clearedByConv.get(row.conversationId);
        if (!cleared || row.createdAt > cleared) {
          latestByConv.set(row.conversationId, row);
        }
      }
    }

    // Fallback batch (only for conversations without `lastMessageId` or where the latest was hidden)
    const fallbackConditions: Prisma.SocialMessageWhereInput[] = [];
    for (const conv of conversations) {
      if (latestByConv.has(conv.id)) continue;
      // If lastMessageId existed and was strictly older than clearedBeforeAt, there can be no newer message
      if (conv.lastMessageId && conv.lastMessageAt) {
        const cleared = clearedByConv.get(conv.id);
        if (cleared && conv.lastMessageAt <= cleared) continue;
      }
      const cleared = clearedByConv.get(conv.id);
      fallbackConditions.push({
        conversationId: conv.id,
        ...(cleared ? { createdAt: { gt: cleared } } : {}),
      });
    }
    if (fallbackConditions.length > 0) {
      const fallbackRows = await tx.socialMessage.findMany({
        where: {
          hiddenBy: { none: { userId: viewerId } },
          OR: fallbackConditions,
        },
        orderBy: [{ conversationId: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
        distinct: ['conversationId'],
        include: MESSAGE_INCLUDE,
      });
      for (const row of fallbackRows) {
        latestByConv.set(row.conversationId, row);
      }
    }

    // Batch Query 3: single grouped unread count across all conversations
    const unreadOrFilters: Prisma.SocialMessageWhereInput[] = conversations.map((conv) => {
      const after = unreadAfterByConv.get(conv.id);
      return {
        conversationId: conv.id,
        ...(after ? { createdAt: { gt: after } } : {}),
      };
    });

    const unreadGroups = await tx.socialMessage.groupBy({
      by: ['conversationId'],
      where: {
        senderId: { not: viewerId },
        hiddenBy: { none: { userId: viewerId } },
        OR: unreadOrFilters,
      },
      _count: { _all: true },
    });
    const unreadByConv = new Map<string, number>();
    for (const group of unreadGroups) {
      unreadByConv.set(group.conversationId, group._count._all);
    }

    const userIds: string[] = [];
    for (const conv of conversations) {
      for (const m of conv.members) userIds.push(m.userId);
      const lm = latestByConv.get(conv.id);
      if (lm) userIds.push(lm.senderId);
    }
    const userMap = await this.loadChatUserMap(userIds, tx);

    return conversations.map((conv) =>
      this.mapConversationDto(
        viewerId,
        conv,
        latestByConv.get(conv.id) ?? null,
        unreadByConv.get(conv.id) ?? 0,
        userMap,
      ),
    );
  }

  async listConversations(
    viewer: ScopeViewer,
    options: { archived?: boolean; q?: string; limit?: number; offset?: number } = {},
  ): Promise<ChatConversationDto[]> {
    const showArchived = Boolean(options.archived);
    const search = options.q?.trim().toLowerCase() ?? '';
    const limit = Math.min(Math.max(Number(options.limit ?? 50) || 50, 1), 100);
    const offset = Math.max(Number(options.offset ?? 0) || 0, 0);

    return this.prisma.withIdentity(viewer, async (tx) => {
      // Batch Query 1: paginated conversation memberships (ordered by recent activity)
      const memberships = await tx.socialConversationMember.findMany({
        where: {
          userId: viewer.id,
          archivedAt: showArchived ? { not: null } : null,
        },
        include: {
          conversation: {
            include: {
              members: { select: MEMBER_SELECT },
            },
          },
        },
        orderBy: [
          { conversation: { lastMessageAt: 'desc' } },
          { conversation: { updatedAt: 'desc' } },
        ],
        skip: offset,
        take: limit,
      });

      const dtos = await this.buildConversationDtosBatch(
        tx,
        viewer.id,
        memberships.map((m) => m.conversation),
      );

      const visible = dtos.filter((c) => {
        if (c.clearedBeforeAt && !c.lastMessage) {
          return false;
        }
        if (search) {
          const hay = `${c.displayName} ${c.members.map((m) => m.name).join(' ')} ${c.lastMessage?.content ?? ''}`.toLowerCase();
          return hay.includes(search);
        }
        return true;
      });

      visible.sort((a, b) => {
        const ta = new Date(a.lastMessageAt ?? a.createdAt).getTime();
        const tb = new Date(b.lastMessageAt ?? b.createdAt).getTime();
        return tb - ta;
      });

      return visible;
    });
  }

  async createConversation(viewer: ScopeViewer, raw: unknown): Promise<ChatConversationDto> {
    const input = parseOrBadRequest(CreateSocialConversationSchema, raw);
    const otherIds = Array.from(new Set(input.memberIds.filter((id) => id !== viewer.id)));
    if (otherIds.length === 0) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'At least one colleague must be selected' },
        HttpStatus.BAD_REQUEST,
      );
    }

    const users = await this.prisma.lookupPublicUsers({
      ids: otherIds,
      limit: otherIds.length,
    });
    if (users.length !== otherIds.length) {
      throw new HttpException(
        { code: 'NOT_FOUND', message: 'One or more selected colleagues were not found' },
        HttpStatus.NOT_FOUND,
      );
    }

    if (input.type === 'DIRECT') {
      const targetId = otherIds[0];
      const directKey = [viewer.id, targetId].sort().join(':');
      const result = await this.prisma.withIdentity(viewer, async (tx) => {
        const existing = await tx.socialConversation.findUnique({
          where: { directKey },
          include: { members: { select: MEMBER_SELECT } },
        });
        if (existing) {
          await tx.socialConversationMember.updateMany({
            where: { conversationId: existing.id, userId: viewer.id, archivedAt: { not: null } },
            data: { archivedAt: null },
          });
          const refreshed = await tx.socialConversation.findUniqueOrThrow({
            where: { id: existing.id },
            include: { members: { select: MEMBER_SELECT } },
          });
          const [dto] = await this.buildConversationDtosBatch(tx, viewer.id, [refreshed]);
          return { dto, created: false, id: existing.id };
        }

        const created = await tx.socialConversation.create({
          data: {
            type: 'DIRECT',
            directKey,
            createdById: viewer.id,
            members: {
              create: [
                { userId: viewer.id, role: 'ADMIN', lastReadAt: new Date() },
                { userId: targetId, role: 'MEMBER' },
              ],
            },
          },
          include: { members: { select: MEMBER_SELECT } },
        });
        const [dto] = await this.buildConversationDtosBatch(tx, viewer.id, [created]);
        return { dto, created: true, id: created.id };
      });
      if (result.created) {
        this.gateway.emitToUsers([viewer.id, targetId], 'chat:conversation_updated', {
          conversationId: result.id,
        });
      }
      return result.dto;
    }

    // GROUP conversation
    const title =
      input.title?.trim() ||
      `Nhóm ${users
        .map((u) => u.name.split(' ').slice(-1)[0])
        .slice(0, 3)
        .join(', ')}`;

    const { dto, id } = await this.prisma.withIdentity(viewer, async (tx) => {
      const created = await tx.socialConversation.create({
        data: {
          type: 'GROUP',
          title,
          createdById: viewer.id,
          members: {
            create: [
              { userId: viewer.id, role: 'ADMIN', lastReadAt: new Date() },
              ...otherIds.map((uid) => ({ userId: uid, role: 'MEMBER' as const })),
            ],
          },
        },
        include: { members: { select: MEMBER_SELECT } },
      });
      const [built] = await this.buildConversationDtosBatch(tx, viewer.id, [created]);
      return { dto: built, id: created.id };
    });

    this.gateway.emitToUsers([viewer.id, ...otherIds], 'chat:conversation_updated', {
      conversationId: id,
    });
    return dto;
  }

  async addMembers(
    viewer: ScopeViewer,
    conversationId: string,
    raw: unknown,
  ): Promise<ChatConversationDto> {
    const input = parseOrBadRequest(AddConversationMembersSchema, raw);
    const { dto, memberIds } = await this.prisma.withIdentity(viewer, async (tx) => {
      const membership = await this.requireMembershipTx(tx, viewer.id, conversationId);
      if (membership.conversation.type !== 'GROUP') {
        throw new HttpException(
          { code: 'INVALID_INPUT', message: 'Cannot add members to a direct conversation' },
          HttpStatus.BAD_REQUEST,
        );
      }

      const existingIds = new Set(membership.conversation.members.map((m) => m.userId));
      const toAdd = Array.from(new Set(input.memberIds)).filter((id) => !existingIds.has(id));
      if (toAdd.length > 0) {
        const validUsers = await this.prisma.lookupPublicUsers(
          {
            ids: toAdd,
            limit: toAdd.length,
          },
          tx,
        );
        await tx.socialConversationMember.createMany({
          data: validUsers.map((u) => ({
            conversationId,
            userId: u.id,
            role: 'MEMBER' as const,
          })),
          skipDuplicates: true,
        });
      }

      const updated = await tx.socialConversation.findUniqueOrThrow({
        where: { id: conversationId },
        include: { members: { select: MEMBER_SELECT } },
      });
      const [built] = await this.buildConversationDtosBatch(tx, viewer.id, [updated]);
      return { dto: built, memberIds: updated.members.map((m) => m.userId) };
    });
    this.gateway.emitToUsers(memberIds, 'chat:conversation_updated', { conversationId });
    return dto;
  }

  async listMessages(
    viewer: ScopeViewer,
    conversationId: string,
    options: { limit?: number; before?: string } = {},
  ): Promise<{ messages: ChatMessageDto[]; members: ChatMemberDto[] }> {
    const limit = Math.min(Math.max(Number(options.limit ?? 50) || 50, 1), 100);
    const beforeDate = options.before ? new Date(options.before) : null;
    const validBefore = beforeDate && !Number.isNaN(beforeDate.getTime()) ? beforeDate : null;

    return this.prisma.withIdentity(viewer, async (tx) => {
      const membership = await this.requireMembershipTx(tx, viewer.id, conversationId);
      const createdAtFilter: { gt?: Date; lt?: Date } = {};
      if (membership.clearedBeforeAt) createdAtFilter.gt = membership.clearedBeforeAt;
      if (validBefore) createdAtFilter.lt = validBefore;

      const rows = await tx.socialMessage.findMany({
        where: {
          conversationId,
          hiddenBy: { none: { userId: viewer.id } },
          ...(Object.keys(createdAtFilter).length > 0 ? { createdAt: createdAtFilter } : {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
        include: MESSAGE_INCLUDE,
      });

      const userMap = await this.loadChatUserMap(
        [
          ...membership.conversation.members.map((m) => m.userId),
          ...rows.map((r) => r.senderId),
        ],
        tx,
      );

      const members: ChatMemberDto[] = membership.conversation.members.map((m) => {
        const u = userMap.get(m.userId);
        return {
          userId: m.userId,
          name: u?.name ?? 'Thành viên',
          role: (u?.role as Role) ?? 'EMPLOYEE',
          avatarUrl: u?.avatarUrl ?? null,
          departmentName: null,
          groupRole: m.role,
          lastReadAt: m.lastReadAt ? m.lastReadAt.toISOString() : null,
        };
      });

      return {
        messages: rows.reverse().map((r) => this.mapMessage(r, userMap)),
        members,
      };
    });
  }

  async sendMessage(
    viewer: ScopeViewer,
    conversationId: string,
    raw: unknown,
  ): Promise<ChatMessageDto> {
    const input = parseOrBadRequest(SendSocialMessageSchema, raw);
    const now = new Date();

    const { created, memberIds } = await this.prisma.withIdentity(viewer, async (tx) => {
      const membership = await this.requireMembershipTx(tx, viewer.id, conversationId);

      if (input.mediaId) {
        const media = await tx.socialPostMedia.findUnique({
          where: { id: input.mediaId },
          select: { id: true, uploaderId: true },
        });
        if (!media || media.uploaderId !== viewer.id) {
          throw new HttpException(
            { code: 'INVALID_INPUT', message: 'Invalid media attachment' },
            HttpStatus.BAD_REQUEST,
          );
        }
      }

      const msg = await tx.socialMessage.create({
        data: {
          conversationId,
          senderId: viewer.id,
          content: input.content,
          mediaId: input.mediaId ?? null,
        },
        include: MESSAGE_INCLUDE,
      });

      await tx.socialConversation.update({
        where: { id: conversationId },
        data: { lastMessageId: msg.id, lastMessageAt: now },
      });

      await tx.socialConversationMember.update({
        where: { conversationId_userId: { conversationId, userId: viewer.id } },
        data: { lastReadAt: now, archivedAt: null },
      });

      return {
        created: msg,
        memberIds: membership.conversation.members.map((m) => m.userId),
      };
    });

    const userMap = await this.loadChatUserMap([created.senderId]);
    const dto = this.mapMessage(created, userMap);
    this.gateway.emitToUsers(memberIds, 'chat:message_created', {
      conversationId,
      message: dto,
    });
    return dto;
  }

  async markRead(viewer: ScopeViewer, conversationId: string): Promise<{ lastReadAt: string }> {
    const now = new Date();
    const memberIds = await this.prisma.withIdentity(viewer, async (tx) => {
      const membership = await this.requireMembershipTx(tx, viewer.id, conversationId);
      await tx.socialConversationMember.update({
        where: { conversationId_userId: { conversationId, userId: viewer.id } },
        data: { lastReadAt: now },
      });
      return membership.conversation.members.map((m) => m.userId);
    });

    const payload = {
      conversationId,
      userId: viewer.id,
      lastReadAt: now.toISOString(),
    };
    this.gateway.emitToUsers(memberIds, 'chat:read', payload);
    return { lastReadAt: payload.lastReadAt };
  }

  async deleteMessage(
    viewer: ScopeViewer,
    messageId: string,
    rawMode: string | undefined,
  ): Promise<{ id: string; mode: 'for_me' | 'everyone'; revokedAt?: string }> {
    const mode = parseOrBadRequest(DeleteSocialMessageModeSchema, rawMode ?? 'for_me');

    const { message, mediaToDelete, revokedAt, memberIds } = await this.prisma.withIdentity(
      viewer.id,
      async (tx) => {
        const msg = await tx.socialMessage.findUnique({
          where: { id: messageId },
          include: {
            media: true,
            conversation: {
              include: { members: { select: { userId: true } } },
            },
          },
        });
        if (!msg) {
          throw new HttpException({ code: 'NOT_FOUND', message: 'Message not found' }, HttpStatus.NOT_FOUND);
        }

        const isMember = msg.conversation.members.some((m) => m.userId === viewer.id);
        if (!isMember) {
          throw new HttpException(
            { code: 'FORBIDDEN', message: 'You are not a member of this conversation' },
            HttpStatus.FORBIDDEN,
          );
        }

        if (mode === 'for_me') {
          await tx.socialMessageHidden.upsert({
            where: { messageId_userId: { messageId, userId: viewer.id } },
            create: { messageId, userId: viewer.id },
            update: {},
          });
          await this.audit.writeAuditInTx(tx, {
            actorId: viewer.id,
            action: 'CHAT_HIDE_FOR_ME',
            entity: 'SocialMessage',
            entityId: messageId,
            newData: { conversationId: msg.conversationId },
          });
          return { message: msg, mediaToDelete: null, revokedAt: null, memberIds: [] as string[] };
        }

        if (msg.senderId !== viewer.id) {
          throw new HttpException(
            { code: 'FORBIDDEN', message: 'Only the sender can unsend a message for everyone' },
            HttpStatus.FORBIDDEN,
          );
        }

        const now = new Date();
        await tx.socialMessage.update({
          where: { id: messageId },
          data: {
            content: '',
            mediaId: null,
            revokedAt: now,
          },
        });

        await this.audit.writeAuditInTx(tx, {
          actorId: viewer.id,
          action: 'CHAT_REVOKE_EVERYONE',
          entity: 'SocialMessage',
          entityId: messageId,
          oldData: { hadMedia: Boolean(msg.media) },
          newData: { conversationId: msg.conversationId, revokedAt: now.toISOString() },
        });

        return {
          message: msg,
          mediaToDelete: msg.media,
          revokedAt: now,
          memberIds: msg.conversation.members.map((m) => m.userId),
        };
      },
    );

    if (mode === 'for_me') {
      this.gateway.emitToUsers([viewer.id], 'chat:message_hidden', {
        conversationId: message.conversationId,
        messageId,
      });
      return { id: messageId, mode: 'for_me' };
    }

    if (mediaToDelete && !mediaToDelete.postId && !mediaToDelete.albumId) {
      await this.mediaAdapter.deleteMediaObject(mediaToDelete);
      await this.prisma.socialPostMedia.delete({ where: { id: mediaToDelete.id } }).catch(() => {
        /* ignore if already deleted */
      });
    }

    const revokedIso = revokedAt!.toISOString();
    this.gateway.emitToUsers(memberIds, 'chat:message_revoked', {
      conversationId: message.conversationId,
      messageId,
      revokedAt: revokedIso,
    });

    return { id: messageId, mode: 'everyone', revokedAt: revokedIso };
  }

  async clearConversationHistory(
    viewer: ScopeViewer,
    conversationId: string,
  ): Promise<{ clearedBeforeAt: string }> {
    const now = new Date();
    await this.prisma.withIdentity(viewer, async (tx) => {
      await this.requireMembershipTx(tx, viewer.id, conversationId);
      await tx.socialConversationMember.update({
        where: { conversationId_userId: { conversationId, userId: viewer.id } },
        data: { clearedBeforeAt: now, lastReadAt: now },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CHAT_CLEAR_HISTORY',
        entity: 'SocialConversation',
        entityId: conversationId,
        newData: { clearedBeforeAt: now.toISOString() },
      });
    });

    this.gateway.emitToUsers([viewer.id], 'chat:conversation_cleared', {
      conversationId,
      clearedBeforeAt: now.toISOString(),
    });

    return { clearedBeforeAt: now.toISOString() };
  }

  async setConversationArchived(
    viewer: ScopeViewer,
    conversationId: string,
    raw: unknown,
  ): Promise<{ archived: boolean; archivedAt: string | null }> {
    const input = parseOrBadRequest(ArchiveConversationSchema, raw);
    const archivedAt = input.archived ? new Date() : null;

    await this.prisma.withIdentity(viewer, async (tx) => {
      await this.requireMembershipTx(tx, viewer.id, conversationId);
      await tx.socialConversationMember.update({
        where: { conversationId_userId: { conversationId, userId: viewer.id } },
        data: { archivedAt },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: input.archived ? 'CHAT_ARCHIVE' : 'CHAT_UNARCHIVE',
        entity: 'SocialConversation',
        entityId: conversationId,
        newData: { archived: input.archived },
      });
    });

    this.gateway.emitToUsers([viewer.id], 'chat:conversation_updated', { conversationId });

    return {
      archived: input.archived,
      archivedAt: archivedAt ? archivedAt.toISOString() : null,
    };
  }

  async listFriendsPresence(viewer: ScopeViewer): Promise<
    Array<{
      id: string;
      name: string;
      avatarUrl: string | null;
      departmentName: string | null;
      online: boolean;
    }>
  > {
    const friendships = await this.prisma.socialFriendship.findMany({
      where: {
        status: 'ACCEPTED',
        OR: [{ requesterId: viewer.id }, { addresseeId: viewer.id }],
      },
      include: {
        requester: {
          select: {
            id: true,
            name: true,
            avatarUrl: true,
            status: true,
            department: { select: { name: true } },
          },
        },
        addressee: {
          select: {
            id: true,
            name: true,
            avatarUrl: true,
            status: true,
            department: { select: { name: true } },
          },
        },
      },
    });

    const seen = new Set<string>();
    const result: Array<{
      id: string;
      name: string;
      avatarUrl: string | null;
      departmentName: string | null;
      online: boolean;
    }> = [];

    for (const f of friendships) {
      const friend = f.requesterId === viewer.id ? f.addressee : f.requester;
      if (friend.status !== 'ACTIVE' || seen.has(friend.id)) continue;
      seen.add(friend.id);
      result.push({
        id: friend.id,
        name: friend.name,
        avatarUrl: friend.avatarUrl,
        departmentName: friend.department?.name ?? null,
        online: this.gateway.isUserOnline(friend.id),
      });
    }

    result.sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name, 'vi'));
    return result;
  }
}
