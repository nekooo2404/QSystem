import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request as ExpressRequest } from 'express';
import { SsoPrismaService } from '../prisma/sso-prisma.service';
import { SsoAuthService } from '../auth/sso-auth.service';
import { SsoAuditService } from '../audit/sso-audit.service';
import { generateOpaqueToken, hashSecret } from '../crypto/hash';

@Controller('sso/admin')
export class SsoAdminController {
  constructor(
    @Inject(SsoPrismaService) private readonly prisma: SsoPrismaService,
    @Inject(SsoAuthService) private readonly auth: SsoAuthService,
    @Inject(SsoAuditService) private readonly audit: SsoAuditService,
  ) {}

  private async requireAdmin(req: ExpressRequest) {
    const session = await this.auth.resolveSession(req);
    if (!session) {
      throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Chưa đăng nhập SSO.' });
    }
    if (!session.user.isAdmin) {
      throw new ForbiddenException({
        code: 'SSO_ADMIN_REQUIRED',
        message: 'Chỉ quản trị viên SSO mới có quyền truy cập.',
      });
    }
    return session;
  }

  @Get('clients')
  async listClients(@Req() req: ExpressRequest) {
    await this.requireAdmin(req);
    const clients = await this.prisma.ssoClient.findMany({ orderBy: { createdAt: 'desc' } });
    return {
      items: clients.map((c) => ({
        id: c.id,
        clientId: c.clientId,
        name: c.name,
        description: c.description,
        redirectUris: c.redirectUris,
        postLogoutRedirectUris: c.postLogoutRedirectUris,
        backchannelLogoutUri: c.backchannelLogoutUri,
        allowedScopes: c.allowedScopes,
        trusted: c.trusted,
        active: c.active,
        isConfidential: Boolean(c.clientSecretHash),
        createdAt: c.createdAt,
      })),
    };
  }

  @Post('clients')
  async createClient(
    @Body()
    body: {
      clientId?: string;
      name: string;
      description?: string;
      redirectUris: string[];
      postLogoutRedirectUris?: string[];
      backchannelLogoutUri?: string | null;
      allowedScopes?: string[];
      trusted?: boolean;
      confidential?: boolean;
    },
    @Req() req: ExpressRequest,
  ) {
    const admin = await this.requireAdmin(req);
    if (!body.name?.trim() || !Array.isArray(body.redirectUris) || body.redirectUris.length === 0) {
      throw new BadRequestException({
        code: 'INVALID_CLIENT',
        message: 'Tên ứng dụng và ít nhất 1 Redirect URI là bắt buộc.',
      });
    }
    const clientId =
      body.clientId?.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-') ||
      `app-${generateOpaqueToken(8).toLowerCase()}`;
    const isConfidential = body.confidential !== false;
    const plainSecret = isConfidential ? `qsso_${generateOpaqueToken(24)}` : null;
    const clientSecretHash = plainSecret ? await hashSecret(plainSecret) : null;

    const created = await this.prisma.ssoClient.create({
      data: {
        clientId,
        clientSecretHash,
        name: body.name.trim(),
        description: body.description?.trim() || null,
        redirectUris: body.redirectUris.map((u) => u.trim()).filter(Boolean),
        postLogoutRedirectUris: (body.postLogoutRedirectUris ?? []).map((u) => u.trim()).filter(Boolean),
        backchannelLogoutUri: body.backchannelLogoutUri?.trim() || null,
        allowedScopes: body.allowedScopes?.length
          ? body.allowedScopes
          : ['openid', 'profile', 'email', 'groups', 'offline_access'],
        trusted: Boolean(body.trusted),
        active: true,
      },
    });

    await this.audit.record({
      actorUserId: admin.user.id,
      action: 'SSO_CLIENT_CREATED',
      targetType: 'SsoClient',
      targetId: created.clientId,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
    });

    return {
      client: {
        id: created.id,
        clientId: created.clientId,
        name: created.name,
        description: created.description,
        redirectUris: created.redirectUris,
        postLogoutRedirectUris: created.postLogoutRedirectUris,
        backchannelLogoutUri: created.backchannelLogoutUri,
        allowedScopes: created.allowedScopes,
        trusted: created.trusted,
        active: created.active,
      },
      // Shown once upon creation
      clientSecret: plainSecret,
    };
  }

  @Patch('clients/:clientId')
  async updateClient(
    @Param('clientId') clientId: string,
    @Body()
    body: {
      name?: string;
      description?: string | null;
      redirectUris?: string[];
      postLogoutRedirectUris?: string[];
      backchannelLogoutUri?: string | null;
      allowedScopes?: string[];
      trusted?: boolean;
      active?: boolean;
    },
    @Req() req: ExpressRequest,
  ) {
    const admin = await this.requireAdmin(req);
    const updated = await this.prisma.ssoClient.update({
      where: { clientId },
      data: {
        ...(body.name !== undefined ? { name: body.name.trim() } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.redirectUris !== undefined ? { redirectUris: body.redirectUris } : {}),
        ...(body.postLogoutRedirectUris !== undefined
          ? { postLogoutRedirectUris: body.postLogoutRedirectUris }
          : {}),
        ...(body.backchannelLogoutUri !== undefined
          ? { backchannelLogoutUri: body.backchannelLogoutUri }
          : {}),
        ...(body.allowedScopes !== undefined ? { allowedScopes: body.allowedScopes } : {}),
        ...(body.trusted !== undefined ? { trusted: body.trusted } : {}),
        ...(body.active !== undefined ? { active: body.active } : {}),
      },
    });
    await this.audit.record({
      actorUserId: admin.user.id,
      action: 'SSO_CLIENT_UPDATED',
      targetType: 'SsoClient',
      targetId: clientId,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
    });
    return { client: updated };
  }

