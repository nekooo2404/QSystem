import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Server as SocketIOServer, type Namespace, type Socket } from 'socket.io';
import { parseCorsOrigins } from '../common/http-hardening';
import { ACCESS_COOKIE, IamService, parseCookieHeader, type RequestViewer } from '../iam';
import { PrismaService } from '../prisma/prisma.service';

interface AuthedSocket extends Socket {
  data: {
    viewer?: RequestViewer;
    userName?: string;
  };
}

/**
 * QSocial Phase 5 — Realtime Chat WebSocket Gateway (Socket.IO).
 *
 * Mounted on the Nest HTTP server under namespace `/social-chat` so both
 * production deployments and Vitest supertest/socket.io-client tests share
 * the exact same port, lifecycle, and JWT access-token authentication.
 */
@Injectable()
export class SocialChatGateway implements OnApplicationBootstrap, OnModuleDestroy {
  private io: SocketIOServer | null = null;
  private chatNs: Namespace | null = null;

  constructor(
    @Inject(HttpAdapterHost) private readonly httpAdapterHost: HttpAdapterHost,
    @Inject(IamService) private readonly iam: IamService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  onApplicationBootstrap(): void {
    const httpServer = this.httpAdapterHost?.httpAdapter?.getHttpServer?.();
    if (!httpServer) return;

    const configuredOrigins = parseCorsOrigins();
    const allowedOrigins =
      configuredOrigins.length > 0
        ? configuredOrigins
        : ['http://localhost:3000', 'http://127.0.0.1:3000'];

    this.io = new SocketIOServer(httpServer, {
      path: '/socket.io',
      cors: {
        origin: allowedOrigins,
        credentials: true,
      },
      transports: ['websocket', 'polling'],
    });

    this.chatNs = this.io.of('/social-chat');

    this.chatNs.use(async (socket: AuthedSocket, next) => {
      try {
        const authToken =
          typeof socket.handshake.auth?.token === 'string'
            ? socket.handshake.auth.token.trim()
            : '';
        const headerAuth =
          typeof socket.handshake.headers?.authorization === 'string'
            ? socket.handshake.headers.authorization.trim()
            : '';
        const bearer = headerAuth.startsWith('Bearer ') ? headerAuth.slice(7).trim() : '';
        const cookieHeader =
          typeof socket.handshake.headers?.cookie === 'string'
            ? socket.handshake.headers.cookie
            : undefined;
        const cookieToken = parseCookieHeader(cookieHeader)[ACCESS_COOKIE]?.trim() ?? '';
        const token = authToken || bearer || cookieToken;
        if (!token) {
          next(new Error('UNAUTHORIZED'));
          return;
        }
        socket.data.viewer = await this.iam.verifyAccessAsync(token);
        next();
      } catch {
        next(new Error('UNAUTHORIZED'));
      }
    });

    this.chatNs.on('connection', (socket: AuthedSocket) => {
      const viewer = socket.data.viewer;
      if (!viewer) {
        socket.disconnect(true);
        return;
      }

      void socket.join(`user:${viewer.id}`);

      socket.on('chat:join', async (payload: { conversationId?: string }) => {
        const conversationId = typeof payload?.conversationId === 'string' ? payload.conversationId.trim() : '';
        if (!conversationId) return;
        const member = await this.prisma
          .forIdentity(viewer.id)
          .socialConversationMember.findUnique({
            where: { conversationId_userId: { conversationId, userId: viewer.id } },
            select: { id: true, user: { select: { name: true } } },
          });
        if (!member) return;
        socket.data.userName = member.user.name;
        await socket.join(`conv:${conversationId}`);
      });

      socket.on('chat:leave', (payload: { conversationId?: string }) => {
        const conversationId = typeof payload?.conversationId === 'string' ? payload.conversationId.trim() : '';
        if (!conversationId) return;
        void socket.leave(`conv:${conversationId}`);
      });

      socket.on('chat:typing', async (payload: { conversationId?: string; typing?: boolean }) => {
        const conversationId = typeof payload?.conversationId === 'string' ? payload.conversationId.trim() : '';
        if (!conversationId) return;
        const roomName = `conv:${conversationId}`;
        let userName = socket.data.userName;
        if (!socket.rooms.has(roomName) || !userName) {
          const member = await this.prisma
            .forIdentity(viewer.id)
            .socialConversationMember.findUnique({
              where: { conversationId_userId: { conversationId, userId: viewer.id } },
              select: { user: { select: { name: true } } },
            });
          if (!member) return;
          userName = member.user.name;
          socket.data.userName = userName;
        }
        socket.to(roomName).emit('chat:typing', {
          conversationId,
          userId: viewer.id,
          userName,
          typing: Boolean(payload?.typing),
        });
      });
    });
  }

  async onModuleDestroy(): Promise<void> {
    if (this.io) {
      await new Promise<void>((resolve) => {
        this.io?.close(() => resolve());
      });
      this.io = null;
      this.chatNs = null;
    }
  }

  emitToUsers(userIds: readonly string[], event: string, payload: unknown): void {
    if (!this.chatNs || userIds.length === 0) return;
    const rooms = Array.from(new Set(userIds)).map((userId) => `user:${userId}`);
    this.chatNs.to(rooms).emit(event, payload);
  }

  emitToConversation(conversationId: string, event: string, payload: unknown): void {
    if (!this.chatNs) return;
    this.chatNs.to(`conv:${conversationId}`).emit(event, payload);
  }

  isUserOnline(userId: string): boolean {
    if (!this.chatNs) return false;
    const room = this.chatNs.adapter?.rooms?.get(`user:${userId}`);
    return Boolean(room && room.size > 0);
  }
}
