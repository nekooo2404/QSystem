import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';

export type RegistrationResponseJSON = Parameters<typeof verifyRegistrationResponse>[0]['response'];
export type AuthenticationResponseJSON = Parameters<typeof verifyAuthenticationResponse>[0]['response'];
type AuthenticatorTransportFuture = NonNullable<
  NonNullable<Parameters<typeof generateRegistrationOptions>[0]['excludeCredentials']>[number]['transports']
>[number];
import { SsoPrismaService } from '../prisma/sso-prisma.service';
import { SsoRedisService } from '../infrastructure/sso-redis.service';
import { SsoAuthService, type AuthenticatedSsoSession } from '../auth/sso-auth.service';
import { SsoAuditService } from '../audit/sso-audit.service';
import { getSsoConfig } from '../config/sso.config';
import { generateOpaqueToken } from '../crypto/hash';

const CHALLENGE_TTL_SECONDS = 300;

@Injectable()
export class WebAuthnService {
  constructor(
    @Inject(SsoPrismaService) private readonly prisma: SsoPrismaService,
    @Inject(SsoRedisService) private readonly redis: SsoRedisService,
    @Inject(SsoAuthService) private readonly auth: SsoAuthService,
    @Inject(SsoAuditService) private readonly audit: SsoAuditService,
  ) {}

  resolveRpContext(req: ExpressRequest): { rpId: string; rpName: string; expectedOrigin: string } {
    const envRpId = process.env.SSO_WEBAUTHN_RP_ID?.trim();
    const envOrigin = process.env.SSO_WEBAUTHN_ORIGIN?.trim();
    const cfg = getSsoConfig();

    const originHeader = req?.get?.('origin')?.trim();
    const hostHeader =
      req?.get?.('x-forwarded-host')?.split(',')[0]?.trim() ||
      req?.get?.('host')?.trim() ||
      'localhost:3100';
    const proto = req?.get?.('x-forwarded-proto')?.split(',')[0]?.trim() || req?.protocol || 'http';

    const expectedOrigin = envOrigin || originHeader || `${proto}://${hostHeader}`;
    let rpId = envRpId;
    if (!rpId) {
      try {
        rpId = new URL(expectedOrigin).hostname;
      } catch {
        rpId = new URL(cfg.issuer).hostname;
      }
    }

    return {
      rpId,
      rpName: process.env.SSO_WEBAUTHN_RP_NAME?.trim() || 'QSystem SSO',
      expectedOrigin,
    };
  }

  async createRegistrationOptions(session: AuthenticatedSsoSession, req: ExpressRequest) {
    const { rpId, rpName } = this.resolveRpContext(req);
    const existing = await this.prisma.ssoPasskeyCredential.findMany({
      where: { userId: session.user.id },
    });

    const options = await generateRegistrationOptions({
      rpName,
      rpID: rpId,
      userName: session.user.email,
      userDisplayName: session.user.name,
      attestationType: 'none',
      excludeCredentials: existing.map((c) => ({
        id: c.credentialId,
        transports: c.transports as AuthenticatorTransportFuture[],
      })),
      authenticatorSelection: {
        residentKey: 'required',
        requireResidentKey: true,
        userVerification: 'preferred',
      },
    });

    await this.redis.setJson(
      `webauthn:reg:${session.user.id}`,
      { challenge: options.challenge, rpId, userVerification: 'preferred' },
      CHALLENGE_TTL_SECONDS,
    );

    return options;
  }

