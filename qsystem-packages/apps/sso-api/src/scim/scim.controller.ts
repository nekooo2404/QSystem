import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { getSsoConfig } from '../config/sso.config';
import { SsoPrismaService } from '../prisma/sso-prisma.service';
import { SsoAuthService } from '../auth/sso-auth.service';
import { SsoAuditService } from '../audit/sso-audit.service';
import { generateOpaqueToken, hashSecret, sha256Hex } from '../crypto/hash';

interface ScimUserPayload {
  userName?: string;
  externalId?: string;
  active?: boolean;
  displayName?: string;
  name?: { formatted?: string; givenName?: string; familyName?: string };
  emails?: Array<{ value: string; primary?: boolean }>;
  groups?: Array<{ value: string; display?: string }>;
  title?: string;
}

interface ScimAuthContext {
  tenantId: string;
  tokenId: string | null;
}

/**
 * RFC 7644 SCIM 2.0 Provisioning & Deprovisioning endpoints (Joiner / Mover / Leaver — P1.7).
 * Supports per-tenant hashed SsoScimToken records with fallback to legacy SSO_SCIM_TOKEN for 'default'.
 */
@Controller('scim/v2')
export class ScimController {
  constructor(
    @Inject(SsoPrismaService) private readonly prisma: SsoPrismaService,
    @Inject(SsoAuthService) private readonly auth: SsoAuthService,
    @Inject(SsoAuditService) private readonly audit: SsoAuditService,
  ) {}

  private async authenticateScim(authHeader: string | undefined): Promise<ScimAuthContext> {
    const provided = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!provided) {
      throw new UnauthorizedException({
        code: 'INVALID_SCIM_TOKEN',
        message: 'Missing SCIM bearer token.',
      });
    }

    // 1. Check per-tenant hashed SsoScimToken table (P1.7)
    const tokenHash = sha256Hex(provided);
    const scimTable = (this.prisma as unknown as {
      ssoScimToken?: {
        findUnique: (args: { where: { tokenHash: string } }) => Promise<{
          id: string;
          tenantId: string;
          active: boolean;
          expiresAt: Date | null;
        } | null>;
        update: (args: { where: { id: string }; data: { lastUsedAt: Date } }) => Promise<unknown>;
      };
    }).ssoScimToken;

    if (typeof scimTable?.findUnique === 'function') {
      const record = await scimTable.findUnique({ where: { tokenHash } });
      if (record) {
        if (!record.active || (record.expiresAt && record.expiresAt <= new Date())) {
          throw new UnauthorizedException({
            code: 'INVALID_SCIM_TOKEN',
            message: 'SCIM token is revoked or expired.',
          });
        }
        await scimTable
          .update({ where: { id: record.id }, data: { lastUsedAt: new Date() } })
          .catch(() => undefined);
        return { tenantId: record.tenantId, tokenId: record.id };
      }
    }

    // 2. Fallback: legacy env SSO_SCIM_TOKEN scoped to 'default' tenant
    const expected = getSsoConfig().scimBearerToken;
    if (expected) {
      const a = Buffer.from(provided, 'utf8');
      const b = Buffer.from(expected, 'utf8');
      if (a.length === b.length && timingSafeEqual(a, b)) {
        return { tenantId: 'default', tokenId: null };
      }
    }

