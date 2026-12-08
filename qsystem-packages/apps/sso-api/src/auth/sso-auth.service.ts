import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { getSsoConfig } from '../config/sso.config';
import { SsoPrismaService } from '../prisma/sso-prisma.service';
import { SsoAuditService } from '../audit/sso-audit.service';
import { SsoMetricsService } from '../observability/sso-metrics.service';
import { SsoKmsService } from '../crypto/kms.service';
import { SsoRedisService } from '../infrastructure/sso-redis.service';
import { validateActiveSession } from '../security/session-validator';
import { generateOpaqueToken, hashSecret, sha256Hex, verifySecret } from '../crypto/hash';
import {
  buildOtpAuthUri,
  generateRecoveryCodes,
  generateTotpSecret,
  verifyTotpCode,
} from '../crypto/totp';
import { validatePasswordStrength } from '../security/password-policy';

export type SsoRoleValue = 'SSO_SUPER_ADMIN' | 'SSO_TENANT_ADMIN' | 'SSO_AUDITOR' | 'SSO_USER';

export interface AuthenticatedSsoSession {
  sessionId: string;
  tenantId: string;
  stepUpVerifiedAt: Date | null;
  user: {
    id: string;
    tenantId: string;
    email: string;
    emailVerified: boolean;
    name: string;
    avatarUrl: string | null;
    groups: string[];
    ssoRole: SsoRoleValue;
    isAdmin: boolean;
    status: string;
    mfaEnabled: boolean;
    mustChangePassword?: boolean;
    securityStamp: string;
  };
  amr: string[];
}

interface PendingMfaChallenge {
  userId: string;
  tenantId: string;
  expiresAt: number;
  amr: string[];
  attempts: number;
}

@Injectable()
export class SsoAuthService {
  private readonly kms: SsoKmsService;
  private readonly redis: SsoRedisService;

  constructor(
    @Inject(SsoPrismaService) private readonly prisma: SsoPrismaService,
    @Inject(SsoAuditService) private readonly audit: SsoAuditService,
    @Optional() @Inject(SsoMetricsService) private readonly metrics?: SsoMetricsService,
    @Optional() @Inject(SsoKmsService) kms?: SsoKmsService,
    @Optional() @Inject(SsoRedisService) redis?: SsoRedisService,
  ) {
    this.kms = kms ?? new SsoKmsService();
    this.redis = redis ?? new SsoRedisService();
  }

  private async checkRateLimit(key: string, maxAttempts = 10, windowMs = 60_000): Promise<void> {
    const count = await this.redis.incrementRateLimit(key, Math.ceil(windowMs / 1000));
    if (count > maxAttempts) {
      throw new UnauthorizedException({
        code: 'RATE_LIMITED',
        message: 'Quá nhiều lần thử đăng nhập. Vui lòng thử lại sau ít phút.',
      });
    }
  }

  private async decryptMfaSecret(userId: string, storedSecret: string): Promise<string> {
    return this.kms.decrypt(storedSecret, `mfa:${userId}`);
  }

