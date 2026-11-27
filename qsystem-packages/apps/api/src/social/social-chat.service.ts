import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Role, SocialConversationType, SocialGroupRole } from '@prisma/client';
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
  user: {
    select: {
      id: true,
      name: true,
      role: true,
      avatarUrl: true,
      department: { select: { name: true } },
    },
  },
} as const;

const MESSAGE_INCLUDE = {
  sender: { select: { id: true, name: true, avatarUrl: true } },
  media: true,
} as const;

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

  private mapMessage(row: {
    id: string;
    conversationId: string;
    senderId: string;
    content: string;
    revokedAt: Date | null;
    createdAt: Date;
    sender: { id: string; name: string; avatarUrl: string | null };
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
  }): ChatMessageDto {
    const revoked = row.revokedAt !== null;
    return {
      id: row.id,
      conversationId: row.conversationId,
      senderId: row.senderId,
      senderName: row.sender.name,
      senderAvatarUrl: row.sender.avatarUrl,
      content: revoked ? '' : row.content,
      revoked,
      revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
      media: revoked || !row.media ? null : this.mapMedia(row.media),
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async requireMembership(viewerId: string, conversationId: string) {
    const member = await this.prisma.socialConversationMember.findUnique({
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

  private async buildConversationDto(
    viewerId: string,
    conv: {
      id: string;
      type: SocialConversationType;
      title: string | null;
      lastMessageAt: Date | null;
      createdAt: Date;
      members: Array<{
        userId: string;
        role: SocialGroupRole;
        archivedAt: Date | null;
        clearedBeforeAt: Date | null;
        lastReadAt: Date | null;
        user: {
          id: string;
          name: string;
          role: Role;
          avatarUrl: string | null;
          department: { name: string } | null;
        };
      }>;
    },
  ): Promise<ChatConversationDto> {
    const myRow = conv.members.find((m) => m.userId === viewerId);
    const clearedBeforeAt = myRow?.clearedBeforeAt ?? null;
    const lastReadAt = myRow?.lastReadAt ?? null;

    const latestMsg = await this.prisma.socialMessage.findFirst({
      where: {
        conversationId: conv.id,
        hiddenBy: { none: { userId: viewerId } },
        ...(clearedBeforeAt ? { createdAt: { gt: clearedBeforeAt } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: MESSAGE_INCLUDE,
    });

    const unreadAfter =
      lastReadAt && clearedBeforeAt
        ? lastReadAt > clearedBeforeAt
          ? lastReadAt
          : clearedBeforeAt
        : (lastReadAt ?? clearedBeforeAt);

    const unreadCount = await this.prisma.socialMessage.count({
      where: {
        conversationId: conv.id,
        senderId: { not: viewerId },
        hiddenBy: { none: { userId: viewerId } },
        ...(unreadAfter ? { createdAt: { gt: unreadAfter } } : {}),
      },
    });

    const members: ChatMemberDto[] = conv.members.map((m) => ({
      userId: m.userId,
      name: m.user.name,
      role: m.user.role,
      avatarUrl: m.user.avatarUrl,
      departmentName: m.user.department?.name ?? null,
      groupRole: m.role,
      lastReadAt: m.lastReadAt ? m.lastReadAt.toISOString() : null,
    }));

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
      lastMessage: latestMsg ? this.mapMessage(latestMsg) : null,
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

  async listConversations(
    viewer: ScopeViewer,
    options: { archived?: boolean; q?: string } = {},
  ): Promise<ChatConversationDto[]> {
    const showArchived = Boolean(options.archived);
    const search = options.q?.trim().toLowerCase() ?? '';

    const memberships = await this.prisma.socialConversationMember.findMany({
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
      orderBy: {
        conversation: {
          updatedAt: 'desc',
        },
      },
    });

    const dtos = await Promise.all(
      memberships.map((m) => this.buildConversationDto(viewer.id, m.conversation)),
    );

    const visible = dtos.filter((c) => {
      // Hide conversations cleared by this user until a newer message arrives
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

    const users = await this.prisma.user.findMany({
      where: { id: { in: otherIds } },
      select: { id: true, name: true },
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
      const existing = await this.prisma.socialConversation.findUnique({
        where: { directKey },
        include: { members: { select: MEMBER_SELECT } },
      });
      if (existing) {
        // Re-opening a direct conversation unarchives it for the viewer if previously archived
        await this.prisma.socialConversationMember.updateMany({
          where: { conversationId: existing.id, userId: viewer.id, archivedAt: { not: null } },
          data: { archivedAt: null },
        });
        const refreshed = await this.prisma.socialConversation.findUniqueOrThrow({
          where: { id: existing.id },
          include: { members: { select: MEMBER_SELECT } },
        });
        return this.buildConversationDto(viewer.id, refreshed);
      }

      const created = await this.prisma.socialConversation.create({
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
      const dto = await this.buildConversationDto(viewer.id, created);
      this.gateway.emitToUsers([viewer.id, targetId], 'chat:conversation_updated', {
        conversationId: created.id,
      });
      return dto;
    }

    // GROUP conversation
    const title =
      input.title?.trim() ||
      `Nhóm ${users
        .map((u) => u.name.split(' ').slice(-1)[0])
        .slice(0, 3)
        .join(', ')}`;

    const created = await this.prisma.socialConversation.create({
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

    const dto = await this.buildConversationDto(viewer.id, created);
    this.gateway.emitToUsers([viewer.id, ...otherIds], 'chat:conversation_updated', {
      conversationId: created.id,
    });
    return dto;
  }

  async addMembers(
    viewer: ScopeViewer,
    conversationId: string,
    raw: unknown,
  ): Promise<ChatConversationDto> {
    const input = parseOrBadRequest(AddConversationMembersSchema, raw);
    const membership = await this.requireMembership(viewer.id, conversationId);
    if (membership.conversation.type !== 'GROUP') {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Cannot add members to a direct conversation' },
        HttpStatus.BAD_REQUEST,
      );
    }

    const existingIds = new Set(membership.conversation.members.map((m) => m.userId));
    const toAdd = Array.from(new Set(input.memberIds)).filter((id) => !existingIds.has(id));
    if (toAdd.length > 0) {
      const validUsers = await this.prisma.user.findMany({
        where: { id: { in: toAdd } },
        select: { id: true },
      });
      await this.prisma.socialConversationMember.createMany({
        data: validUsers.map((u) => ({
          conversationId,
          userId: u.id,
          role: 'MEMBER' as const,
        })),
        skipDuplicates: true,
      });
    }

    const updated = await this.prisma.socialConversation.findUniqueOrThrow({
      where: { id: conversationId },
      include: { members: { select: MEMBER_SELECT } },
    });
    const memberIds = updated.members.map((m) => m.userId);
    this.gateway.emitToUsers(memberIds, 'chat:conversation_updated', { conversationId });
    return this.buildConversationDto(viewer.id, updated);
  }

  async listMessages(
    viewer: ScopeViewer,
    conversationId: string,
    options: { limit?: number; before?: string } = {},
  ): Promise<{ messages: ChatMessageDto[]; members: ChatMemberDto[] }> {
    const membership = await this.requireMembership(viewer.id, conversationId);
    const limit = Math.min(Math.max(Number(options.limit ?? 50) || 50, 1), 100);
    const beforeDate = options.before ? new Date(options.before) : null;
    const validBefore = beforeDate && !Number.isNaN(beforeDate.getTime()) ? beforeDate : null;

    const createdAtFilter: { gt?: Date; lt?: Date } = {};
    if (membership.clearedBeforeAt) createdAtFilter.gt = membership.clearedBeforeAt;
    if (validBefore) createdAtFilter.lt = validBefore;

    const rows = await this.prisma.socialMessage.findMany({
      where: {
        conversationId,
        hiddenBy: { none: { userId: viewer.id } },
        ...(Object.keys(createdAtFilter).length > 0 ? { createdAt: createdAtFilter } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: MESSAGE_INCLUDE,
    });

    const members: ChatMemberDto[] = membership.conversation.members.map((m) => ({
      userId: m.userId,
      name: m.user.name,
      role: m.user.role,
      avatarUrl: m.user.avatarUrl,
      departmentName: m.user.department?.name ?? null,
      groupRole: m.role,
      lastReadAt: m.lastReadAt ? m.lastReadAt.toISOString() : null,
    }));

    return {
      messages: rows.reverse().map((r) => this.mapMessage(r)),
      members,
    };
  }

  async sendMessage(
    viewer: ScopeViewer,
    conversationId: string,
    raw: unknown,
  ): Promise<ChatMessageDto> {
    const input = parseOrBadRequest(SendSocialMessageSchema, raw);
    const membership = await this.requireMembership(viewer.id, conversationId);

    if (input.mediaId) {
      const media = await this.prisma.socialPostMedia.findUnique({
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

    const now = new Date();
    const created = await this.prisma.$transaction(async (tx) => {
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
        data: { lastMessageAt: now },
      });

      await tx.socialConversationMember.update({
        where: { conversationId_userId: { conversationId, userId: viewer.id } },
        data: { lastReadAt: now, archivedAt: null },
      });

      return msg;
    });

    const dto = this.mapMessage(created);
    const memberIds = membership.conversation.members.map((m) => m.userId);
    this.gateway.emitToUsers(memberIds, 'chat:message_created', {
      conversationId,
      message: dto,
    });
    return dto;
  }

  async markRead(viewer: ScopeViewer, conversationId: string): Promise<{ lastReadAt: string }> {
    const membership = await this.requireMembership(viewer.id, conversationId);
    const now = new Date();
    await this.prisma.socialConversationMember.update({
      where: { conversationId_userId: { conversationId, userId: viewer.id } },
      data: { lastReadAt: now },
    });

    const payload = {
      conversationId,
      userId: viewer.id,
      lastReadAt: now.toISOString(),
    };
    const memberIds = membership.conversation.members.map((m) => m.userId);
    this.gateway.emitToUsers(memberIds, 'chat:read', payload);
    return { lastReadAt: payload.lastReadAt };
  }

  async deleteMessage(
    viewer: ScopeViewer,
    messageId: string,
    rawMode: string | undefined,
  ): Promise<{ id: string; mode: 'for_me' | 'everyone'; revokedAt?: string }> {
    const mode = parseOrBadRequest(DeleteSocialMessageModeSchema, rawMode ?? 'for_me');

    const message = await this.prisma.socialMessage.findUnique({
      where: { id: messageId },
      include: {
        media: true,
        conversation: {
          include: { members: { select: { userId: true } } },
        },
      },
    });
    if (!message) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Message not found' }, HttpStatus.NOT_FOUND);
    }

    const isMember = message.conversation.members.some((m) => m.userId === viewer.id);
    if (!isMember) {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'You are not a member of this conversation' },
        HttpStatus.FORBIDDEN,
      );
    }

    if (mode === 'for_me') {
      await this.prisma.socialMessageHidden.upsert({
        where: { messageId_userId: { messageId, userId: viewer.id } },
        create: { messageId, userId: viewer.id },
        update: {},
      });
      await this.audit.writeAudit({
        actorId: viewer.id,
        action: 'CHAT_HIDE_FOR_ME',
        entity: 'SocialMessage',
        entityId: messageId,
        newData: { conversationId: message.conversationId },
      });
      this.gateway.emitToUsers([viewer.id], 'chat:message_hidden', {
        conversationId: message.conversationId,
        messageId,
      });
      return { id: messageId, mode: 'for_me' };
    }

    // mode === 'everyone' (Thu hồi với mọi người)
    if (message.senderId !== viewer.id) {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only the sender can unsend a message for everyone' },
        HttpStatus.FORBIDDEN,
      );
    }

    const revokedAt = new Date();
    const mediaToDelete = message.media;

    await this.prisma.socialMessage.update({
      where: { id: messageId },
      data: {
        content: '',
        mediaId: null,
        revokedAt,
      },
    });

    if (mediaToDelete && !mediaToDelete.postId && !mediaToDelete.albumId) {
      await this.mediaAdapter.deleteMediaObject(mediaToDelete);
      await this.prisma.socialPostMedia.delete({ where: { id: mediaToDelete.id } }).catch(() => {
        /* ignore if already deleted */
      });
    }

    await this.audit.writeAudit({
      actorId: viewer.id,
      action: 'CHAT_REVOKE_EVERYONE',
      entity: 'SocialMessage',
      entityId: messageId,
      oldData: { hadMedia: Boolean(mediaToDelete) },
      newData: { conversationId: message.conversationId, revokedAt: revokedAt.toISOString() },
    });

    const memberIds = message.conversation.members.map((m) => m.userId);
    this.gateway.emitToUsers(memberIds, 'chat:message_revoked', {
      conversationId: message.conversationId,
      messageId,
      revokedAt: revokedAt.toISOString(),
    });

    return { id: messageId, mode: 'everyone', revokedAt: revokedAt.toISOString() };
  }

  async clearConversationHistory(
    viewer: ScopeViewer,
    conversationId: string,
  ): Promise<{ clearedBeforeAt: string }> {
    await this.requireMembership(viewer.id, conversationId);
    const now = new Date();
    await this.prisma.socialConversationMember.update({
      where: { conversationId_userId: { conversationId, userId: viewer.id } },
      data: { clearedBeforeAt: now, lastReadAt: now },
    });

    await this.audit.writeAudit({
      actorId: viewer.id,
      action: 'CHAT_CLEAR_HISTORY',
      entity: 'SocialConversation',
      entityId: conversationId,
      newData: { clearedBeforeAt: now.toISOString() },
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
    await this.requireMembership(viewer.id, conversationId);
    const archivedAt = input.archived ? new Date() : null;

    await this.prisma.socialConversationMember.update({
      where: { conversationId_userId: { conversationId, userId: viewer.id } },
      data: { archivedAt },
    });

    await this.audit.writeAudit({
      actorId: viewer.id,
      action: input.archived ? 'CHAT_ARCHIVE' : 'CHAT_UNARCHIVE',
      entity: 'SocialConversation',
      entityId: conversationId,
      newData: { archived: input.archived },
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