    throw new UnauthorizedException({
      code: 'INVALID_SCIM_TOKEN',
      message: 'Invalid SCIM bearer token.',
    });
  }

  private toScimUser(u: {
    id: string;
    email: string;
    name: string;
    externalId: string | null;
    status: string;
    jobTitle: string | null;
    groups: string[];
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'],
      id: u.id,
      externalId: u.externalId ?? undefined,
      userName: u.email,
      displayName: u.name,
      title: u.jobTitle ?? undefined,
      active: u.status === 'ACTIVE',
      emails: [{ value: u.email, primary: true }],
      groups: u.groups.map((g) => ({ value: g, display: g })),
      meta: {
        resourceType: 'User',
        created: u.createdAt.toISOString(),
        lastModified: u.updatedAt.toISOString(),
      },
    };
  }

  @Get('Users')
  async listUsers(
    @Headers('authorization') authHeader: string | undefined,
    @Query('startIndex') startIndexRaw?: string,
    @Query('count') countRaw?: string,
    @Query('filter') filterRaw?: string,
  ) {
    const ctx = await this.authenticateScim(authHeader);
    const startIndex = Math.max(1, Number(startIndexRaw ?? 1) || 1);
    const count = Math.min(200, Math.max(1, Number(countRaw ?? 50) || 50));

    // Support basic RFC 7644 filter: userName eq "foo@bar.com" or externalId eq "123"
    const where: Record<string, unknown> = { tenantId: ctx.tenantId };
    if (filterRaw) {
      const m = filterRaw.match(/^(userName|externalId)\s+eq\s+"([^"]+)"$/i);
      if (m) {
        const attr = m[1].toLowerCase();
        if (attr === 'username') where.email = m[2].trim().toLowerCase();
        if (attr === 'externalid') where.externalId = m[2].trim();
      }
    }

    const [totalResults, users] = await Promise.all([
      this.prisma.ssoUser.count({ where }),
      this.prisma.ssoUser.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: startIndex - 1,
        take: count,
      }),
    ]);

    return {
      schemas: ['urn:ietf:params:scim:api:messages:2.0:ListResponse'],
      totalResults,
      itemsPerPage: users.length,
      startIndex,
      Resources: users.map((u) => this.toScimUser(u)),
    };
  }

  @Get('Users/:id')
  async getUser(
    @Param('id') id: string,
    @Headers('authorization') authHeader: string | undefined,
  ) {
    const ctx = await this.authenticateScim(authHeader);
    const user = await this.prisma.ssoUser.findFirst({ where: { id, tenantId: ctx.tenantId } });
    if (!user) throw new NotFoundException({ detail: 'User not found' });
    return this.toScimUser(user);
  }

  @Post('Users')
  async createUser(
    @Body() body: ScimUserPayload,
    @Headers('authorization') authHeader: string | undefined,
  ) {
    const ctx = await this.authenticateScim(authHeader);
    const email = (body.emails?.[0]?.value ?? body.userName ?? '').trim().toLowerCase();
    if (!email) {
      throw new BadRequestException({ detail: 'userName or emails[0].value is required' });
    }
    const name =
      body.displayName?.trim() ||
      body.name?.formatted?.trim() ||
      [body.name?.givenName, body.name?.familyName].filter(Boolean).join(' ').trim() ||
      email.split('@')[0];

    const created = await this.prisma.ssoUser.create({
      data: {
        tenantId: ctx.tenantId,
        email,
        emailVerified: true,
        name,
        externalId: body.externalId ?? null,
        jobTitle: body.title ?? null,
        passwordHash: await hashSecret(generateOpaqueToken(24)),
        groups: body.groups?.map((g) => g.display || g.value) ?? ['sso-users'],
        status: body.active === false ? 'DISABLED' : 'ACTIVE',
      },
    });
    await this.audit.record({
      targetUserId: created.id,
      tenantId: ctx.tenantId,
      action: 'SCIM_USER_PROVISIONED',
      targetType: 'SsoUser',
      targetId: created.id,
      metadata: { email: created.email, scimTokenId: ctx.tokenId },
    });
    return this.toScimUser(created);
  }

  @Put('Users/:id')
  @Patch('Users/:id')
  async updateUser(
    @Param('id') id: string,
    @Body() body: ScimUserPayload,
    @Headers('authorization') authHeader: string | undefined,
  ) {
    const ctx = await this.authenticateScim(authHeader);
    const existing = await this.prisma.ssoUser.findFirst({ where: { id, tenantId: ctx.tenantId } });
    if (!existing) throw new NotFoundException({ detail: 'User not found in tenant' });

    if (body.active === false) {
      await this.auth.revokeAllUserAccess(id, null);
    }
    const updated = await this.prisma.ssoUser.update({
      where: { id },
      data: {
        ...(body.displayName ? { name: body.displayName.trim() } : {}),
        ...(body.title !== undefined ? { jobTitle: body.title } : {}),
        ...(body.externalId !== undefined ? { externalId: body.externalId } : {}),
        ...(body.groups ? { groups: body.groups.map((g) => g.display || g.value) } : {}),
        ...(body.active === true ? { status: 'ACTIVE', disabledAt: null } : {}),
      },
    });
    await this.audit.record({
      targetUserId: id,
      tenantId: ctx.tenantId,
      action: 'SCIM_USER_UPDATED',
      targetType: 'SsoUser',
      targetId: id,
      metadata: { active: body.active, scimTokenId: ctx.tokenId },
    });
    return this.toScimUser(updated);
  }

  @Delete('Users/:id')
  @HttpCode(204)
  async deleteUser(
    @Param('id') id: string,
    @Headers('authorization') authHeader: string | undefined,
  ): Promise<void> {
    const ctx = await this.authenticateScim(authHeader);
    const existing = await this.prisma.ssoUser.findFirst({ where: { id, tenantId: ctx.tenantId } });
    if (!existing) throw new NotFoundException({ detail: 'User not found in tenant' });
    await this.auth.revokeAllUserAccess(id, null);
  }

  @Get('Groups')
  async listGroups(
    @Headers('authorization') authHeader: string | undefined,
    @Query('startIndex') startIndexRaw?: string,
    @Query('count') countRaw?: string,
  ) {
    const ctx = await this.authenticateScim(authHeader);
    const startIndex = Math.max(1, Number(startIndexRaw ?? 1) || 1);
    const count = Math.min(200, Math.max(1, Number(countRaw ?? 50) || 50));

    const [totalResults, groups] = await Promise.all([
      this.prisma.ssoGroup.count({ where: { tenantId: ctx.tenantId } }),
      this.prisma.ssoGroup.findMany({
        where: { tenantId: ctx.tenantId },
        orderBy: { createdAt: 'desc' },
        skip: startIndex - 1,
        take: count,
      }),
    ]);

    return {
      schemas: ['urn:ietf:params:scim:api:messages:2.0:ListResponse'],
      totalResults,
      itemsPerPage: groups.length,
      startIndex,
      Resources: groups.map((g) => ({
        schemas: ['urn:ietf:params:scim:schemas:core:2.0:Group'],
        id: g.id,
        displayName: g.displayName,
        externalId: g.externalId ?? undefined,
        members: g.memberIds.map((m) => ({ value: m })),
      })),
    };
  }

  @Post('Groups')
  async createGroup(
    @Body() body: { displayName?: string; externalId?: string; members?: Array<{ value: string }> },
    @Headers('authorization') authHeader: string | undefined,
  ) {
    const ctx = await this.authenticateScim(authHeader);
    if (!body.displayName?.trim()) {
      throw new BadRequestException({ detail: 'displayName is required' });
    }
    const created = await this.prisma.ssoGroup.create({
      data: {
        tenantId: ctx.tenantId,
        displayName: body.displayName.trim(),
        externalId: body.externalId ?? null,
        memberIds: body.members?.map((m) => m.value) ?? [],
      },
    });
    return {
      schemas: ['urn:ietf:params:scim:schemas:core:2.0:Group'],
      id: created.id,
      displayName: created.displayName,
      members: created.memberIds.map((m) => ({ value: m })),
    };
  }
}