  async verifyRegistration(
    session: AuthenticatedSsoSession,
    response: RegistrationResponseJSON,
    deviceName: string | undefined,
    req: ExpressRequest,
  ) {
    const pending = await this.redis.consumeJson<{
      challenge: string;
      rpId: string;
      userVerification: string;
    }>(`webauthn:reg:${session.user.id}`);
    if (!pending) {
      throw new BadRequestException({
        code: 'PASSKEY_CHALLENGE_EXPIRED',
        message: 'Phiên đăng ký Passkey đã hết hạn. Vui lòng thử lại.',
      });
    }

    const { expectedOrigin } = this.resolveRpContext(req);
    const verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: pending.challenge,
      expectedOrigin,
      expectedRPID: pending.rpId,
      // Relax UV when creation requested 'preferred' per WebAuthn spec & modern-web-guidance
      requireUserVerification: pending.userVerification === 'required',
    });

    if (!verification.verified || !verification.registrationInfo) {
      throw new BadRequestException({
        code: 'PASSKEY_VERIFY_FAILED',
        message: 'Xác minh Passkey thất bại.',
      });
    }

    const { credentialID, credentialPublicKey, counter } = verification.registrationInfo;
    const created = await this.prisma.ssoPasskeyCredential.create({
      data: {
        userId: session.user.id,
        credentialId: credentialID,
        publicKey: Buffer.from(credentialPublicKey).toString('base64url'),
        counter,
        deviceName: deviceName?.trim() || 'Passkey / Security Key',
        transports: response.response.transports ?? [],
      },
    });

    await this.audit.record({
      actorUserId: session.user.id,
      tenantId: session.tenantId,
      action: 'PASSKEY_REGISTERED',
      targetType: 'SsoPasskeyCredential',
      targetId: created.id,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
    });

    return {
      id: created.id,
      deviceName: created.deviceName,
      createdAt: created.createdAt,
    };
  }

  async createAuthenticationOptions(req: ExpressRequest) {
    const { rpId } = this.resolveRpContext(req);
    const options = await generateAuthenticationOptions({
      rpID: rpId,
      allowCredentials: [], // Discoverable credentials per passkey-authentication guide
      userVerification: 'preferred',
    });

    const txId = generateOpaqueToken(18);
    await this.redis.setJson(
      `webauthn:auth:${txId}`,
      { challenge: options.challenge, rpId, userVerification: 'preferred' },
      CHALLENGE_TTL_SECONDS,
    );

    return { txId, options };
  }

  async verifyAuthentication(
    txId: string,
    response: AuthenticationResponseJSON,
    req: ExpressRequest,
    res: ExpressResponse,
  ) {
    const pending = await this.redis.consumeJson<{
      challenge: string;
      rpId: string;
      userVerification: string;
    }>(`webauthn:auth:${txId}`);
    if (!pending) {
      throw new UnauthorizedException({
        code: 'PASSKEY_CHALLENGE_EXPIRED',
        message: 'Thử thách Passkey đã hết hạn. Vui lòng thử lại.',
      });
    }

    const cred = await this.prisma.ssoPasskeyCredential.findUnique({
      where: { credentialId: response.id },
      include: { user: true },
    });
    // Return explicit HTTP 404 when credential is unknown so client can invoke Signal API
    if (!cred) {
      throw new NotFoundException({
        code: 'PASSKEY_NOT_FOUND',
        message: 'Passkey không tồn tại trên hệ thống.',
      });
    }
    if (cred.user.status !== 'ACTIVE' || (cred.user.expiresAt && cred.user.expiresAt <= new Date())) {
      throw new UnauthorizedException({
        code: 'ACCOUNT_DISABLED',
        message: 'Tài khoản đã bị vô hiệu hóa hoặc hết hạn.',
      });
    }

    const { expectedOrigin } = this.resolveRpContext(req);
    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: pending.challenge,
      expectedOrigin,
      expectedRPID: pending.rpId,
      requireUserVerification: pending.userVerification === 'required',
      authenticator: {
        credentialID: cred.credentialId,
        credentialPublicKey: Buffer.from(cred.publicKey, 'base64url'),
        counter: cred.counter,
        transports: cred.transports as AuthenticatorTransportFuture[],
      },
    });

    if (!verification.verified) {
      throw new UnauthorizedException({
        code: 'PASSKEY_AUTH_FAILED',
        message: 'Xác thực Passkey không thành công.',
      });
    }

    await this.prisma.ssoPasskeyCredential.update({
      where: { id: cred.id },
      data: {
        counter: verification.authenticationInfo.newCounter,
        lastUsedAt: new Date(),
      },
    });

    // Passkey/FIDO2 is phishing-resistant MFA (satisfies both webauthn + mfa + step-up!)
    const { sessionId } = await this.auth.createSessionForUser(
      cred.user.id,
      req,
      res,
      ['webauthn', 'mfa'],
    );
    await this.audit.record({
      actorUserId: cred.user.id,
      tenantId: cred.user.tenantId,
      action: 'LOGIN_SUCCESS',
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
      metadata: { sessionId, amr: ['webauthn', 'mfa'], passkeyId: cred.id },
    });

    return {
      status: 'AUTHENTICATED' as const,
      sessionId,
      user: {
        id: cred.user.id,
        tenantId: cred.user.tenantId,
        email: cred.user.email,
        name: cred.user.name,
        ssoRole: cred.user.ssoRole,
        isAdmin: cred.user.isAdmin,
        mfaEnabled: cred.user.mfaEnabled,
      },
    };
  }

  async listUserPasskeys(userId: string) {
    const items = await this.prisma.ssoPasskeyCredential.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return items.map((p) => ({
      id: p.id,
      deviceName: p.deviceName,
      transports: p.transports,
      lastUsedAt: p.lastUsedAt,
      createdAt: p.createdAt,
    }));
  }

  async deleteUserPasskey(userId: string, passkeyId: string, req: ExpressRequest): Promise<void> {
    await this.prisma.ssoPasskeyCredential.deleteMany({
      where: { id: passkeyId, userId },
    });
    await this.audit.record({
      actorUserId: userId,
      action: 'PASSKEY_REMOVED',
      targetType: 'SsoPasskeyCredential',
      targetId: passkeyId,
      ipAddress: this.auth.extractIp(req),
      userAgent: req.get('user-agent'),
    });
  }
}