  @Post('clients/:clientId/rotate-secret')
  async rotateClientSecret(@Param('clientId') clientId: string, @Req() req: ExpressRequest) {
    const admin = await this.requireAdmin(req);
    const plainSecret = `qsso_${generateOpaqueToken(24)}`;
    await this.prisma.ssoClient.update({
      where: { clientId },
      data: { clientSecretHash: await hashSecret(plainSecret) },
    });
    await this.audit.record({
      actorUserId: admin.user.id,
      action: 'SSO_CLIENT_SECRET_ROTATED',
      targetType: 'SsoClient',
      targetId: clientId,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
    });
    return { clientId, clientSecret: plainSecret };
  }

  @Delete('clients/:clientId')
  @HttpCode(204)
  async deleteClient(@Param('clientId') clientId: string, @Req() req: ExpressRequest): Promise<void> {
    const admin = await this.requireAdmin(req);
    await this.prisma.ssoClient.delete({ where: { clientId } });
    await this.audit.record({
      actorUserId: admin.user.id,
      action: 'SSO_CLIENT_DELETED',
      targetType: 'SsoClient',
      targetId: clientId,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
    });
  }

  @Get('users')
  async listUsers(@Req() req: ExpressRequest) {
    await this.requireAdmin(req);
    const users = await this.prisma.ssoUser.findMany({ orderBy: { createdAt: 'desc' } });
    return {
      items: users.map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        groups: u.groups,
        isAdmin: u.isAdmin,
        status: u.status,
        mfaEnabled: u.mfaEnabled,
        createdAt: u.createdAt,
      })),
    };
  }

  @Post('users')
  async createUser(
    @Body()
    body: {
      email: string;
      name: string;
      password: string;
      groups?: string[];
      isAdmin?: boolean;
    },
    @Req() req: ExpressRequest,
  ) {
    const admin = await this.requireAdmin(req);
    if (!body.email?.trim() || !body.name?.trim() || !body.password || body.password.length < 8) {
      throw new BadRequestException({
        code: 'INVALID_USER',
        message: 'Email, họ tên và mật khẩu (tối thiểu 8 ký tự) là bắt buộc.',
      });
    }
    const created = await this.prisma.ssoUser.create({
      data: {
        email: body.email.trim().toLowerCase(),
        emailVerified: true,
        name: body.name.trim(),
        passwordHash: await hashSecret(body.password),
        groups: body.groups ?? ['sso-users'],
        isAdmin: Boolean(body.isAdmin),
        status: 'ACTIVE',
      },
    });
    await this.audit.record({
      actorUserId: admin.user.id,
      action: 'SSO_USER_CREATED',
      targetType: 'SsoUser',
      targetId: created.id,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
      metadata: { email: created.email },
    });
    return {
      user: {
        id: created.id,
        email: created.email,
        name: created.name,
        groups: created.groups,
        isAdmin: created.isAdmin,
        status: created.status,
      },
    };
  }

  @Patch('users/:id')
  async updateUser(
    @Param('id') id: string,
    @Body()
    body: {
      name?: string;
      groups?: string[];
      isAdmin?: boolean;
      status?: 'ACTIVE' | 'SUSPENDED';
    },
    @Req() req: ExpressRequest,
  ) {
    const admin = await this.requireAdmin(req);
    const updated = await this.prisma.ssoUser.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name.trim() } : {}),
        ...(body.groups !== undefined ? { groups: body.groups } : {}),
        ...(body.isAdmin !== undefined ? { isAdmin: body.isAdmin } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
      },
    });
    await this.audit.record({
      actorUserId: admin.user.id,
      action: 'SSO_USER_UPDATED',
      targetType: 'SsoUser',
      targetId: id,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
    });
    return {
      user: {
        id: updated.id,
        email: updated.email,
        name: updated.name,
        groups: updated.groups,
        isAdmin: updated.isAdmin,
        status: updated.status,
      },
    };
  }

  @Get('sessions')
  async listAllSessions(@Req() req: ExpressRequest) {
    await this.requireAdmin(req);
    const sessions = await this.prisma.ssoSession.findMany({
      where: { revokedAt: null, expiresAt: { gt: new Date() } },
      include: { user: { select: { id: true, email: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return { items: sessions };
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  async revokeAnySession(@Param('id') id: string, @Req() req: ExpressRequest): Promise<void> {
    const admin = await this.requireAdmin(req);
    const now = new Date();
    await this.prisma.ssoSession.updateMany({ where: { id }, data: { revokedAt: now } });
    await this.prisma.ssoRefreshToken.updateMany({ where: { sessionId: id }, data: { revokedAt: now } });
    await this.audit.record({
      actorUserId: admin.user.id,
      action: 'SSO_ADMIN_SESSION_REVOKED',
      targetType: 'SsoSession',
      targetId: id,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
    });
  }

  @Get('audit-logs')
  async listAuditLogs(@Req() req: ExpressRequest) {
    await this.requireAdmin(req);
    const logs = await this.prisma.ssoAuditLog.findMany({
      include: { actorUser: { select: { id: true, email: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return { items: logs };
  }
}