  extractIp(req: ExpressRequest): string {
    return (
      (req?.headers?.['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
      req?.ip ||
      req?.socket?.remoteAddress ||
      'unknown'
    );
  }

  setSessionCookie(res: ExpressResponse, rawSessionToken: string, maxAgeSeconds?: number): void {
    const cfg = getSsoConfig();
    res.cookie(cfg.sessionCookieName, rawSessionToken, {
      httpOnly: true,
      secure: cfg.cookieSecure,
      sameSite: 'lax',
      path: '/',
      maxAge: (maxAgeSeconds ?? cfg.sessionAbsoluteSeconds) * 1000,
    });
  }

  clearSessionCookie(res: ExpressResponse): void {
    const cfg = getSsoConfig();
    res.clearCookie(cfg.sessionCookieName, {
      httpOnly: true,
      secure: cfg.cookieSecure,
      sameSite: 'lax',
      path: '/',
    });
  }

  async resolveSession(req: ExpressRequest): Promise<AuthenticatedSsoSession | null> {
    const cfg = getSsoConfig();
    const raw = (req?.cookies as Record<string, string | undefined> | undefined)?.[cfg.sessionCookieName];
    if (!raw) return null;
    const tokenHash = sha256Hex(raw);
    const session = await this.prisma.ssoSession.findUnique({
      where: { tokenHash },
      include: { user: true },
    });
    const now = new Date();
    const validity = validateActiveSession(session, session?.user, now);
    if (!validity.valid || !session) {
      if (session && validity.reason === 'session_idle_expired') {
        await this.prisma.ssoSession
          .update({
            where: { id: session.id },
            data: { revokedAt: now },
          })
          .catch(() => undefined);
      }
      return null;
    }

    const isAdminUser =
      session.user.isAdmin ||
      session.user.ssoRole === 'SSO_SUPER_ADMIN' ||
      session.user.ssoRole === 'SSO_TENANT_ADMIN';
    const idleTtl = isAdminUser ? cfg.adminIdleSeconds : cfg.sessionIdleSeconds;
    const nextIdle = new Date(Date.now() + idleTtl * 1000);
    await this.prisma.ssoSession
      .update({
        where: { id: session.id },
        data: { lastSeenAt: now, idleExpiresAt: nextIdle },
      })
      .catch(() => undefined);

    return {
      sessionId: session.id,
      tenantId: session.tenantId || session.user.tenantId || 'default',
      stepUpVerifiedAt: session.stepUpVerifiedAt ?? null,
      amr: session.amr,
      user: {
        id: session.user.id,
        tenantId: session.user.tenantId || 'default',
        email: session.user.email,
        emailVerified: session.user.emailVerified,
        name: session.user.name,
        avatarUrl: session.user.avatarUrl,
        groups: session.user.groups,
        ssoRole: (session.user.ssoRole as SsoRoleValue) || (session.user.isAdmin ? 'SSO_SUPER_ADMIN' : 'SSO_USER'),
        isAdmin: isAdminUser,
        status: session.user.status,
        mfaEnabled: session.user.mfaEnabled,
        mustChangePassword: Boolean((session.user as { mustChangePassword?: boolean }).mustChangePassword),
        securityStamp: session.user.securityStamp,
      },
    };
  }

  /** Enforce Step-up Authentication freshness for sensitive operations. */
  assertStepUpFresh(session: AuthenticatedSsoSession): void {
    const cfg = getSsoConfig();
    if (
      !session.stepUpVerifiedAt ||
      Date.now() - session.stepUpVerifiedAt.getTime() > cfg.stepUpFreshnessSeconds * 1000
    ) {
      throw new ForbiddenException({
        code: 'STEP_UP_REQUIRED',
        message: 'Thao tác nhạy cảm yêu cầu xác thực lại danh tính (Step-up Auth).',
      });
    }
  }

  async verifyStepUp(
    session: AuthenticatedSsoSession,
    params: { password?: string; totpCode?: string },
    req: ExpressRequest,
  ): Promise<{ stepUpVerifiedAt: string }> {
    const user = await this.prisma.ssoUser.findUnique({ where: { id: session.user.id } });
    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Tài khoản không hợp lệ.' });
    }
    let ok = false;
    if (user.mfaEnabled && user.mfaSecret && params.totpCode) {
      const secret = await this.decryptMfaSecret(user.id, user.mfaSecret);
      ok = verifyTotpCode(secret, params.totpCode);
    } else if (user.passwordHash && params.password) {
      ok = await verifySecret(user.passwordHash, params.password);
    }
    if (!ok) {
      await this.audit.record({
        actorUserId: user.id,
        tenantId: user.tenantId,
        action: 'MFA_FAILED',
        result: 'FAILURE',
        ipAddress: this.extractIp(req),
        userAgent: req.get('user-agent'),
        metadata: { reason: 'step_up_failed' },
      });
      throw new UnauthorizedException({
        code: 'STEP_UP_FAILED',
        message: 'Xác thực bổ sung không chính xác.',
      });
    }
    const now = new Date();
    await this.prisma.ssoSession.update({
      where: { id: session.sessionId },
      data: { stepUpVerifiedAt: now },
    });
    return { stepUpVerifiedAt: now.toISOString() };
  }

  async createSessionForUser(
    userId: string,
    req: ExpressRequest,
    res: ExpressResponse,
    amr: string[] = ['pwd'],
  ): Promise<{ sessionId: string; rawToken: string }> {
    const cfg = getSsoConfig();
    const user = await this.prisma.ssoUser.findUnique({ where: { id: userId } });
    const tenantId = user?.tenantId || 'default';
    const securityStamp = user?.securityStamp || '';
    const isAdminUser = Boolean(
      user?.isAdmin || user?.ssoRole === 'SSO_SUPER_ADMIN' || user?.ssoRole === 'SSO_TENANT_ADMIN',
    );

    // Enforce concurrent session limit (evict oldest sessions exceeding limit)
    if (typeof this.prisma.ssoSession.findMany === 'function') {
      const activeSessions = await this.prisma.ssoSession.findMany({
        where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
      });
      if (activeSessions.length >= cfg.maxConcurrentSessions) {
        const toRevoke = activeSessions.slice(cfg.maxConcurrentSessions - 1).map((s) => s.id);
        if (toRevoke.length > 0) {
          await this.prisma.ssoSession.updateMany({
            where: { id: { in: toRevoke } },
            data: { revokedAt: new Date() },
          });
        }
      }
    }

    const rawToken = generateOpaqueToken(32);
    const tokenHash = sha256Hex(rawToken);
    const now = Date.now();
    const expiresAt = new Date(now + cfg.sessionAbsoluteSeconds * 1000);
    const idleTtl = isAdminUser ? cfg.adminIdleSeconds : cfg.sessionIdleSeconds;
    const idleExpiresAt = new Date(now + idleTtl * 1000);

    // P0.5: Only set initial stepUpVerifiedAt when MFA or WebAuthn was completed (never password-only).
    const strongAuth = amr.includes('mfa') || amr.includes('webauthn');
    const session = await this.prisma.ssoSession.create({
      data: {
        tokenHash,
        userId,
        tenantId,
        securityStamp,
        ipAddress: this.extractIp(req),
        userAgent: req?.get?.('user-agent') ?? null,
        amr,
        stepUpVerifiedAt: strongAuth ? new Date(now) : null,
        expiresAt,
        idleExpiresAt,
      },
    });
    this.setSessionCookie(res, rawToken, cfg.sessionAbsoluteSeconds);
    return { sessionId: session.id, rawToken };
  }

  async loginWithPassword(
    params: { email: string; password: string },
    req: ExpressRequest,
    res: ExpressResponse,
  ): Promise<
    | { status: 'MFA_REQUIRED'; mfaToken: string }
    | { status: 'AUTHENTICATED'; sessionId: string; user: AuthenticatedSsoSession['user'] }
  > {
    const cfg = getSsoConfig();
    const email = params.email?.trim().toLowerCase();
    const ip = this.extractIp(req);
    await this.checkRateLimit(`ip:${ip}`, 20, 60_000);
    if (!email || !params.password) {
      throw new BadRequestException({ code: 'INVALID_INPUT', message: 'Email và mật khẩu là bắt buộc.' });
    }
    await this.checkRateLimit(`acct:${email}`, 10, 60_000);

    const user = await this.prisma.ssoUser.findUnique({ where: { email } });
    const now = new Date();

    if (user?.lockedUntil && user.lockedUntil > now) {
      this.metrics?.inc('login_locked');
      throw new UnauthorizedException({
        code: 'ACCOUNT_LOCKED',
        message: 'Tài khoản tạm thời bị khóa do nhập sai nhiều lần. Vui lòng thử lại sau.',
      });
    }

    const passwordOk = user ? await verifySecret(user.passwordHash, params.password) : false;
    const isExpired = Boolean(user?.expiresAt && user.expiresAt <= now);

    if (!user || user.status !== 'ACTIVE' || isExpired || !passwordOk) {
      this.metrics?.inc('login_failed');
      if (user && user.status === 'ACTIVE' && !passwordOk) {
        const nextCount = (user.failedLoginCount ?? 0) + 1;
        const shouldLock = nextCount >= cfg.maxFailedLogins;
        await this.prisma.ssoUser.update({
          where: { id: user.id },
          data: {
            failedLoginCount: nextCount,
            ...(shouldLock ? { lockedUntil: new Date(Date.now() + cfg.lockoutDurationSeconds * 1000) } : {}),
          },
        });
        if (shouldLock) {
          await this.audit.record({
            actorUserId: user.id,
            targetUserId: user.id,
            tenantId: user.tenantId,
            action: 'ACCOUNT_LOCKED',
            result: 'FAILURE',
            ipAddress: ip,
            userAgent: req?.get?.('user-agent'),
            metadata: { failedAttempts: nextCount },
          });
        }
      }
      await this.audit.record({
        actorUserId: user?.id ?? null,
        tenantId: user?.tenantId ?? null,
        action: 'LOGIN_FAILED',
        result: 'FAILURE',
        ipAddress: ip,
        userAgent: req?.get?.('user-agent'),
        metadata: { email },
      });
      // Anti-user-enumeration: identical message for unknown email / wrong password / disabled
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Email hoặc mật khẩu không chính xác.',
      });
    }

