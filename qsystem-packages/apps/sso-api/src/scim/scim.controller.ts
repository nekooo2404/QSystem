import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  UnauthorizedException,
} from '@nestjs/common';
import { getSsoConfig } from '../config/sso.config';
import { SsoPrismaService } from '../prisma/sso-prisma.service';
import { SsoAuthService } from '../auth/sso-auth.service';
import { SsoAuditService } from '../audit/sso-audit.service';
import { generateOpaqueToken, hashSecret } from '../crypto/hash';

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

/**
 * RFC 7644 SCIM 2.0 Provisioning & Deprovisioning endpoints (Joiner / Mover / Leaver).
 * Protected by dedicated SSO_SCIM_TOKEN bearer token.
 */
@Controller('scim/v2')
export class ScimController {
  constructor(
    @Inject(SsoPrismaService) private readonly prisma: SsoPrismaService,
    @Inject(SsoAuthService) private readonly auth: SsoAuthService,
    @Inject(SsoAuditService) private readonly audit: SsoAuditService,
  ) {}

  private assertScimAuth(authHeader: string | undefined): void {
    const expected = getSsoConfig().scimBearerToken;
    if (!expected) {
      throw new UnauthorizedException({
        code: 'SCIM_NOT_CONFIGURED',
        message: 'SCIM provisioning token is not configured on this SSO server.',
      });
    }
    const provided = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!provided || provided !== expected) {
      throw new UnauthorizedException({ code: 'INVALID_SCIM_TOKEN', message: 'Invalid SCIM bearer token.' });
    }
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
  async listUsers(@Headers('authorization') authHeader: string | undefined) {
    this.assertScimAuth(authHeader);
    const users = await this.prisma.ssoUser.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
    return {
      schemas: ['urn:ietf:params:scim:api:messages:2.0:ListResponse'],
      totalResults: users.length,
      itemsPerPage: users.length,
      startIndex: 1,
      Resources: users.map((u) => this.toScimUser(u)),
    };
  }

  @Post('Users')
  async createUser(
    @Body() body: ScimUserPayload,
    @Headers('authorization') authHeader: string | undefined,
  ) {
    this.assertScimAuth(authHeader);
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
        tenantId: 'default',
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
      tenantId: created.tenantId,
      action: 'SCIM_USER_PROVISIONED',
      targetType: 'SsoUser',
      targetId: created.id,
      metadata: { email: created.email },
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
    this.assertScimAuth(authHeader);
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
    return this.toScimUser(updated);
  }

  @Delete('Users/:id')
  @HttpCode(204)
  async deleteUser(
    @Param('id') id: string,
    @Headers('authorization') authHeader: string | undefined,
  ): Promise<void> {
    this.assertScimAuth(authHeader);
    await this.auth.revokeAllUserAccess(id, null);
  }

  @Get('Groups')
  async listGroups(@Headers('authorization') authHeader: string | undefined) {
    this.assertScimAuth(authHeader);
    const groups = await this.prisma.ssoGroup.findMany({ orderBy: { createdAt: 'desc' } });
    return {
      schemas: ['urn:ietf:params:scim:api:messages:2.0:ListResponse'],
      totalResults: groups.length,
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
    this.assertScimAuth(authHeader);
    if (!body.displayName?.trim()) {
      throw new BadRequestException({ detail: 'displayName is required' });
    }
    const created = await this.prisma.ssoGroup.create({
      data: {
        tenantId: 'default',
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
