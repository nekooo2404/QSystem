import {
  BadRequestException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { getSsoConfig } from '../config/sso.config';
import { SsoPrismaService } from '../prisma/sso-prisma.service';
import { SsoAuditService } from '../audit/sso-audit.service';
import { generateOpaqueToken, hashSecret, sha256Hex, verifySecret } from '../crypto/hash';
import {
  buildOtpAuthUri,
  generateRecoveryCodes,
  generateTotpSecret,
  verifyTotpCode,
} from '../crypto/totp';

export interface AuthenticatedSsoSession {
  sessionId: string;
  user: {
    id: string;
    email: string;
    emailVerified: boolean;
    name: string;
    avatarUrl: string | null;
    groups: string[];
    isAdmin: boolean;
    status: string;
    mfaEnabled: boolean;
  };
  amr: string[];
}

interface PendingMfaChallenge {
  userId: string;
  expiresAt: number;
  amr: string[];
}

interface RateBucket {
  count: number;
  resetAt: number;
}

@Injectable()
export class SsoAuthService {
  private readonly pendingMfa = new Map<string, PendingMfaChallenge>();
  private readonly loginBuckets = new Map<string, RateBucket>();

  constructor(
    @Inject(SsoPrismaService) private readonly prisma: SsoPrismaService,
    @Inject(SsoAuditService) private readonly audit: SsoAuditService,
  ) {}

  private checkRateLimit(key: string, maxAttempts = 10, windowMs = 60_000): void {
    const now = Date.now();
    const bucket = this.loginBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      this.loginBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return;
    }
    bucket.count += 1;
    if (bucket.count > maxAttempts) {
      throw new UnauthorizedException({
        code: 'RATE_LIMITED',
        message: 'Quá nhiều lần thử đăng nhập. Vui lòng thử lại sau ít phút.',
      });
    }
  }

  extractIp(req: ExpressRequest): string {
    return (
      (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
      req.ip ||
      req.socket?.remoteAddress ||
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
      maxAge: (maxAgeSeconds ?? cfg.sessionTtlSeconds) * 1000,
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
    const raw = (req.cookies as Record<string, string | undefined> | undefined)?.[cfg.sessionCookieName];
    if (!raw) return null;
    const tokenHash = sha256Hex(raw);
    const session = await this.prisma.ssoSession.findUnique({
      where: { tokenHash },
      include: { user: true },
    });
    if (!session || session.revokedAt || session.expiresAt <= new Date()) {
      return null;
    }
    if (session.user.status !== 'ACTIVE') {
      return null;
    }
    return {
      sessionId: session.id,
      amr: session.amr,
      user: {
        id: session.user.id,
        email: session.user.email,
        emailVerified: session.user.emailVerified,
        name: session.user.name,
        avatarUrl: session.user.avatarUrl,
        groups: session.user.groups,
        isAdmin: session.user.isAdmin,
        status: session.user.status,
        mfaEnabled: session.user.mfaEnabled,
      },
    };
  }

  async createSessionForUser(
    userId: string,
    req: ExpressRequest,
    res: ExpressResponse,
    amr: string[] = ['pwd'],
  ): Promise<{ sessionId: string; rawToken: string }> {
    const cfg = getSsoConfig();
    const rawToken = generateOpaqueToken(32);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + cfg.sessionTtlSeconds * 1000);

    const session = await this.prisma.ssoSession.create({
      data: {
        tokenHash,
        userId,
        ipAddress: this.extractIp(req),
        userAgent: req.get('user-agent') ?? null,
        amr,
        expiresAt,
      },
    });
    this.setSessionCookie(res, rawToken, cfg.sessionTtlSeconds);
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
    const email = params.email?.trim().toLowerCase();
    const ip = this.extractIp(req);
    this.checkRateLimit(`ip:${ip}`);
    if (!email || !params.password) {
      throw new BadRequestException({ code: 'INVALID_INPUT', message: 'Email và mật khẩu là bắt buộc.' });
    }
    this.checkRateLimit(`acct:${email}`, 8, 60_000);

    const user = await this.prisma.ssoUser.findUnique({ where: { email } });
    if (!user || user.status !== 'ACTIVE' || !(await verifySecret(user.passwordHash, params.password))) {
      await this.audit.record({
        actorUserId: user?.id ?? null,
        action: 'SSO_LOGIN_FAILED',
        ipAddress: ip,
        userAgent: req.get('user-agent'),
        metadata: { email },
      });
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Email hoặc mật khẩu không chính xác.',
      });
    }

    if (user.mfaEnabled && user.mfaSecret) {
      const mfaToken = generateOpaqueToken(24);
      this.pendingMfa.set(mfaToken, {
        userId: user.id,
        expiresAt: Date.now() + 5 * 60 * 1000,
        amr: ['pwd'],
      });
      return { status: 'MFA_REQUIRED', mfaToken };
    }

    const { sessionId } = await this.createSessionForUser(user.id, req, res, ['pwd']);
    await this.audit.record({
      actorUserId: user.id,
      action: 'SSO_LOGIN_SUCCESS',
      ipAddress: ip,
      userAgent: req.get('user-agent'),
      metadata: { sessionId, amr: ['pwd'] },
    });

    return {
      status: 'AUTHENTICATED',
      sessionId,
      user: {
        id: user.id,
        email: user.email,
        emailVerified: user.emailVerified,
        name: user.name,
        avatarUrl: user.avatarUrl,
        groups: user.groups,
        isAdmin: user.isAdmin,
        status: user.status,
        mfaEnabled: user.mfaEnabled,
      },
    };
  }

  async verifyMfaLogin(
    params: { mfaToken: string; code: string },
    req: ExpressRequest,
    res: ExpressResponse,
  ): Promise<{ status: 'AUTHENTICATED'; sessionId: string; user: AuthenticatedSsoSession['user'] }> {
    const challenge = this.pendingMfa.get(params.mfaToken);
    if (!challenge || challenge.expiresAt <= Date.now()) {
      this.pendingMfa.delete(params.mfaToken);
      throw new UnauthorizedException({
        code: 'MFA_CHALLENGE_EXPIRED',
        message: 'Phiên xác thực 2 bước đã hết hạn. Vui lòng đăng nhập lại.',
      });
    }

    const user = await this.prisma.ssoUser.findUnique({ where: { id: challenge.userId } });
    if (!user || !user.mfaSecret || user.status !== 'ACTIVE') {
      throw new UnauthorizedException({ code: 'INVALID_MFA', message: 'Tài khoản không hợp lệ.' });
    }

    const normalizedCode = params.code.trim().toUpperCase();
    let verified = verifyTotpCode(user.mfaSecret, normalizedCode);
    let usedRecoveryIndex = -1;

    if (!verified && user.mfaRecoveryCodeHashes.length > 0) {
      const candidateHash = sha256Hex(normalizedCode);
      usedRecoveryIndex = user.mfaRecoveryCodeHashes.findIndex((h) => h === candidateHash);
      if (usedRecoveryIndex >= 0) {
        verified = true;
      }
    }

    if (!verified) {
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

    this.pendingMfa.delete(params.mfaToken);
    const amr = [...challenge.amr, 'otp', 'mfa'];
    const { sessionId } = await this.createSessionForUser(user.id, req, res, amr);

    await this.audit.record({
      actorUserId: user.id,
      action: 'SSO_MFA_LOGIN_SUCCESS',
      ipAddress: this.extractIp(req),
      userAgent: req.get('user-agent'),
      metadata: { sessionId, usedRecoveryCode: usedRecoveryIndex >= 0 },
    });

    return {
      status: 'AUTHENTICATED',
      sessionId,
      user: {
        id: user.id,
        email: user.email,
        emailVerified: user.emailVerified,
        name: user.name,
        avatarUrl: user.avatarUrl,
        groups: user.groups,
        isAdmin: user.isAdmin,
        status: user.status,
        mfaEnabled: user.mfaEnabled,
      },
    };
  }

  async enrollMfa(userId: string, email: string): Promise<{ secret: string; otpauthUri: string }> {
    const secret = generateTotpSecret();
    await this.prisma.ssoUser.update({
      where: { id: userId },
      data: { mfaSecret: secret, mfaEnabled: false },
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
    if (!verifyTotpCode(user.mfaSecret, code)) {
      throw new BadRequestException({ code: 'INVALID_MFA_CODE', message: 'Mã TOTP không đúng.' });
    }
    const recoveryCodes = generateRecoveryCodes(8);
    await this.prisma.ssoUser.update({
      where: { id: userId },
      data: {
        mfaEnabled: true,
        mfaRecoveryCodeHashes: recoveryCodes.map((c) => sha256Hex(c)),
      },
    });
    await this.audit.record({
      actorUserId: userId,
      action: 'SSO_MFA_ENABLED',
      ipAddress: this.extractIp(req),
      userAgent: req.get('user-agent'),
    });
    return { enabled: true, recoveryCodes };
  }

  async disableMfa(userId: string, req: ExpressRequest): Promise<{ enabled: false }> {
    await this.prisma.ssoUser.update({
      where: { id: userId },
      data: { mfaEnabled: false, mfaSecret: null, mfaRecoveryCodeHashes: [] },
    });
    await this.audit.record({
      actorUserId: userId,
      action: 'SSO_MFA_DISABLED',
      ipAddress: this.extractIp(req),
      userAgent: req.get('user-agent'),
    });
    return { enabled: false };
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    req: ExpressRequest,
  ): Promise<void> {
    if (!newPassword || newPassword.length < 8) {
      throw new BadRequestException({
        code: 'WEAK_PASSWORD',
        message: 'Mật khẩu mới cần ít nhất 8 ký tự.',
      });
    }
    const user = await this.prisma.ssoUser.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();
    if (user.passwordHash && !(await verifySecret(user.passwordHash, currentPassword))) {
      throw new BadRequestException({
        code: 'INVALID_PASSWORD',
        message: 'Mật khẩu hiện tại không chính xác.',
      });
    }
    const nextHash = await hashSecret(newPassword);
    await this.prisma.ssoUser.update({
      where: { id: userId },
      data: { passwordHash: nextHash },
    });
    await this.audit.record({
      actorUserId: userId,
      action: 'SSO_PASSWORD_CHANGED',
      ipAddress: this.extractIp(req),
      userAgent: req.get('user-agent'),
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
      action: 'SSO_SESSION_REVOKED',
      targetType: 'SsoSession',
      targetId: sessionId,
      ipAddress: this.extractIp(req),
      userAgent: req.get('user-agent'),
    });
  }
}