    if ((user.failedLoginCount ?? 0) > 0 || user.lockedUntil) {
      await this.prisma.ssoUser.update({
        where: { id: user.id },
        data: { failedLoginCount: 0, lockedUntil: null },
      });
    }

    if (user.mfaEnabled && user.mfaSecret) {
      const mfaToken = generateOpaqueToken(24);
      await this.redis.setJson(
        `mfa:${mfaToken}`,
        {
          userId: user.id,
          tenantId: user.tenantId || 'default',
          expiresAt: Date.now() + 5 * 60 * 1000,
          amr: ['pwd'],
          attempts: 0,
        } satisfies PendingMfaChallenge,
        300,
      );
      return { status: 'MFA_REQUIRED', mfaToken };
    }

    const { sessionId } = await this.createSessionForUser(user.id, req, res, ['pwd']);
    this.metrics?.inc('login_success');
    await this.audit.record({
      actorUserId: user.id,
      tenantId: user.tenantId,
      action: 'LOGIN_SUCCESS',
      ipAddress: ip,
      userAgent: req?.get?.('user-agent'),
      metadata: { sessionId, amr: ['pwd'] },
    });

    const isAdminUser =
      user.isAdmin || user.ssoRole === 'SSO_SUPER_ADMIN' || user.ssoRole === 'SSO_TENANT_ADMIN';

