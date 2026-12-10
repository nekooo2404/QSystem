import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { SsoPrismaService } from '../prisma/sso-prisma.service';
import { SsoAuthService, type AuthenticatedSsoSession, type SsoRoleValue } from '../auth/sso-auth.service';
import { SsoAuditService } from '../audit/sso-audit.service';
import { JwksService } from '../crypto/jwks.service';
import { SsoKmsService } from '../crypto/kms.service';
import { generateOpaqueToken, hashSecret, sha256Hex } from '../crypto/hash';
import { validatePasswordStrength } from '../security/password-policy';
import { assertTrustedExternalUrl, isValidRedirectUri } from '../security/url-guard';
import { assertSsoCsrf, invalidateDynamicClientOriginsCache } from '../security/http-hardening';

@Controller('sso/admin')
export class SsoAdminController {
  private readonly kms: SsoKmsService;

  constructor(
    @Inject(SsoPrismaService) private readonly prisma: SsoPrismaService,
    @Inject(SsoAuthService) private readonly auth: SsoAuthService,
    @Inject(SsoAuditService) private readonly audit: SsoAuditService,
    @Inject(JwksService) private readonly jwks: JwksService,
    @Optional() @Inject(SsoKmsService) kms?: SsoKmsService,
  ) {
    this.kms = kms ?? new SsoKmsService();
  }

  /** Explicit safe client projection (P1.4: NEVER serialize clientSecretHash). */
  private toClientDto(c: {
    id: string;
    clientId: string;
    name: string;
    description: string | null;
    ownerEmail: string | null;
    tenantId: string | null;
    allowedTenants: string[];
    redirectUris: string[];
    postLogoutRedirectUris: string[];
    backchannelLogoutUri: string | null;
    allowedGrantTypes: string[];
    allowedScopes: string[];
    allowedAudiences: string[];
    accessTokenTtlSeconds: number | null;
    mfaPolicy: string;
    trusted: boolean;
    active: boolean;
    clientSecretHash?: string | null;
    createdAt?: Date;
  }) {
    return {
      id: c.id,
      clientId: c.clientId,
      name: c.name,
      description: c.description,
      ownerEmail: c.ownerEmail,
      tenantId: c.tenantId,
      allowedTenants: c.allowedTenants,
      redirectUris: c.redirectUris,
      postLogoutRedirectUris: c.postLogoutRedirectUris,
      backchannelLogoutUri: c.backchannelLogoutUri,
      allowedGrantTypes: c.allowedGrantTypes,
      allowedScopes: c.allowedScopes,
      allowedAudiences: c.allowedAudiences,
      accessTokenTtlSeconds: c.accessTokenTtlSeconds,
      mfaPolicy: c.mfaPolicy,
      trusted: c.trusted,
      active: c.active,
      isConfidential: Boolean(c.clientSecretHash),
      createdAt: c.createdAt,
    };
  }

  private async requireRole(
    req: ExpressRequest,
    allowedRoles: SsoRoleValue[] = ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN'],
    options?: { requireStepUp?: boolean; mutate?: boolean },
  ): Promise<AuthenticatedSsoSession> {
    if (options?.mutate) {
      assertSsoCsrf(req);
    }
    const session = await this.auth.resolveSession(req);
    if (!session) {
      throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Chưa đăng nhập SSO.' });
    }
    const role = session.user.ssoRole;
    if (!allowedRoles.includes(role)) {
      throw new ForbiddenException({
        code: 'SSO_ADMIN_REQUIRED',
        message: 'Bạn không có quyền thực hiện thao tác quản trị này.',
      });
    }

    // P0.5: Enforce tenant requireMfaForAdmins policy for privileged admin sessions
    if (
      (role === 'SSO_SUPER_ADMIN' || role === 'SSO_TENANT_ADMIN') &&
      typeof this.prisma.ssoTenant?.findUnique === 'function'
    ) {
      const tenant = await this.prisma.ssoTenant
        .findUnique({ where: { id: session.tenantId } })
        .catch(() => null);
      if (
        tenant?.requireMfaForAdmins &&
        !session.amr.includes('mfa') &&
        !session.amr.includes('webauthn')
      ) {
        throw new ForbiddenException({
          code: 'ADMIN_MFA_REQUIRED',
          message: 'Tổ chức yêu cầu quản trị viên phải xác thực MFA/Passkey để truy cập quản trị SSO.',
        });
      }
    }

    // P0.5: Sensitive admin mutations require fresh step-up verification
    if (options?.requireStepUp) {
      this.auth.assertStepUpFresh(session);
    }
    return session;
  }

  private assertTenantScope(actor: AuthenticatedSsoSession, targetTenantId: string | null | undefined): void {
    if (actor.user.ssoRole === 'SSO_SUPER_ADMIN') return;
    if (targetTenantId && targetTenantId !== actor.tenantId) {
      throw new ForbiddenException({
        code: 'CROSS_TENANT_FORBIDDEN',
        message: 'Không được phép truy cập hoặc chỉnh sửa dữ liệu của tenant khác.',
      });
    }
  }

