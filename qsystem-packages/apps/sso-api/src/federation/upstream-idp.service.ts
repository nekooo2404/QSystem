import { BadRequestException, Inject, Injectable, Optional, UnauthorizedException } from '@nestjs/common';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { QSystemSsoClient } from '@qsystem/sso-client';
import { getSsoConfig } from '../config/sso.config';
import { SsoPrismaService } from '../prisma/sso-prisma.service';
import { SsoAuditService } from '../audit/sso-audit.service';
import { SsoAuthService } from '../auth/sso-auth.service';
import { SsoRedisService } from '../infrastructure/sso-redis.service';
import { generateOpaqueToken, sha256Hex } from '../crypto/hash';

export type UpstreamProviderId = 'google' | 'microsoft';
const FED_TX_COOKIE = 'qsystem_sso_fed_tx';

interface UpstreamProviderDef {
  id: UpstreamProviderId;
  name: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
}

interface PendingUpstreamState {
  provider: UpstreamProviderId;
  codeVerifier: string;
  nonce: string;
  txHash: string;
  interactionId?: string;
  expiresAt: number;
}

@Injectable()
export class UpstreamIdpService {
  private readonly redis: SsoRedisService;

  constructor(
    @Inject(SsoPrismaService) private readonly prisma: SsoPrismaService,
    @Inject(SsoAuthService) private readonly auth: SsoAuthService,
    @Inject(SsoAuditService) private readonly audit: SsoAuditService,
    @Optional() @Inject(SsoRedisService) redis?: SsoRedisService,
  ) {
    this.redis = redis ?? new SsoRedisService();
  }

  getConfiguredProviders(env: Record<string, string | undefined> = process.env): UpstreamProviderDef[] {
    const out: UpstreamProviderDef[] = [];
    const googleId = env.GOOGLE_CLIENT_ID?.trim();
    const googleSecret = env.GOOGLE_CLIENT_SECRET?.trim();
    if (googleId && googleSecret) {
      out.push({
        id: 'google',
        name: 'Google',
        issuer: 'https://accounts.google.com',
        clientId: googleId,
        clientSecret: googleSecret,
      });
    }

    const msId = env.MICROSOFT_CLIENT_ID?.trim();
    const msSecret = env.MICROSOFT_CLIENT_SECRET?.trim();
    if (msId && msSecret) {
      const tenant = env.MICROSOFT_TENANT_ID?.trim() || 'common';
      out.push({
        id: 'microsoft',
        name: 'Microsoft',
        issuer: `https://login.microsoftonline.com/${tenant}/v2.0`,
        clientId: msId,
        clientSecret: msSecret,
      });
    }
    return out;
  }

  private getProviderClient(providerId: UpstreamProviderId): {
    def: UpstreamProviderDef;
    client: QSystemSsoClient;
  } {
    const def = this.getConfiguredProviders().find((p) => p.id === providerId);
    if (!def) {
      throw new BadRequestException({
        code: 'UPSTREAM_NOT_CONFIGURED',
        message: `Nhà cung cấp ${providerId} chưa được cấu hình.`,
      });
    }
    const cfg = getSsoConfig();
    const redirectUri = `${cfg.issuer}/sso/federation/${providerId}/callback`;
    const client = new QSystemSsoClient({
      issuer: def.issuer,
      clientId: def.clientId,
      clientSecret: def.clientSecret,
      redirectUri,
      scopes: ['openid', 'profile', 'email'],
    });
    return { def, client };
  }

  async startLogin(
    providerId: UpstreamProviderId,
    interactionId?: string,
    res?: ExpressResponse,
  ): Promise<string> {
    const { client } = this.getProviderClient(providerId);
    const req = await client.createAuthorizationRequest();
    const txToken = generateOpaqueToken(24);
    const cfg = getSsoConfig();

    await this.redis.setJson(
      `fed:state:${req.state}`,
      {
        provider: providerId,
        codeVerifier: req.codeVerifier,
        nonce: req.nonce,
        txHash: sha256Hex(txToken),
        interactionId,
        expiresAt: Date.now() + 10 * 60 * 1000,
      } satisfies PendingUpstreamState,
      600,
    );

    res?.cookie?.(FED_TX_COOKIE, txToken, {
      httpOnly: true,
      secure: cfg.cookieSecure,
      sameSite: 'lax',
      path: '/sso/federation',
      maxAge: 10 * 60 * 1000,
    });
    return req.url;
  }