    return {
      status: 'AUTHENTICATED',
      sessionId,
      user: {
        id: user.id,
        tenantId: user.tenantId || 'default',
        email: user.email,
        emailVerified: user.emailVerified,
        name: user.name,
        avatarUrl: user.avatarUrl,
        groups: user.groups,
        ssoRole: (user.ssoRole as SsoRoleValue) || (isAdminUser ? 'SSO_SUPER_ADMIN' : 'SSO_USER'),
        isAdmin: isAdminUser,
        status: user.status,
        mfaEnabled: user.mfaEnabled,
        securityStamp: user.securityStamp,
      },
    };
  }

  async verifyMfaLogin(
    params: { mfaToken: string; code: string },
    req: ExpressRequest,
    res: ExpressResponse,
  ): Promise<{ status: 'AUTHENTICATED'; sessionId: string; user: AuthenticatedSsoSession['user'] }> {
    const cfg = getSsoConfig();
    const mfaKey = `mfa:${params.mfaToken}`;
    const challenge = await this.redis.getJson<PendingMfaChallenge>(mfaKey);
    if (!challenge || challenge.expiresAt <= Date.now()) {
      await this.redis.del(mfaKey);
      throw new UnauthorizedException({
        code: 'MFA_CHALLENGE_EXPIRED',
        message: 'Phiên xác thực 2 bước đã hết hạn. Vui lòng đăng nhập lại.',
      });
    }

    const user = await this.prisma.ssoUser.findUnique({ where: { id: challenge.userId } });
    if (!user || !user.mfaSecret || user.status !== 'ACTIVE') {
      await this.redis.del(mfaKey);
      throw new UnauthorizedException({ code: 'INVALID_MFA', message: 'Tài khoản không hợp lệ.' });
    }

    const normalizedCode = params.code.trim().toUpperCase();
    const plainSecret = await this.decryptMfaSecret(user.id, user.mfaSecret);
    let verified = verifyTotpCode(plainSecret, normalizedCode);
    let usedRecoveryIndex = -1;

    if (!verified && user.mfaRecoveryCodeHashes.length > 0) {
      const candidateHash = sha256Hex(normalizedCode);
      usedRecoveryIndex = user.mfaRecoveryCodeHashes.findIndex((h) => h === candidateHash);
      if (usedRecoveryIndex >= 0) {
        verified = true;
      }
    }

    if (!verified) {
      challenge.attempts += 1;
      this.metrics?.inc('mfa_failed');
      await this.audit.record({
        actorUserId: user.id,
        tenantId: user.tenantId,
        action: 'MFA_FAILED',
        result: 'FAILURE',
        ipAddress: this.extractIp(req),
        userAgent: req?.get?.('user-agent'),
        metadata: { attempts: challenge.attempts },
      });
      // SSO-013: Invalidate challenge after max OTP attempts
      if (challenge.attempts >= cfg.maxOtpAttempts) {
        await this.redis.del(mfaKey);
        throw new UnauthorizedException({
          code: 'MFA_CHALLENGE_LOCKED',
          message: 'Nhập sai mã xác thực quá số lần cho phép. Vui lòng đăng nhập lại.',
        });
      }
      const remainingSec = Math.max(1, Math.ceil((challenge.expiresAt - Date.now()) / 1000));
      await this.redis.setJson(mfaKey, challenge, remainingSec);
      throw new UnauthorizedException({
        code: 'INVALID_MFA_CODE',
        message: 'Mã xác thực 2 bước không chính xác.',
      });
    }

    if (usedRecoveryIndex >= 0) {
      const remaining = user.mfaRecoveryCodeHashes.filter((_, idx) => idx !== usedRecoveryIndex);
      await this.prisma.ssoUser.update({
        where: { id: user.id },
        data: { mfaRecoveryCodeHashes: remaining },
      });
    }

    await this.redis.del(mfaKey);
    const amr = [...challenge.amr, 'otp', 'mfa'];
    const { sessionId } = await this.createSessionForUser(user.id, req, res, amr);
    this.metrics?.inc('login_success');

    await this.audit.record({
      actorUserId: user.id,
      tenantId: user.tenantId,
      action: 'LOGIN_SUCCESS',
      ipAddress: this.extractIp(req),
      userAgent: req?.get?.('user-agent'),
      metadata: { sessionId, amr, usedRecoveryCode: usedRecoveryIndex >= 0 },
    });

    const isAdminUser =
      user.isAdmin || user.ssoRole === 'SSO_SUPER_ADMIN' || user.ssoRole === 'SSO_TENANT_ADMIN';

    return {
      status: 'AUTHENTICATED',
      sessionId,
      user: {
        id: user.id,
        tenantId: user.tenantId || 'default',
        email: user.email,
        emailVerified: user.emailVerified,
        name: user.name,
        avatarUrl: user.avatarUrl,
        groups: user.groups,
        ssoRole: (user.ssoRole as SsoRoleValue) || (isAdminUser ? 'SSO_SUPER_ADMIN' : 'SSO_USER'),
        isAdmin: isAdminUser,
        status: user.status,
        mfaEnabled: user.mfaEnabled,
        securityStamp: user.securityStamp,
      },
    };
  }

  async enrollMfa(userId: string, email: string): Promise<{ secret: string; otpauthUri: string }> {
    const secret = generateTotpSecret();
    const encryptedSecret = await this.kms.encrypt(secret, `mfa:${userId}`);
    await this.prisma.ssoUser.update({
      where: { id: userId },
      data: { mfaSecret: encryptedSecret, mfaEnabled: false },
    });
    return {
      secret,
      otpauthUri: buildOtpAuthUri({
        issuer: 'QSystem SSO',
        accountName: email,
        secret,
      }),
    };
  }

  async confirmMfa(
    userId: string,
    code: string,
    req: ExpressRequest,
  ): Promise<{ enabled: true; recoveryCodes: string[] }> {
    const user = await this.prisma.ssoUser.findUnique({ where: { id: userId } });
    if (!user?.mfaSecret) {
      throw new BadRequestException({ code: 'MFA_NOT_ENROLLED', message: 'Chưa khởi tạo MFA.' });
    }
    const plainSecret = await this.decryptMfaSecret(user.id, user.mfaSecret);
    if (!verifyTotpCode(plainSecret, code)) {
      throw new BadRequestException({ code: 'INVALID_MFA_CODE', message: 'Mã TOTP không đúng.' });
    }
    const recoveryCodes = generateRecoveryCodes(8);
    // Re-encrypt legacy plaintext MFA secret if needed
    const encryptedSecret = this.kms.isEncrypted(user.mfaSecret)
      ? user.mfaSecret
      : await this.kms.encrypt(plainSecret, `mfa:${user.id}`);
    await this.prisma.ssoUser.update({
      where: { id: userId },
      data: {
        mfaEnabled: true,
        mfaSecret: encryptedSecret,
        mfaRecoveryCodeHashes: recoveryCodes.map((c) => sha256Hex(c)),
      },
    });
    await this.audit.record({
      actorUserId: userId,
      tenantId: user.tenantId,
      action: 'MFA_ENABLED',
      ipAddress: this.extractIp(req),
      userAgent: req?.get?.('user-agent'),
    });
    return { enabled: true, recoveryCodes };
  }

  async disableMfa(userId: string, req: ExpressRequest): Promise<{ enabled: false }> {
    const user = await this.prisma.ssoUser.update({
      where: { id: userId },
      data: {
        mfaEnabled: false,
        mfaSecret: null,
        mfaRecoveryCodeHashes: [],
        securityStamp: generateOpaqueToken(12),
      },
    });
    await this.audit.record({
      actorUserId: userId,
      targetUserId: userId,
      tenantId: user.tenantId,
      action: 'MFA_RESET',
      ipAddress: this.extractIp(req),
      userAgent: req?.get?.('user-agent'),
    });
    return { enabled: false };
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    req: ExpressRequest,
    currentSessionId?: string,
  ): Promise<void> {
    const check = validatePasswordStrength(newPassword);
    if (!check.valid) {
      throw new BadRequestException({ code: 'WEAK_PASSWORD', message: check.reason });
    }
    const user = await this.prisma.ssoUser.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();
    if (user.passwordHash && !(await verifySecret(user.passwordHash, currentPassword))) {
      throw new BadRequestException({
        code: 'INVALID_PASSWORD',
        message: 'Mật khẩu hiện tại không chính xác.',
      });
    }
    const nextStamp = generateOpaqueToken(12);
    const nextHash = await hashSecret(newPassword);
    await this.prisma.ssoUser.update({
      where: { id: userId },
      data: { passwordHash: nextHash, securityStamp: nextStamp, mustChangePassword: false },
    });

    // Revoke all other sessions & refresh tokens on password change (Section 2.4)
    const now = new Date();
    await this.prisma.ssoSession.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(currentSessionId ? { id: { not: currentSessionId } } : {}),
      },
      data: { revokedAt: now },
    });
    if (currentSessionId) {
      await this.prisma.ssoSession.update({
        where: { id: currentSessionId },
        data: { securityStamp: nextStamp },
      });
    }
    await this.prisma.ssoRefreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });

    await this.audit.record({
      actorUserId: userId,
      targetUserId: userId,
      tenantId: user.tenantId,
      action: 'PASSWORD_CHANGED',
      ipAddress: this.extractIp(req),
      userAgent: req?.get?.('user-agent'),
    });
  }

  /** Request single-use password reset token (15 min TTL, anti-enumeration). */
  async requestPasswordReset(email: string, req: ExpressRequest): Promise<{ resetToken?: string }> {
    const cfg = getSsoConfig();
    const normalized = email?.trim().toLowerCase();
    if (!normalized) return {};
    const user = await this.prisma.ssoUser.findUnique({ where: { email: normalized } });
    if (!user || user.status !== 'ACTIVE') {
      return {};
    }
    const rawToken = generateOpaqueToken(32);
    const expiresAt = new Date(Date.now() + cfg.passwordResetTtlSeconds * 1000);
    await this.prisma.ssoPasswordResetToken.create({
      data: {
        tokenHash: sha256Hex(rawToken),
        userId: user.id,
        expiresAt,
      },
    });
    // P1.11: Enqueue durable email outbox delivery record (never store raw token in logs)
    const emailOutbox = (this.prisma as unknown as {
      ssoEmailOutbox?: { create: (args: { data: Record<string, unknown> }) => Promise<unknown> };
    }).ssoEmailOutbox;
    if (typeof emailOutbox?.create === 'function') {
      const resetUrl = `${cfg.ssoWebUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;
      await emailOutbox
        .create({
          data: {
            tenantId: user.tenantId || 'default',
            recipient: user.email,
            template: 'password_reset',
            subject: 'Đặt lại mật khẩu QSystem SSO',
            payload: {
              name: user.name,
              resetUrl,
              expiresAt: expiresAt.toISOString(),
            },
            status: 'PENDING',
          },
        })
        .catch(() => undefined);
    }
    await this.audit.record({
      actorUserId: user.id,
      targetUserId: user.id,
      tenantId: user.tenantId,
      action: 'PASSWORD_RESET',
      ipAddress: this.extractIp(req),
      userAgent: req?.get?.('user-agent'),
      metadata: { stage: 'requested' },
    });
    return process.env.NODE_ENV === 'production' ? {} : { resetToken: rawToken };
  }

  /** Consume single-use password reset token atomically (SSO-020). */
  async confirmPasswordReset(
    rawToken: string,
    newPassword: string,
    req: ExpressRequest,
  ): Promise<{ ok: true }> {
    const check = validatePasswordStrength(newPassword);
    if (!check.valid) {
      throw new BadRequestException({ code: 'WEAK_PASSWORD', message: check.reason });
    }
    const tokenHash = sha256Hex(rawToken);
    const now = new Date();
    const record = await this.prisma.ssoPasswordResetToken.findUnique({ where: { tokenHash } });
    if (!record || record.usedAt || record.expiresAt <= now) {
      throw new BadRequestException({
        code: 'INVALID_RESET_TOKEN',
        message: 'Liên kết đặt lại mật khẩu không hợp lệ hoặc đã được sử dụng.',
      });
    }
    // Atomic single-use claim
    const claimed = await this.prisma.ssoPasswordResetToken.updateMany({
      where: { id: record.id, usedAt: null },
      data: { usedAt: now },
    });
    if (claimed.count === 0) {
      throw new BadRequestException({
        code: 'RESET_TOKEN_ALREADY_USED',
        message: 'Liên kết đặt lại mật khẩu đã được sử dụng.',
      });
    }

    const nextStamp = generateOpaqueToken(12);
    await this.prisma.ssoUser.update({
      where: { id: record.userId },
      data: {
        passwordHash: await hashSecret(newPassword),
        securityStamp: nextStamp,
        mustChangePassword: false,
        failedLoginCount: 0,
        lockedUntil: null,
      },
    });
    await this.prisma.ssoSession.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: now },
    });
    await this.prisma.ssoRefreshToken.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: now },
    });

    await this.audit.record({
      actorUserId: record.userId,
      targetUserId: record.userId,
      action: 'PASSWORD_RESET',
      ipAddress: this.extractIp(req),
      userAgent: req?.get?.('user-agent'),
      metadata: { stage: 'completed' },
    });
    return { ok: true };
  }

  /** Instant Leaver Kill-Switch: disable user, rotate securityStamp, revoke all sessions & refresh tokens. */
  async revokeAllUserAccess(
    targetUserId: string,
    actorUserId: string | null,
    req?: ExpressRequest,
  ): Promise<void> {
    const now = new Date();
    await this.prisma.ssoUser.update({
      where: { id: targetUserId },
      data: {
        status: 'DISABLED',
        disabledAt: now,
        securityStamp: generateOpaqueToken(12),
      },
    });
    await this.prisma.ssoSession.updateMany({
      where: { userId: targetUserId, revokedAt: null },
      data: { revokedAt: now },
    });
    await this.prisma.ssoRefreshToken.updateMany({
      where: { userId: targetUserId, revokedAt: null },
      data: { revokedAt: now },
    });
    await this.audit.record({
      actorUserId,
      targetUserId,
      action: 'USER_DISABLED',
      targetType: 'SsoUser',
      targetId: targetUserId,
      ipAddress: req ? this.extractIp(req) : undefined,
      userAgent: req?.get?.('user-agent'),
    });
  }

  async listUserSessions(userId: string, currentSessionId: string) {
    const sessions = await this.prisma.ssoSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    return sessions.map((s) => ({
      id: s.id,
      ipAddress: s.ipAddress,
      userAgent: s.userAgent,
      amr: s.amr,
      createdAt: s.createdAt,
      lastSeenAt: s.lastSeenAt,
      expiresAt: s.expiresAt,
      isCurrent: s.id === currentSessionId,
    }));
  }

  async revokeUserSession(userId: string, sessionId: string, req: ExpressRequest): Promise<void> {
    const now = new Date();
    await this.prisma.ssoSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: now },
    });
    await this.prisma.ssoRefreshToken.updateMany({
      where: { sessionId, userId, revokedAt: null },
      data: { revokedAt: now },
    });
    await this.audit.record({
      actorUserId: userId,
      action: 'TOKEN_REVOKED',
      targetType: 'SsoSession',
      targetId: sessionId,
      ipAddress: this.extractIp(req),
      userAgent: req?.get?.('user-agent'),
    });
  }

  /** Self-service profile update — strictly whitelists name/avatarUrl only (SSO-025). */
  async updateOwnProfile(
    session: AuthenticatedSsoSession,
    body: Record<string, unknown>,
  ): Promise<{ name: string; avatarUrl: string | null }> {
    const forbiddenFields = ['ssoRole', 'role', 'isAdmin', 'tenantId', 'status', 'groups'];
    for (const field of forbiddenFields) {
      if (field in body) {
        throw new ForbiddenException({
          code: 'FORBIDDEN_FIELD_UPDATE',
          message: `Không được phép tự thay đổi trường "${field}".`,
        });
      }
    }
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : session.user.name;
    const avatarUrl = typeof body.avatarUrl === 'string' ? body.avatarUrl.trim() : session.user.avatarUrl;
    const updated = await this.prisma.ssoUser.update({
      where: { id: session.user.id },
      data: { name, avatarUrl },
    });
    return { name: updated.name, avatarUrl: updated.avatarUrl };
  }
}