  @Get('tenants')
  async listTenants(@Req() req: ExpressRequest) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN', 'SSO_AUDITOR']);
    const tenants = await this.prisma.ssoTenant.findMany({
      where: admin.user.ssoRole === 'SSO_SUPER_ADMIN' ? {} : { id: admin.tenantId },
      orderBy: { createdAt: 'desc' },
    });
    return { items: tenants };
  }

  @Post('tenants')
  async createTenant(
    @Body()
    body: {
      slug: string;
      name: string;
      maxConcurrentSessions?: number;
      requireMfaForAdmins?: boolean;
    },
    @Req() req: ExpressRequest,
  ) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN'], { mutate: true });
    const slug = body.slug?.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-');
    if (!slug || !body.name?.trim()) {
      throw new BadRequestException({ code: 'INVALID_TENANT', message: 'Slug và tên tổ chức là bắt buộc.' });
    }
    const created = await this.prisma.ssoTenant.create({
      data: {
        slug,
        name: body.name.trim(),
        maxConcurrentSessions: body.maxConcurrentSessions ?? 5,
        requireMfaForAdmins: Boolean(body.requireMfaForAdmins),
      },
    });
    await this.audit.record({
      actorUserId: admin.user.id,
      tenantId: created.id,
      action: 'TENANT_CREATED',
      targetType: 'SsoTenant',
      targetId: created.id,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
    });
    return { tenant: created };
  }

  @Get('clients')
  async listClients(@Req() req: ExpressRequest) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN', 'SSO_AUDITOR']);
    const clients = await this.prisma.ssoClient.findMany({
      where: admin.user.ssoRole === 'SSO_SUPER_ADMIN' ? {} : { tenantId: admin.tenantId },
      orderBy: { createdAt: 'desc' },
    });
    return {
      items: clients.map((c) => this.toClientDto(c)),
    };
  }

  @Post('clients')
  async createClient(
    @Body()
    body: {
      clientId?: string;
      name: string;
      description?: string;
      ownerEmail?: string;
      allowedTenants?: string[];
      redirectUris: string[];
      postLogoutRedirectUris?: string[];
      backchannelLogoutUri?: string | null;
      allowedGrantTypes?: string[];
      allowedScopes?: string[];
      allowedAudiences?: string[];
      accessTokenTtlSeconds?: number | null;
      mfaPolicy?: 'NONE' | 'OPTIONAL' | 'REQUIRED';
      trusted?: boolean;
      confidential?: boolean;
    },
    @Req() req: ExpressRequest,
  ) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN'], { mutate: true });
    if (!body.name?.trim() || !Array.isArray(body.redirectUris) || body.redirectUris.length === 0) {
      throw new BadRequestException({
        code: 'INVALID_CLIENT',
        message: 'Tên ứng dụng và ít nhất 1 Redirect URI là bắt buộc.',
      });
    }
    const cleanedRedirects = body.redirectUris.map((u) => u.trim()).filter(Boolean);
    if (cleanedRedirects.some((u) => !isValidRedirectUri(u))) {
      throw new BadRequestException({
        code: 'INVALID_REDIRECT_URI',
        message: 'Redirect URI không hợp lệ (chỉ chấp nhận http/https, không chứa #fragment).',
      });
    }
    const backchannelUri = body.backchannelLogoutUri?.trim() || null;
    if (backchannelUri) {
      try {
        assertTrustedExternalUrl(backchannelUri, true);
      } catch (err) {
        throw new BadRequestException({
          code: 'INVALID_BACKCHANNEL_URI',
          message: err instanceof Error ? err.message : 'Back-channel logout URI không hợp lệ.',
        });
      }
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
        ownerEmail: body.ownerEmail?.trim() || admin.user.email,
        tenantId: admin.tenantId,
        allowedTenants:
          admin.user.ssoRole === 'SSO_SUPER_ADMIN'
            ? (body.allowedTenants ?? [])
            : [admin.tenantId],
        redirectUris: cleanedRedirects,
        postLogoutRedirectUris: (body.postLogoutRedirectUris ?? []).map((u) => u.trim()).filter(Boolean),
        backchannelLogoutUri: body.backchannelLogoutUri?.trim() || null,
        allowedGrantTypes: body.allowedGrantTypes?.length
          ? body.allowedGrantTypes
          : ['authorization_code', 'refresh_token'],
        allowedScopes: body.allowedScopes?.length
          ? body.allowedScopes
          : ['openid', 'profile', 'email', 'groups', 'offline_access'],
        allowedAudiences: body.allowedAudiences ?? [],
        accessTokenTtlSeconds: body.accessTokenTtlSeconds ?? null,
        mfaPolicy: body.mfaPolicy ?? 'OPTIONAL',
        trusted: Boolean(body.trusted),
        active: true,
      },
    });

    await this.audit.record({
      actorUserId: admin.user.id,
      tenantId: admin.tenantId,
      clientId: created.clientId,
      action: 'CLIENT_CONFIG_CHANGED',
      targetType: 'SsoClient',
      targetId: created.clientId,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
      metadata: { op: 'created' },
    });

    invalidateDynamicClientOriginsCache();
    return {
      client: this.toClientDto(created),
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
      ownerEmail?: string | null;
      allowedTenants?: string[];
      redirectUris?: string[];
      postLogoutRedirectUris?: string[];
      backchannelLogoutUri?: string | null;
      allowedGrantTypes?: string[];
      allowedScopes?: string[];
      allowedAudiences?: string[];
      accessTokenTtlSeconds?: number | null;
      mfaPolicy?: 'NONE' | 'OPTIONAL' | 'REQUIRED';
      trusted?: boolean;
      active?: boolean;
    },
    @Req() req: ExpressRequest,
  ) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN'], { mutate: true });
    const existing = await this.prisma.ssoClient.findUnique({ where: { clientId } });
    if (!existing) throw new BadRequestException({ code: 'CLIENT_NOT_FOUND', message: 'Không tìm thấy client.' });
    this.assertTenantScope(admin, existing.tenantId);

    // P1.4: Tenant Admin MUST NOT expand allowedTenants outside their own tenant
    if (body.allowedTenants !== undefined && admin.user.ssoRole !== 'SSO_SUPER_ADMIN') {
      const invalidTenant = body.allowedTenants.some((t) => t !== admin.tenantId);
      if (invalidTenant || body.allowedTenants.length === 0) {
        throw new ForbiddenException({
          code: 'CROSS_TENANT_FORBIDDEN',
          message: 'Quản trị viên tenant không được mở rộng phạm vi truy cập sang tenant khác.',
        });
      }
    }

    if (body.redirectUris !== undefined) {
      if (body.redirectUris.some((u) => !isValidRedirectUri(u))) {
        throw new BadRequestException({ code: 'INVALID_REDIRECT_URI', message: 'Redirect URI không hợp lệ.' });
      }
    }
    if (body.backchannelLogoutUri) {
      try {
        assertTrustedExternalUrl(body.backchannelLogoutUri.trim(), true);
      } catch (err) {
        throw new BadRequestException({
          code: 'INVALID_BACKCHANNEL_URI',
          message: err instanceof Error ? err.message : 'Back-channel logout URI không hợp lệ.',
        });
      }
    }

    const updated = await this.prisma.ssoClient.update({
      where: { clientId },
      data: {
        ...(body.name !== undefined ? { name: body.name.trim() } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.ownerEmail !== undefined ? { ownerEmail: body.ownerEmail } : {}),
        ...(body.allowedTenants !== undefined ? { allowedTenants: body.allowedTenants } : {}),
        ...(body.redirectUris !== undefined ? { redirectUris: body.redirectUris } : {}),
        ...(body.postLogoutRedirectUris !== undefined
          ? { postLogoutRedirectUris: body.postLogoutRedirectUris }
          : {}),
        ...(body.backchannelLogoutUri !== undefined
          ? { backchannelLogoutUri: body.backchannelLogoutUri?.trim() || null }
          : {}),
        ...(body.allowedGrantTypes !== undefined ? { allowedGrantTypes: body.allowedGrantTypes } : {}),
        ...(body.allowedScopes !== undefined ? { allowedScopes: body.allowedScopes } : {}),
        ...(body.allowedAudiences !== undefined ? { allowedAudiences: body.allowedAudiences } : {}),
        ...(body.accessTokenTtlSeconds !== undefined
          ? { accessTokenTtlSeconds: body.accessTokenTtlSeconds }
          : {}),
        ...(body.mfaPolicy !== undefined ? { mfaPolicy: body.mfaPolicy } : {}),
        ...(body.trusted !== undefined ? { trusted: body.trusted } : {}),
        ...(body.active !== undefined ? { active: body.active } : {}),
      },
    });

    await this.audit.record({
      actorUserId: admin.user.id,
      tenantId: admin.tenantId,
      clientId,
      action: body.redirectUris !== undefined ? 'REDIRECT_URI_CHANGED' : 'CLIENT_CONFIG_CHANGED',
      targetType: 'SsoClient',
      targetId: clientId,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
    });
    invalidateDynamicClientOriginsCache();
    return { client: this.toClientDto(updated) };
  }

  @Post('clients/:clientId/rotate-secret')
  async rotateClientSecret(@Param('clientId') clientId: string, @Req() req: ExpressRequest) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN'], {
      mutate: true,
      requireStepUp: true,
    });
    const existing = await this.prisma.ssoClient.findUnique({ where: { clientId } });
    if (!existing) throw new BadRequestException({ code: 'CLIENT_NOT_FOUND', message: 'Không tìm thấy client.' });
    this.assertTenantScope(admin, existing.tenantId);

    const plainSecret = `qsso_${generateOpaqueToken(24)}`;
    await this.prisma.ssoClient.update({
      where: { clientId },
      data: { clientSecretHash: await hashSecret(plainSecret) },
    });
    await this.audit.record({
      actorUserId: admin.user.id,
      tenantId: admin.tenantId,
      clientId,
      action: 'CLIENT_CONFIG_CHANGED',
      targetType: 'SsoClient',
      targetId: clientId,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
      metadata: { op: 'secret_rotated' },
    });
    return { clientId, clientSecret: plainSecret };
  }

  @Delete('clients/:clientId')
  @HttpCode(204)
  async deleteClient(@Param('clientId') clientId: string, @Req() req: ExpressRequest): Promise<void> {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN'], {
      mutate: true,
      requireStepUp: true,
    });
    const existing = await this.prisma.ssoClient.findUnique({ where: { clientId } });
    if (!existing) return;
    this.assertTenantScope(admin, existing.tenantId);

    await this.prisma.ssoClient.delete({ where: { clientId } });
    invalidateDynamicClientOriginsCache();
    await this.audit.record({
      actorUserId: admin.user.id,
      tenantId: admin.tenantId,
      clientId,
      action: 'CLIENT_CONFIG_CHANGED',
      targetType: 'SsoClient',
      targetId: clientId,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
      metadata: { op: 'deleted' },
    });
  }

  @Get('users')
  async listUsers(@Req() req: ExpressRequest) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN', 'SSO_AUDITOR']);
    const users = await this.prisma.ssoUser.findMany({
      where: admin.user.ssoRole === 'SSO_SUPER_ADMIN' ? {} : { tenantId: admin.tenantId },
      orderBy: { createdAt: 'desc' },
    });
    return {
      items: users.map((u) => ({
        id: u.id,
        tenantId: u.tenantId,
        email: u.email,
        name: u.name,
        department: u.department,
        jobTitle: u.jobTitle,
        groups: u.groups,
        ssoRole: u.ssoRole,
        isAdmin: u.isAdmin,
        status: u.status,
        mfaEnabled: u.mfaEnabled,
        expiresAt: u.expiresAt,
        lockedUntil: u.lockedUntil,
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
      tenantId?: string;
      department?: string;
      jobTitle?: string;
      groups?: string[];
      ssoRole?: SsoRoleValue;
      isAdmin?: boolean;
      expiresAt?: string | null;
    },
    @Req() req: ExpressRequest,
  ) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN'], { mutate: true });
    const pwCheck = validatePasswordStrength(body.password ?? '');
    if (!body.email?.trim() || !body.name?.trim() || !pwCheck.valid) {
      throw new BadRequestException({
        code: 'INVALID_USER',
        message: pwCheck.reason || 'Email, họ tên và mật khẩu hợp lệ là bắt buộc.',
      });
    }
    const targetTenantId =
      admin.user.ssoRole === 'SSO_SUPER_ADMIN' ? (body.tenantId || admin.tenantId) : admin.tenantId;
    const requestedRole: SsoRoleValue =
      body.ssoRole ?? (body.isAdmin ? 'SSO_TENANT_ADMIN' : 'SSO_USER');
    if (requestedRole === 'SSO_SUPER_ADMIN' && admin.user.ssoRole !== 'SSO_SUPER_ADMIN') {
      throw new ForbiddenException({
        code: 'ESCALATION_FORBIDDEN',
        message: 'Chỉ Super Admin mới có quyền cấp vai trò SSO_SUPER_ADMIN.',
      });
    }

    const created = await this.prisma.ssoUser.create({
      data: {
        tenantId: targetTenantId,
        email: body.email.trim().toLowerCase(),
        emailVerified: true,
        name: body.name.trim(),
        department: body.department?.trim() || null,
        jobTitle: body.jobTitle?.trim() || null,
        passwordHash: await hashSecret(body.password),
        groups: body.groups ?? ['sso-users'],
        ssoRole: requestedRole,
        isAdmin: requestedRole === 'SSO_SUPER_ADMIN' || requestedRole === 'SSO_TENANT_ADMIN',
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
        status: 'ACTIVE',
      },
    });
    await this.audit.record({
      actorUserId: admin.user.id,
      targetUserId: created.id,
      tenantId: targetTenantId,
      action:
        requestedRole === 'SSO_SUPER_ADMIN' || requestedRole === 'SSO_TENANT_ADMIN'
          ? 'ADMIN_PRIVILEGE_GRANTED'
          : 'USER_CREATED',
      targetType: 'SsoUser',
      targetId: created.id,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
      metadata: { email: created.email, ssoRole: requestedRole },
    });
    return {
      user: {
        id: created.id,
        tenantId: created.tenantId,
        email: created.email,
        name: created.name,
        groups: created.groups,
        ssoRole: created.ssoRole,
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
      department?: string | null;
      jobTitle?: string | null;
      groups?: string[];
      ssoRole?: SsoRoleValue;
      isAdmin?: boolean;
      status?: 'ACTIVE' | 'SUSPENDED' | 'DISABLED';
      expiresAt?: string | null;
    },
    @Req() req: ExpressRequest,
  ) {
    const grantingAdmin =
      body.ssoRole === 'SSO_SUPER_ADMIN' || body.ssoRole === 'SSO_TENANT_ADMIN';
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN'], {
      mutate: true,
      requireStepUp: grantingAdmin,
    });
    const target = await this.prisma.ssoUser.findUnique({ where: { id } });
    if (!target) throw new BadRequestException({ code: 'USER_NOT_FOUND', message: 'Không tìm thấy user.' });
    this.assertTenantScope(admin, target.tenantId);

    if (body.ssoRole === 'SSO_SUPER_ADMIN' && admin.user.ssoRole !== 'SSO_SUPER_ADMIN') {
      throw new ForbiddenException({ code: 'ESCALATION_FORBIDDEN', message: 'Không đủ quyền cấp Super Admin.' });
    }

    if (body.status === 'DISABLED' || body.status === 'SUSPENDED') {
      await this.auth.revokeAllUserAccess(id, admin.user.id, req);
    }

    const roleChanged = body.ssoRole !== undefined && body.ssoRole !== target.ssoRole;
    const nextRole = body.ssoRole ?? target.ssoRole;
    const isAdminFlag =
      body.isAdmin !== undefined
        ? body.isAdmin
        : nextRole === 'SSO_SUPER_ADMIN' || nextRole === 'SSO_TENANT_ADMIN';

    const updated = await this.prisma.ssoUser.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name.trim() } : {}),
        ...(body.department !== undefined ? { department: body.department } : {}),
        ...(body.jobTitle !== undefined ? { jobTitle: body.jobTitle } : {}),
        ...(body.groups !== undefined ? { groups: body.groups } : {}),
        ...(body.ssoRole !== undefined ? { ssoRole: body.ssoRole, isAdmin: isAdminFlag } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.expiresAt !== undefined
          ? { expiresAt: body.expiresAt ? new Date(body.expiresAt) : null }
          : {}),
        // Rotate securityStamp on role change so stale privileges expire immediately (SSO-019)
        ...(roleChanged ? { securityStamp: generateOpaqueToken(12) } : {}),
      },
    });

    if (roleChanged) {
      const grantedAdmin =
        body.ssoRole === 'SSO_SUPER_ADMIN' || body.ssoRole === 'SSO_TENANT_ADMIN';
      await this.audit.record({
        actorUserId: admin.user.id,
        targetUserId: id,
        tenantId: target.tenantId,
        action: grantedAdmin ? 'ADMIN_PRIVILEGE_GRANTED' : 'ROLE_CHANGED',
        targetType: 'SsoUser',
        targetId: id,
        ipAddress: this.auth.extractIp(req),
        userAgent: req.get('user-agent'),
        metadata: { from: target.ssoRole, to: body.ssoRole },
      });
    }

    return {
      user: {
        id: updated.id,
        tenantId: updated.tenantId,
        email: updated.email,
        name: updated.name,
        groups: updated.groups,
        ssoRole: updated.ssoRole,
        isAdmin: updated.isAdmin,
        status: updated.status,
      },
    };
  }

  /** Instant Leaver Kill-Switch endpoint. */
  @Post('users/:id/disable')
  @HttpCode(200)
  async disableUser(@Param('id') id: string, @Req() req: ExpressRequest) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN'], { mutate: true });
    const target = await this.prisma.ssoUser.findUnique({ where: { id } });
    if (!target) throw new BadRequestException({ code: 'USER_NOT_FOUND', message: 'Không tìm thấy user.' });
    this.assertTenantScope(admin, target.tenantId);

    await this.auth.revokeAllUserAccess(id, admin.user.id, req);
    return { ok: true, userId: id, status: 'DISABLED' };
  }

  /** Admin MFA Reset (HIGH severity audit + Step-up required). */
  @Post('users/:id/reset-mfa')
  @HttpCode(200)
  async resetUserMfa(@Param('id') id: string, @Req() req: ExpressRequest) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN'], {
      mutate: true,
      requireStepUp: true,
    });
    const target = await this.prisma.ssoUser.findUnique({ where: { id } });
    if (!target) throw new BadRequestException({ code: 'USER_NOT_FOUND', message: 'Không tìm thấy user.' });
    this.assertTenantScope(admin, target.tenantId);

    await this.prisma.ssoUser.update({
      where: { id },
      data: {
        mfaEnabled: false,
        mfaSecret: null,
        mfaRecoveryCodeHashes: [],
        securityStamp: generateOpaqueToken(12),
      },
    });
    await this.audit.record({
      actorUserId: admin.user.id,
      targetUserId: id,
      tenantId: target.tenantId,
      action: 'MFA_RESET',
      targetType: 'SsoUser',
      targetId: id,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
    });
    return { ok: true };
  }

  @Get('keys')
  async listSigningKeys(@Req() req: ExpressRequest) {
    await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_AUDITOR']);
    const keys = await this.jwks.ensureKeysLoaded();
    return {
      items: keys.map((k) => ({
        kid: k.kid,
        primary: k.primary,
        alg: k.publicJwk.alg,
      })),
    };
  }

  @Post('keys/rotate')
  @HttpCode(200)
  async rotateSigningKey(@Req() req: ExpressRequest) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN'], {
      mutate: true,
      requireStepUp: true,
    });
    const result = await this.jwks.rotateKey();
    await this.audit.record({
      actorUserId: admin.user.id,
      tenantId: admin.tenantId,
      action: 'SIGNING_KEY_ROTATED',
      targetType: 'SsoSigningKey',
      targetId: result.newKid,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
      metadata: { mode: 'standard', activeKids: result.activeKids },
      failClosed: true,
    });
    return result;
  }

  @Post('keys/emergency-rotate')
  @HttpCode(200)
  async emergencyRotateSigningKey(@Req() req: ExpressRequest) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN'], {
      mutate: true,
      requireStepUp: true,
    });
    const result = await this.jwks.emergencyRotateKey();
    await this.audit.record({
      actorUserId: admin.user.id,
      tenantId: admin.tenantId,
      action: 'SIGNING_KEY_ROTATED',
      severity: 'CRITICAL',
      targetType: 'SsoSigningKey',
      targetId: result.newKid,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
      metadata: { mode: 'emergency', retiredKids: result.retiredKids },
      failClosed: true,
    });
    return result;
  }

  @Post('keys/retire-old')
  @HttpCode(200)
  async retireOldKeys(@Req() req: ExpressRequest) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN'], {
      mutate: true,
      requireStepUp: true,
    });
    const result = await this.jwks.retireNonPrimaryKeys();
    await this.audit.record({
      actorUserId: admin.user.id,
      tenantId: admin.tenantId,
      action: 'SIGNING_KEY_ROTATED',
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
      metadata: { mode: 'retire_old', retiredKids: result.retiredKids },
    });
    return result;
  }

  @Get('sessions')
  async listAllSessions(@Req() req: ExpressRequest) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN', 'SSO_AUDITOR']);
    const sessions = await this.prisma.ssoSession.findMany({
      where: {
        revokedAt: null,
        expiresAt: { gt: new Date() },
        ...(admin.user.ssoRole === 'SSO_SUPER_ADMIN' ? {} : { tenantId: admin.tenantId }),
      },
      include: { user: { select: { id: true, email: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return { items: sessions };
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  async revokeAnySession(@Param('id') id: string, @Req() req: ExpressRequest): Promise<void> {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN'], { mutate: true });
    const target = await this.prisma.ssoSession.findUnique({ where: { id } });
    if (!target) return;
    this.assertTenantScope(admin, target.tenantId);

    const now = new Date();
    await this.prisma.ssoSession.updateMany({ where: { id }, data: { revokedAt: now } });
    await this.prisma.ssoRefreshToken.updateMany({ where: { sessionId: id }, data: { revokedAt: now } });
    await this.audit.record({
      actorUserId: admin.user.id,
      targetUserId: target.userId,
      tenantId: target.tenantId,
      action: 'TOKEN_REVOKED',
      targetType: 'SsoSession',
      targetId: id,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
    });
  }

  @Get('audit-logs')
  async listAuditLogs(@Req() req: ExpressRequest) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN', 'SSO_AUDITOR']);
    const logs = await this.prisma.ssoAuditLog.findMany({
      where: admin.user.ssoRole === 'SSO_SUPER_ADMIN' ? {} : { tenantId: admin.tenantId },
      include: { actorUser: { select: { id: true, email: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return { items: logs };
  }

  @Get('audit-logs/verify')
  async verifyAuditLogs(@Req() req: ExpressRequest) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_AUDITOR']);
    const result = await this.audit.verifyIntegrity(500);
    if (!result.valid) {
      await this.audit.record({
        actorUserId: admin.user.id,
        action: 'AUDIT_LOG_TAMPERING',
        severity: 'CRITICAL',
        result: 'FAILURE',
        metadata: { brokenAtId: result.brokenAtId, checked: result.checked },
      });
    }
    return result;
  }

  /** Security Dashboard KPIs (Day 61–90). */
  @Get('dashboard')
  async securityDashboard(@Req() req: ExpressRequest) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN', 'SSO_AUDITOR']);
    const tenantFilter = admin.user.ssoRole === 'SSO_SUPER_ADMIN' ? {} : { tenantId: admin.tenantId };
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const now = new Date();

    const [users, activeSessions, recentAudits, clients] = await Promise.all([
      this.prisma.ssoUser.findMany({ where: tenantFilter }),
      this.prisma.ssoSession.count({
        where: { ...tenantFilter, revokedAt: null, expiresAt: { gt: now } },
      }),
      this.prisma.ssoAuditLog.findMany({
        where: { ...tenantFilter, createdAt: { gte: since24h } },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      this.prisma.ssoClient.findMany({ where: tenantFilter }),
    ]);

    const activeUsers = users.filter((u) => u.status === 'ACTIVE');
    const mfaEnabledUsers = activeUsers.filter((u) => u.mfaEnabled);
    const adminUsers = activeUsers.filter(
      (u) => u.isAdmin || u.ssoRole === 'SSO_SUPER_ADMIN' || u.ssoRole === 'SSO_TENANT_ADMIN',
    );
    const adminsWithoutMfa = adminUsers.filter((u) => !u.mfaEnabled);
    const failedLogins24h = recentAudits.filter((a) => a.action === 'LOGIN_FAILED').length;
    const lockedAccounts = users.filter((u) => u.lockedUntil && u.lockedUntil > now).length;
    const highSeverityAlerts24h = recentAudits.filter(
      (a) => a.severity === 'HIGH' || a.severity === 'CRITICAL',
    ).length;

    return {
      summary: {
        totalUsers: users.length,
        activeUsers: activeUsers.length,
        mfaAdoptionPercent:
          activeUsers.length > 0 ? Math.round((mfaEnabledUsers.length / activeUsers.length) * 100) : 0,
        adminsWithoutMfaCount: adminsWithoutMfa.length,
        activeSessions,
        totalClients: clients.length,
        activeClients: clients.filter((c) => c.active).length,
        failedLogins24h,
        lockedAccounts,
        highSeverityAlerts24h,
      },
      alerts: recentAudits
        .filter((a) => a.severity === 'HIGH' || a.severity === 'CRITICAL')
        .slice(0, 20)
        .map((a) => ({
          id: a.id,
          action: a.action,
          severity: a.severity,
          result: a.result,
          ipAddress: a.ipAddress,
          createdAt: a.createdAt,
        })),
    };
  }

  /** Periodic Access Review export/view (Day 61–90). */
  @Get('access-review')
  async accessReview(@Req() req: ExpressRequest) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN', 'SSO_AUDITOR']);
    const tenantFilter = admin.user.ssoRole === 'SSO_SUPER_ADMIN' ? {} : { tenantId: admin.tenantId };
    const users = await this.prisma.ssoUser.findMany({
      where: tenantFilter,
      include: {
        consents: { select: { clientId: true, scopes: true, createdAt: true } },
        sessions: {
          where: { revokedAt: null, expiresAt: { gt: new Date() } },
          select: { id: true, lastSeenAt: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return {
      generatedAt: new Date().toISOString(),
      items: users.map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        tenantId: u.tenantId,
        ssoRole: u.ssoRole,
        status: u.status,
        mfaEnabled: u.mfaEnabled,
        groups: u.groups,
        activeSessionCount: u.sessions.length,
        lastActiveAt: u.sessions[0]?.lastSeenAt ?? null,
        grantedApps: u.consents.map((c) => ({
          clientId: c.clientId,
          scopes: c.scopes,
          grantedAt: c.createdAt,
        })),
      })),
    };
  }

  /** Audit Log Export in JSON or CSV (Day 61–90). */
  @Get('audit-logs/export')
  async exportAuditLogs(
    @Query('format') format: string | undefined,
    @Req() req: ExpressRequest,
    @Res() res: ExpressResponse,
  ) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN', 'SSO_AUDITOR']);
    const logs = await this.prisma.ssoAuditLog.findMany({
      where: admin.user.ssoRole === 'SSO_SUPER_ADMIN' ? {} : { tenantId: admin.tenantId },
      orderBy: { createdAt: 'desc' },
      take: 2000,
    });

    if ((format ?? 'json').toLowerCase() === 'csv') {
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const header = 'id,createdAt,action,severity,result,tenantId,actorUserId,targetUserId,clientId,ipAddress,correlationId,entryHash';
      const rows = logs.map((l) =>
        [
          l.id,
          l.createdAt.toISOString(),
          l.action,
          l.severity,
          l.result,
          l.tenantId,
          l.actorUserId,
          l.targetUserId,
          l.clientId,
          l.ipAddress,
          l.correlationId,
          l.entryHash,
        ]
          .map(esc)
          .join(','),
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="sso-audit-logs.csv"');
      return res.send(`${header}\n${rows.join('\n')}\n`);
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="sso-audit-logs.json"');
    return res.json({ exportedAt: new Date().toISOString(), count: logs.length, items: logs });
  }

  /** Multi-tenant SCIM Token management (P1.7). */
  @Get('scim-tokens')
  async listScimTokens(@Req() req: ExpressRequest) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN', 'SSO_AUDITOR']);
    const tokens = await this.prisma.ssoScimToken.findMany({
      where: admin.user.ssoRole === 'SSO_SUPER_ADMIN' ? {} : { tenantId: admin.tenantId },
      orderBy: { createdAt: 'desc' },
    });
    return {
      items: tokens.map((t) => ({
        id: t.id,
        tenantId: t.tenantId,
        name: t.name,
        prefix: t.prefix,
        active: t.active,
        lastUsedAt: t.lastUsedAt,
        expiresAt: t.expiresAt,
        createdAt: t.createdAt,
      })),
    };
  }

  @Post('scim-tokens')
  async createScimToken(
    @Body() body: { name: string; tenantId?: string; expiresInDays?: number },
    @Req() req: ExpressRequest,
  ) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN'], {
      mutate: true,
      requireStepUp: true,
    });
    const name = body?.name?.trim();
    if (!name) {
      throw new BadRequestException({ code: 'INVALID_SCIM_TOKEN', message: 'Tên SCIM token là bắt buộc.' });
    }
    const tenantId =
      admin.user.ssoRole === 'SSO_SUPER_ADMIN' ? (body.tenantId?.trim() || admin.tenantId) : admin.tenantId;
    const rawToken = `qscim_${generateOpaqueToken(32)}`;
    const prefix = rawToken.slice(0, 12);
    const expiresAt = body.expiresInDays
      ? new Date(Date.now() + Math.max(1, body.expiresInDays) * 86_400_000)
      : null;

    const created = await this.prisma.ssoScimToken.create({
      data: {
        tenantId,
        name,
        tokenHash: sha256Hex(rawToken),
        prefix,
        active: true,
        expiresAt,
      },
    });
    await this.audit.record({
      actorUserId: admin.user.id,
      tenantId,
      action: 'SCIM_TOKEN_CREATED',
      severity: 'HIGH',
      targetType: 'SsoScimToken',
      targetId: created.id,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
    });
    return {
      token: rawToken,
      item: {
        id: created.id,
        tenantId: created.tenantId,
        name: created.name,
        prefix: created.prefix,
        active: created.active,
        expiresAt: created.expiresAt,
        createdAt: created.createdAt,
      },
    };
  }

  @Delete('scim-tokens/:id')
  @HttpCode(204)
  async revokeScimToken(@Param('id') id: string, @Req() req: ExpressRequest): Promise<void> {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN'], {
      mutate: true,
      requireStepUp: true,
    });
    const target = await this.prisma.ssoScimToken.findUnique({ where: { id } });
    if (!target) return;
    this.assertTenantScope(admin, target.tenantId);

    await this.prisma.ssoScimToken.update({ where: { id }, data: { active: false } });
    await this.audit.record({
      actorUserId: admin.user.id,
      tenantId: target.tenantId,
      action: 'SCIM_TOKEN_REVOKED',
      severity: 'HIGH',
      targetType: 'SsoScimToken',
      targetId: id,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
    });
  }

  /** Outbound Webhook management (Day 61–90, SSRF-protected + KMS-encrypted signing secret). */
  @Get('webhooks')
  async listWebhooks(@Req() req: ExpressRequest) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN', 'SSO_AUDITOR']);
    const hooks = await this.prisma.ssoWebhookEndpoint.findMany({
      where: admin.user.ssoRole === 'SSO_SUPER_ADMIN' ? {} : { tenantId: admin.tenantId },
      orderBy: { createdAt: 'desc' },
    });
    return {
      items: hooks.map((h) => ({
        id: h.id,
        tenantId: h.tenantId,
        name: h.name,
        url: h.url,
        events: h.events,
        active: h.active,
        createdAt: h.createdAt,
      })),
    };
  }

  @Post('webhooks')
  async createWebhook(
    @Body() body: { name: string; url: string; events?: string[]; tenantId?: string },
    @Req() req: ExpressRequest,
  ) {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN'], { mutate: true });
    if (!body?.name?.trim() || !body?.url?.trim()) {
      throw new BadRequestException({ code: 'INVALID_WEBHOOK', message: 'Tên và URL webhook là bắt buộc.' });
    }
    try {
      assertTrustedExternalUrl(body.url.trim(), false);
    } catch (err) {
      throw new BadRequestException({
        code: 'INVALID_WEBHOOK_URL',
        message: err instanceof Error ? err.message : 'Webhook URL không hợp lệ.',
      });
    }
    const tenantId =
      admin.user.ssoRole === 'SSO_SUPER_ADMIN' ? (body.tenantId?.trim() || admin.tenantId) : admin.tenantId;
    const signingSecret = `whsec_${generateOpaqueToken(24)}`;
    const encryptedSecret = await this.kms.encrypt(signingSecret, `webhook:${tenantId}`);
    const created = await this.prisma.ssoWebhookEndpoint.create({
      data: {
        tenantId,
        name: body.name.trim(),
        url: body.url.trim(),
        secretEnc: encryptedSecret,
        events: body.events?.length ? body.events : ['*'],
        active: true,
      },
    });
    await this.audit.record({
      actorUserId: admin.user.id,
      tenantId,
      action: 'WEBHOOK_CREATED',
      targetType: 'SsoWebhookEndpoint',
      targetId: created.id,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
    });
    return {
      signingSecret,
      item: {
        id: created.id,
        tenantId: created.tenantId,
        name: created.name,
        url: created.url,
        events: created.events,
        active: created.active,
        createdAt: created.createdAt,
      },
    };
  }

  @Delete('webhooks/:id')
  @HttpCode(204)
  async deleteWebhook(@Param('id') id: string, @Req() req: ExpressRequest): Promise<void> {
    const admin = await this.requireRole(req, ['SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN'], { mutate: true });
    const target = await this.prisma.ssoWebhookEndpoint.findUnique({ where: { id } });
    if (!target) return;
    this.assertTenantScope(admin, target.tenantId);

    await this.prisma.ssoWebhookEndpoint.delete({ where: { id } });
  }
}