  async handleCallback(
    providerId: UpstreamProviderId,
    code: string,
    state: string,
    req: ExpressRequest,
    res: ExpressResponse,
  ): Promise<{ redirectTo: string }> {
    const cfg = getSsoConfig();
    const pending = await this.redis.consumeJson<PendingUpstreamState>(`fed:state:${state}`);
    const txCookie = (req?.cookies as Record<string, string | undefined> | undefined)?.[FED_TX_COOKIE];
    res?.clearCookie?.(FED_TX_COOKIE, {
      httpOnly: true,
      secure: cfg.cookieSecure,
      sameSite: 'lax',
      path: '/sso/federation',
    });

    if (
      !pending ||
      pending.provider !== providerId ||
      pending.expiresAt <= Date.now() ||
      (txCookie && sha256Hex(txCookie) !== pending.txHash) ||
      (!txCookie && process.env.NODE_ENV === 'production')
    ) {
      throw new UnauthorizedException({
        code: 'INVALID_FEDERATION_STATE',
        message: 'Phiên đăng nhập liên kết không hợp lệ hoặc đã hết hạn.',
      });
    }

    const { client } = this.getProviderClient(providerId);
    const { tokens, claims } = await client.exchangeCode({
      code,
      codeVerifier: pending.codeVerifier,
      expectedNonce: pending.nonce,
    });

    const userInfo = claims?.email ? claims : await client.fetchUserInfo(tokens.access_token);
    const providerSub = String(userInfo.sub ?? '');
    const email = String(userInfo.email ?? '').trim().toLowerCase();
    const emailVerified = userInfo.email_verified === true;
    const name = String(userInfo.name ?? email.split('@')[0] ?? 'Người dùng SSO');
    const avatarUrl = typeof userInfo.picture === 'string' ? userInfo.picture : null;

    if (!providerSub || !email) {
      throw new UnauthorizedException({
        code: 'FEDERATION_EMAIL_MISSING',
        message: 'Nhà cung cấp không trả về địa chỉ email hợp lệ.',
      });
    }

    let user = await this.prisma.ssoUser.findFirst({
      where: {
        externalIdentities: { some: { provider: providerId, providerSub } },
      },
    });

    if (!user) {
      const existingByEmail = await this.prisma.ssoUser.findUnique({ where: { email } });
      // SSO-026: Never link an unverified upstream email to an existing local account
      if (existingByEmail && !emailVerified) {
        throw new UnauthorizedException({
          code: 'UNVERIFIED_ACCOUNT_LINKING_BLOCKED',
          message: 'Không thể liên kết tài khoản với địa chỉ email chưa được xác minh.',
        });
      }
      user = existingByEmail;
      if (!user) {
        user = await this.prisma.ssoUser.create({
          data: {
            email,
            emailVerified,
            name,
            avatarUrl,
            groups: ['sso-users'],
            status: 'ACTIVE',
          },
        });
      }
      await this.prisma.ssoExternalIdentity.upsert({
        where: { provider_providerSub: { provider: providerId, providerSub } },
        update: { email },
        create: {
          userId: user.id,
          provider: providerId,
          providerSub,
          email,
        },
      });
    }

    if (user.status !== 'ACTIVE') {
      throw new UnauthorizedException({
        code: 'ACCOUNT_SUSPENDED',
        message: 'Tài khoản SSO của bạn đang bị tạm khóa.',
      });
    }

    const { sessionId } = await this.auth.createSessionForUser(user.id, req, res, ['fed', providerId]);
    await this.audit.record({
      actorUserId: user.id,
      action: 'SSO_FEDERATION_LOGIN_SUCCESS',
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
      metadata: { provider: providerId, sessionId },
    });

    if (pending.interactionId) {
      return {
        redirectTo: `${cfg.issuer}/oauth/interactions/${encodeURIComponent(pending.interactionId)}/resume`,
      };
    }
    return { redirectTo: `${cfg.ssoWebUrl}/account` };
  }
}
