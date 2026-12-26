import { Inject, Injectable, HttpException, HttpStatus, Optional } from '@nestjs/common';
import { Prisma, type Role } from '@prisma/client';
import { SsoClientError, type QSystemSsoClient } from '@qsystem/sso-client';
import * as argon2 from 'argon2';
import * as crypto from 'node:crypto';
import * as jwt from 'jsonwebtoken';
import { isProductionLike } from '../config/env.config';
import { DEFAULT_TENANT_ID, PrismaService } from '../prisma/prisma.service';
import { CSRF_COOKIE } from './csrf.util';
import { listRolePermissions } from './policy-engine';
import { SessionStoreService } from './session-store.service';
import { getSsoClientFromEnv, getSsoTenantSlug } from './sso-oidc';
import { SsoHrmSyncService } from './sso-hrm-sync.service';

export interface SsoIdentityLoginInput {
  issuer: string;
  subject: string;
  email?: string;
  emailVerified?: boolean;
  name?: string;
  avatarUrl?: string | null;
  ssoSid?: string;
  tenantSlug?: string;
}

export type SsoLifecycleEventType =
  | 'USER_CREATED'
  | 'USER_UPDATED'
  | 'USER_DISABLED'
  | 'USER_ENABLED'
  | 'SESSION_REVOKED'
  | 'TENANT_DISABLED'
  | 'APP_DETACHED'
  | string;

export interface SsoLifecycleEvent {
  eventId: string;
  eventType: SsoLifecycleEventType;
  eventVersion: number | bigint;
  tenantId?: string;
  tenantSlug: string;
  issuer?: string;
  subject?: string;
  payload?: Record<string, unknown>;
}

export type SsoLifecycleApplyResult = 'PROCESSED' | 'IGNORED_DUPLICATE' | 'IGNORED_STALE';

export interface RequestViewer {
  id: string;
  role: Role;
}

interface AccessTokenPayload {
  sub: string;
  role: RequestViewer['role'];
  sid?: string;
  iatMs?: number;
}

interface LookupRow {
  id: string;
  password_hash: string;
  role: Role;
  department_id: string | null;
  status: string;
}

interface RefreshRow {
  id: string;
  user_id: string;
  expires_at: Date | string;
  revoked_at: Date | string | null;
  replaced_by_id: string | null;
  remember: boolean;
  device_info?: string | null;
  last_used_at?: Date | string | null;
}

type TxClient = Prisma.TransactionClient;

const ACCESS_TTL_SECONDS = 15 * 60;
const ACCESS_TTL_MS = ACCESS_TTL_SECONDS * 1000;
const REMEMBER_REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_REFRESH_TTL_MS = 12 * 60 * 60 * 1000;
export const ACCESS_COOKIE = 'access_token';
export const REFRESH_COOKIE = 'refresh_token';
const JWT_ISSUER = 'qsystem-api';
const JWT_AUDIENCE = 'qsystem-web';

function failFastJwtSecret(): string {
  // JWT_SECRET is required everywhere (prod and test). The spec sets a
  // test-only TEST_JWT_SECRET in bootstrap — that value never touches app
  // code; if it is unset the constructor throws before signing anything.
  const secret = process.env.JWT_SECRET ?? (process.env.NODE_ENV === 'test' ? process.env.TEST_JWT_SECRET : undefined);
  if (!secret) {
    throw new Error(
      'qsystem: JWT_SECRET (or test-only TEST_JWT_SECRET when NODE_ENV=test) must be set — refusing to sign with a default key.',
    );
  }
  return secret;
}

function error(code: string, message: string, status: HttpStatus): HttpException {
  return new HttpException({ code, message }, status);
}

/** Sentinels thrown inside the rotation tx so the rollback is guaranteed. */
const ROTATION_CONFLICT = Symbol('ROTATION_CONFLICT');
const RATE_LIMITED = Symbol('RATE_LIMITED');

export function codedUnauthorized(code = 'UNAUTHORIZED', message = 'Unauthorized'): HttpException {
  return new HttpException({ code, message }, HttpStatus.UNAUTHORIZED);
}

const AVATAR_DATA_URL_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/i;
const MAX_AVATAR_URL_CHARS = 350_000;

@Injectable()
export class IamService {
  // NOTE: explicit @Inject — vitest runs through esbuild, which does not emit
  // decorator metadata, so constructor-param DI needs explicit tokens.
  private readonly jwtSecret: string;
  private readonly sessions: SessionStoreService;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Optional() @Inject(SessionStoreService) sessions?: SessionStoreService,
    @Optional() @Inject(SsoHrmSyncService) private readonly ssoHrmSync?: SsoHrmSyncService,
  ) {
    this.jwtSecret = failFastJwtSecret();
    this.sessions = sessions ?? new SessionStoreService();
  }

  /** Pre-identity lookup via SECURITY DEFINER — never queries users directly. */
  private async lookupIdentity(email: string): Promise<LookupRow | null> {
    const rows = await this.prisma.lookupIdentity(email);
    return (rows[0] as LookupRow | undefined) ?? null;
  }

  /** Pre-identity refresh-token lookup via DEFINER — never queries table directly. */
  private async lookupRefresh(tokenHash: string): Promise<RefreshRow | null> {
    const rows = await this.prisma.lookupRefresh(tokenHash);
    return (rows[0] as RefreshRow | undefined) ?? null;
  }

  private signAccess(viewer: RequestViewer, sid: string): { token: string; issuedAtMs: number } {
    const issuedAtMs = Date.now();
    const token = jwt.sign(
      { sub: viewer.id, role: viewer.role, sid, iatMs: issuedAtMs },
      this.jwtSecret,
      {
        algorithm: 'HS256',
        expiresIn: ACCESS_TTL_SECONDS,
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
        jwtid: crypto.randomUUID(),
      },
    );
    return { token, issuedAtMs };
  }

  private hashToken(raw: string): string {
    return crypto.createHash('sha256').update(raw).digest('hex');
  }

  private asTime(value: Date | string | null): number | null {
    if (value === null || value === undefined) return null;
    // PG may hand back a string for TIMESTAMP columns through some drivers —
    // coerce instead of assuming Date, else a 500 instead of the intended 401.
    return new Date(value).getTime();
  }

  private async createRefreshToken(
    db: TxClient,
    userId: string,
    remember = true,
    deviceInfo: string | null = null,
  ): Promise<{ id: string; raw: string }> {
    const raw = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    const ttlMs = remember ? REMEMBER_REFRESH_TTL_MS : SESSION_REFRESH_TTL_MS;
    const created = await db.refreshToken.create({
      data: {
        userId,
        tokenHash: this.hashToken(raw),
        expiresAt: new Date(now + ttlMs),
        remember,
        deviceInfo,
        lastUsedAt: new Date(now),
        tenantId: null,
      },
      select: { id: true },
    });
    return { id: created.id, raw };
  }

  private baseCookieOptions(): {
    secure: boolean;
    sameSite: 'lax' | 'strict' | 'none';
    path: string;
    domain?: string;
  } {
    const sameSiteRaw = (process.env.COOKIE_SAME_SITE ?? 'lax').trim().toLowerCase();
    const sameSite: 'lax' | 'strict' | 'none' =
      sameSiteRaw === 'strict' || sameSiteRaw === 'none' ? sameSiteRaw : 'lax';
    const secureRaw = process.env.COOKIE_SECURE?.trim().toLowerCase();
    // Secure defaults to true in staging/production (or when SameSite=None);
    // NODE_ENV=test stays HTTP-compatible unless COOKIE_SECURE=true is set.
    const secure =
      secureRaw === 'true'
        ? true
        : secureRaw === 'false'
          ? false
          : sameSite === 'none'
            ? true
            : isProductionLike();
    const path = process.env.COOKIE_PATH?.trim() || '/';
    const domain = process.env.COOKIE_DOMAIN?.trim();
    return {
      secure,
      sameSite,
      path,
      ...(domain ? { domain } : {}),
    };
  }

  private refreshCookieOptions(remember = true): {
    httpOnly: boolean;
    secure: boolean;
    sameSite: 'lax' | 'strict' | 'none';
    path: string;
    domain?: string;
    maxAge?: number;
  } {
    return {
      httpOnly: true,
      ...this.baseCookieOptions(),
      ...(remember ? { maxAge: REMEMBER_REFRESH_TTL_MS } : {}),
    };
  }

  private accessCookieOptions(): {
    httpOnly: boolean;
    secure: boolean;
    sameSite: 'lax' | 'strict' | 'none';
    path: string;
    domain?: string;
    maxAge: number;
  } {
    return {
      httpOnly: true,
      ...this.baseCookieOptions(),
      maxAge: ACCESS_TTL_MS,
    };
  }

  private csrfCookieOptions(remember = true): {
    httpOnly: boolean;
    secure: boolean;
    sameSite: 'lax' | 'strict' | 'none';
    path: string;
    domain?: string;
    maxAge?: number;
  } {
    return {
      httpOnly: false,
      ...this.baseCookieOptions(),
      ...(remember ? { maxAge: REMEMBER_REFRESH_TTL_MS } : {}),
    };
  }

  private setAuthCookies(
    res: { cookie: (name: string, val: string, opts: Record<string, unknown>) => void },
    accessToken: string,
    refreshToken: string,
    remember: boolean,
  ): void {
    const csrfToken = crypto.randomBytes(24).toString('hex');
    res.cookie(ACCESS_COOKIE, accessToken, this.accessCookieOptions());
    res.cookie(REFRESH_COOKIE, refreshToken, this.refreshCookieOptions(remember));
    res.cookie(CSRF_COOKIE, csrfToken, this.csrfCookieOptions(remember));
  }

  async login(
    email: string,
    password: string,
    res: { cookie: (name: string, val: string, opts: Record<string, unknown>) => void },
    remember = true,
    deviceInfo: string | null = null,
  ): Promise<{ accessToken: string }> {
    const identity = await this.lookupIdentity(email);
    // No oracle: wrong email and wrong password both yield INVALID_CREDENTIALS.
    const valid = identity
      ? await argon2.verify(identity.password_hash, password).catch(() => false)
      : false;
    if (!identity || !valid || identity.status !== 'ACTIVE') {
      throw error('INVALID_CREDENTIALS', 'Invalid email or password', HttpStatus.UNAUTHORIZED);
    }
    const created = await this.prisma.withIdentity(identity.id, (tx) =>
      this.createRefreshToken(tx, identity.id, remember, deviceInfo),
    );
    const { token: accessToken, issuedAtMs } = this.signAccess(
      { id: identity.id, role: identity.role },
      created.id,
    );
    await this.sessions.registerSession({
      sid: created.id,
      userId: identity.id,
      role: identity.role,
      authenticatedAt: new Date(issuedAtMs).toISOString(),
      expiresAt: new Date(issuedAtMs + ACCESS_TTL_MS).toISOString(),
    });
    this.setAuthCookies(res, accessToken, created.raw, remember);
    return { accessToken };
  }

  /**
   * Rotate a refresh token. Reuse of a spent/revoked token revokes the whole
   * chain + 401 REFRESH_REUSED; a merely EXPIRED (or unknown) token is a
   * plain 401 INVALID_CREDENTIALS with no chain revocation — expiry is normal
   * lifecycle, not compromise.
   */
  async refresh(
    rawToken: string | undefined,
    res: {
      cookie: (name: string, val: string, opts: Record<string, unknown>) => void;
      clearCookie: (name: string, opts: Record<string, unknown>) => void;
    },
    deviceInfo: string | null = null,
  ): Promise<{ accessToken: string }> {
    if (!rawToken) {
      throw error('INVALID_CREDENTIALS', 'Missing refresh token', HttpStatus.UNAUTHORIZED);
    }
    const row = await this.lookupRefresh(this.hashToken(rawToken));
    if (!row) {
      throw error('INVALID_CREDENTIALS', 'Refresh token invalid', HttpStatus.UNAUTHORIZED);
    }
    const expired = (this.asTime(row.expires_at) ?? 0) < Date.now();
    const reused = !!(row.revoked_at || row.replaced_by_id);
    if (expired || reused) {
      // Revoke the chain only on genuine reuse (revoked/replaced token
      // presented again = possible theft); expiry alone revokes nothing.
      if (reused) {
        await this.prisma.withIdentity(row.user_id, (tx) => this.revokeChain(tx, row.user_id));
        await this.sessions.revokeUserSessionsBefore(row.user_id, Date.now());
      }
      throw error(
        reused ? 'REFRESH_REUSED' : 'INVALID_CREDENTIALS',
        reused ? 'Refresh token reused' : 'Refresh token expired',
        HttpStatus.UNAUTHORIZED,
      );
    }
    try {
      const effectiveDevice = deviceInfo ?? row.device_info ?? null;
      const result = await this.prisma.withIdentity(row.user_id, async (tx) => {
        // Rotation: issue the replacement first, then retire the old token
        // linked to it — reuse of the old token is detectable via replaced_by_id.
        const nextCreated = await this.createRefreshToken(
          tx,
          row.user_id,
          row.remember,
          effectiveDevice,
        );
        // CAS claim: two tabs refreshing the same cookie both pass the read
        // above, so the rotation re-asserts the row is still unspent. The
        // loser's fresh token rolls back with its transaction.
        const now = new Date();
        const claimed = await tx.refreshToken.updateMany({
          where: { id: row.id, revokedAt: null, replacedById: null },
          data: { revokedAt: now, lastUsedAt: now, replacedById: nextCreated.id },
        });
        if (claimed.count === 0) throw ROTATION_CONFLICT;
        const identity = await tx.user.findUniqueOrThrow({
          where: { id: row.user_id },
          select: { role: true, status: true },
        });
        if (identity.status !== 'ACTIVE') {
          throw error('INVALID_CREDENTIALS', 'Account is not active', HttpStatus.UNAUTHORIZED);
        }
        const { token: accessToken, issuedAtMs } = this.signAccess(
          { id: row.user_id, role: identity.role },
          nextCreated.id,
        );
        return {
          sid: nextCreated.id,
          rawNext: nextCreated.raw,
          role: identity.role,
          accessToken,
          issuedAtMs,
        };
      });
      await this.sessions.registerSession({
        sid: result.sid,
        userId: row.user_id,
        role: result.role,
        authenticatedAt: new Date(result.issuedAtMs).toISOString(),
        expiresAt: new Date(result.issuedAtMs + ACCESS_TTL_MS).toISOString(),
      });
      this.setAuthCookies(res, result.accessToken, result.rawNext, row.remember);
      return { accessToken: result.accessToken };
    } catch (err) {
      if (err === ROTATION_CONFLICT) {
        // Lost a concurrent rotation race (double tab), which is NOT theft:
        // the winner keeps its session, so the chain is left intact here.
        // Presenting an already-spent token later still hits the reuse path
        // above and revokes the chain.
        throw error('REFRESH_REUSED', 'Refresh token reused', HttpStatus.UNAUTHORIZED);
      }
      throw err;
    }
  }

  clearAuthCookies(res: { clearCookie: (name: string, opts: Record<string, unknown>) => void }): void {
    const base = this.baseCookieOptions();
    res.clearCookie(ACCESS_COOKIE, { httpOnly: true, ...base });
    res.clearCookie(REFRESH_COOKIE, { httpOnly: true, ...base });
    res.clearCookie(CSRF_COOKIE, { httpOnly: false, ...base });
  }

  clearRefreshCookie(res: { clearCookie: (name: string, opts: Record<string, unknown>) => void }): void {
    this.clearAuthCookies(res);
  }

  async logout(
    rawToken: string | undefined,
    res: { clearCookie: (name: string, opts: Record<string, unknown>) => void },
    accessToken?: string,
  ): Promise<void> {
    // Idempotent: always 200, even with no cookie.
    if (rawToken) {
      const row = await this.lookupRefresh(this.hashToken(rawToken));
      if (row) {
        if (!row.revoked_at) {
          await this.prisma.withIdentity(row.user_id, (tx) =>
            tx.refreshToken.update({
              where: { id: row.id },
              data: { revokedAt: new Date() },
            }),
          );
        }
        await this.sessions.revokeSession(row.id);
      }
    }
    if (accessToken) {
      try {
        const decoded = jwt.verify(accessToken, this.jwtSecret, {
          algorithms: ['HS256'],
          issuer: JWT_ISSUER,
          audience: JWT_AUDIENCE,
          ignoreExpiration: true,
        }) as AccessTokenPayload;
        if (decoded?.sid) {
          await this.sessions.revokeSession(decoded.sid);
        }
      } catch {
        // Malformed access token on logout is ignored; cookies are still cleared.
      }
    }
    this.clearAuthCookies(res);
  }

  async me(viewer: RequestViewer | undefined): Promise<{
    id: string;
    email: string;
    name: string;
    role: Role;
    departmentId: string | null;
    tenantId: string;
    departmentName: string | null;
    departmentType: 'GENERAL' | 'HR' | 'SALES' | 'FINANCE' | 'ENGINEERING' | 'OPERATIONS';
    managedDepartmentIds: string[];
    permissions: string[];
    avatarUrl: string | null;
  }> {
    // Guard-attached identity is required — a missing viewer (no/invalid
    // bearer) is 401 with a coded body, never Nest's default uncoded shape.
    if (!viewer?.id) throw codedUnauthorized('UNAUTHORIZED', 'Missing or invalid access token');
    const user = await this.prisma.withIdentity(viewer.id, (tx) =>
      tx.user.findUnique({
        where: { id: viewer.id },
        select: {
          id: true,
          email: true,
          name: true,
          avatarUrl: true,
          role: true,
          departmentId: true,
          tenantId: true,
          department: { select: { name: true, type: true } },
          managedDepartments: { select: { id: true } },
        },
      }),
    );
    if (!user) throw codedUnauthorized('UNAUTHORIZED', 'User not found');
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      departmentId: user.departmentId,
      tenantId: user.tenantId ?? 'qsystem-default',
      departmentName: user.department?.name ?? null,
      departmentType: user.department?.type ?? 'GENERAL',
      managedDepartmentIds: user.managedDepartments.map((d) => d.id),
      permissions: listRolePermissions(user.role),
      avatarUrl: user.avatarUrl ?? null,
    };
  }

  async updateProfile(
    viewer: RequestViewer | undefined,
    name: string,
  ): Promise<{ name: string }> {
    if (!viewer?.id) throw codedUnauthorized('UNAUTHORIZED', 'Missing or invalid access token');
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (!trimmed || trimmed.length > 120) {
      throw error(
        'INVALID_INPUT',
        'Name must be between 1 and 120 characters',
        HttpStatus.BAD_REQUEST,
      );
    }
    const viewerId = viewer.id;
    const result = await this.prisma.withIdentity(viewerId, async (tx) => {
      const updated = await tx.user.update({
        where: { id: viewerId },
        data: { name: trimmed },
        select: { name: true },
      });
      return { name: updated.name };
    });
    this.ssoHrmSync?.pushUserEventAsync(viewerId, 'USER_UPDATED');
    return result;
  }

  async updateAvatar(
    viewer: RequestViewer | undefined,
    avatarUrl: string | null,
  ): Promise<{ avatarUrl: string | null }> {
    if (!viewer?.id) throw codedUnauthorized('UNAUTHORIZED', 'Missing or invalid access token');
    if (avatarUrl !== null) {
      if (
        typeof avatarUrl !== 'string' ||
        avatarUrl.length > MAX_AVATAR_URL_CHARS ||
        !AVATAR_DATA_URL_RE.test(avatarUrl)
      ) {
        throw error(
          'INVALID_AVATAR',
          'Avatar must be a valid PNG, JPG, WebP, or GIF base64 image under 250 KB',
          HttpStatus.BAD_REQUEST,
        );
      }
    }
    const viewerId = viewer.id;
    return this.prisma.withIdentity(viewerId, async (tx) => {
      const updated = await tx.user.update({
        where: { id: viewerId },
        data: { avatarUrl },
        select: { avatarUrl: true },
      });
      return { avatarUrl: updated.avatarUrl ?? null };
    });
  }

  async changePassword(
    viewer: RequestViewer | undefined,
    oldPassword: string,
    newPassword: string,
  ): Promise<void> {
    if (!viewer?.id) throw codedUnauthorized('UNAUTHORIZED', 'Missing or invalid access token');
    const viewerId: string = viewer.id;
    await this.prisma.withIdentity(viewerId, async (tx) => {
      const identity = await tx.user.findUnique({
        where: { id: viewerId },
        select: { passwordHash: true },
      });
      if (!identity) throw codedUnauthorized('UNAUTHORIZED', 'User not found');
      const ok = await argon2.verify(identity.passwordHash, oldPassword).catch(() => false);
      if (!ok) {
        throw error('WRONG_PASSWORD', 'Old password is incorrect', HttpStatus.BAD_REQUEST);
      }
      await tx.user.update({
        where: { id: viewerId },
        data: { passwordHash: await argon2.hash(newPassword) },
      });
      // Password change revokes every live session (DB + instant Redis watermark).
      await this.revokeChain(tx, viewerId);
    });
    await this.sessions.revokeUserSessionsBefore(viewerId, Date.now());
  }

  async listSessions(viewer: RequestViewer | undefined, currentToken?: string) {
    if (!viewer?.id) throw codedUnauthorized();
    const currentId = currentToken ? (await this.lookupRefresh(this.hashToken(currentToken)))?.id : undefined;
    return this.prisma.withIdentity(viewer.id, (tx) =>
      tx.refreshToken.findMany({
        where: { userId: viewer.id, revokedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          createdAt: true,
          expiresAt: true,
          remember: true,
          deviceInfo: true,
          lastUsedAt: true,
        },
      }).then((rows) => rows.map((row) => ({ ...row, current: row.id === currentId }))),
    );
  }

  async revokeSession(viewer: RequestViewer | undefined, sessionId: string): Promise<void> {
    if (!viewer?.id) throw codedUnauthorized();
    await this.prisma.withIdentity(viewer.id, async (tx) => {
      const result = await tx.refreshToken.updateMany({
        where: { id: sessionId, userId: viewer.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (result.count === 0) throw error('NOT_FOUND', 'Session not found', HttpStatus.NOT_FOUND);
    });
    await this.sessions.revokeSession(sessionId);
  }

  async completeSsoLogin(
    profile: { email: string; name?: string; avatarUrl?: string | null },
    res: { cookie: (name: string, val: string, opts: Record<string, unknown>) => void },
    remember = true,
    deviceInfo: string | null = null,
  ): Promise<{ accessToken: string; userId: string; role: RequestViewer['role'] }> {
    const email = profile.email.trim().toLowerCase();
    if (!email) {
      throw error('SSO_EMAIL_MISSING', 'SSO identity is missing email', HttpStatus.UNAUTHORIZED);
    }

    let identity = await this.lookupIdentity(email);
    if (!identity) {
      if (process.env.SSO_JIT_PROVISIONING === 'false') {
        throw error(
          'SSO_USER_NOT_PROVISIONED',
          'Account does not exist in QSystem and JIT provisioning is disabled',
          HttpStatus.FORBIDDEN,
        );
      }
      const randomPasswordHash = await argon2.hash(crypto.randomBytes(32).toString('hex'), {
        type: argon2.argon2id,
      });
      const createdUser = await this.prisma.user.create({
        data: {
          email,
          name: profile.name?.trim() || email.split('@')[0] || 'Nhân viên mới',
          avatarUrl: profile.avatarUrl ?? null,
          passwordHash: randomPasswordHash,
          role: 'EMPLOYEE',
          status: 'ACTIVE',
        },
        select: { id: true, role: true, status: true, passwordHash: true, departmentId: true },
      });
      identity = {
        id: createdUser.id,
        role: createdUser.role as RequestViewer['role'],
        status: createdUser.status,
        password_hash: createdUser.passwordHash,
        department_id: createdUser.departmentId,
      };
    }

    const resolved = identity;
    if (resolved.status !== 'ACTIVE') {
      throw error('ACCOUNT_SUSPENDED', 'Account is suspended or inactive', HttpStatus.UNAUTHORIZED);
    }

    const created = await this.prisma.withIdentity(resolved.id, (tx) =>
      this.createRefreshToken(tx, resolved.id, remember, deviceInfo),
    );
    const { token: accessToken, issuedAtMs } = this.signAccess(
      { id: resolved.id, role: resolved.role },
      created.id,
    );
    await this.sessions.registerSession({
      sid: created.id,
      userId: resolved.id,
      role: resolved.role,
      authenticatedAt: new Date(issuedAtMs).toISOString(),
      expiresAt: new Date(issuedAtMs + ACCESS_TTL_MS).toISOString(),
    });
    this.setAuthCookies(res, accessToken, created.raw, remember);
    return {
      accessToken,
      userId: resolved.id,
      role: resolved.role,
    };
  }

  async revokeSessionsByEmail(email: string): Promise<boolean> {
    const normalized = email.trim().toLowerCase();
    if (!normalized) return false;
    const identity = await this.lookupIdentity(normalized);
    if (!identity) return false;
    await this.prisma.withIdentity(identity.id, (tx) => this.revokeChain(tx, identity.id));
    await this.sessions.revokeUserSessionsBefore(identity.id, Date.now());
    return true;
  }

  async tryConsumeLogoutJti(jti: string, ttlSeconds = 600): Promise<boolean> {
    return this.sessions.tryConsumeLogoutJti(jti, ttlSeconds);
  }

  private assertSsoLinkActive(link: {
    ssoDisabled?: boolean;
    tenantDisabled?: boolean;
    appDetached?: boolean;
  }): void {
    if (link.tenantDisabled) {
      throw error(
        'SSO_TENANT_DISABLED',
        'SSO tenant is disabled in QSystem',
        HttpStatus.FORBIDDEN,
      );
    }
    if (link.appDetached) {
      throw error(
        'SSO_APP_DETACHED',
        'QSystem application has been detached from SSO',
        HttpStatus.FORBIDDEN,
      );
    }
    if (link.ssoDisabled) {
      throw error(
        'SSO_USER_DISABLED',
        'SSO account is disabled or inactive in QSystem',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  /**
   * Enterprise SSO Proposal v2.3 identity login keyed on immutable `(issuer, subject)`.
   * Never auto-grants default business roles or creates active users outside RLS.
   */
  async completeSsoLoginByIdentity(
    input: SsoIdentityLoginInput,
    res: { cookie: (name: string, val: string, opts: Record<string, unknown>) => void },
    remember = true,
    deviceInfo: string | null = null,
  ): Promise<{ accessToken: string; userId: string; role: RequestViewer['role'] }> {
    const issuer = input.issuer?.trim().replace(/\/+$/, '');
    const subject = input.subject?.trim();
    if (!issuer || !subject) {
      throw codedUnauthorized('SSO_IDENTITY_MISSING', 'SSO identity is missing issuer or subject');
    }
    const tenantSlug = input.tenantSlug?.trim() || getSsoTenantSlug();

    let resolved: { id: string; role: RequestViewer['role'] };

    const existingLink = await this.prisma.ssoIdentityLink.findUnique({
      where: { issuer_subject: { issuer, subject } },
    });

    if (existingLink) {
      this.assertSsoLinkActive(existingLink);
      const linkedUser = await this.prisma.withIdentity(existingLink.userId, (tx) =>
        tx.user.findUnique({
          where: { id: existingLink.userId },
          select: { id: true, role: true, status: true },
        }),
      );
      if (!linkedUser) {
        throw error(
          'SSO_USER_NOT_GRANTED',
          'Linked QSystem user does not exist',
          HttpStatus.FORBIDDEN,
        );
      }
      if (linkedUser.status !== 'ACTIVE') {
        throw error(
          'SSO_USER_DISABLED',
          'SSO account is disabled or inactive in QSystem',
          HttpStatus.FORBIDDEN,
        );
      }
      resolved = {
        id: linkedUser.id,
        role: linkedUser.role as RequestViewer['role'],
      };
    } else {
      if (input.emailVerified !== true) {
        throw error(
          'SSO_EMAIL_UNVERIFIED',
          'SSO email must be explicitly verified before initial account linking',
          HttpStatus.FORBIDDEN,
        );
      }
      const normalizedEmail = input.email?.trim().toLowerCase();
      const preProvisioned = normalizedEmail ? await this.lookupIdentity(normalizedEmail) : null;

      if (preProvisioned) {
        if (preProvisioned.status !== 'ACTIVE') {
          throw error(
            'SSO_USER_DISABLED',
            'Account is disabled or inactive in QSystem',
            HttpStatus.FORBIDDEN,
          );
        }
        await this.prisma.ssoIdentityLink.create({
          data: {
            issuer,
            subject,
            userId: preProvisioned.id,
            tenantSlug,
            lastEventVersion: 0n,
            ssoDisabled: false,
            tenantDisabled: false,
            appDetached: false,
          },
        });
        resolved = {
          id: preProvisioned.id,
          role: preProvisioned.role,
        };
      } else {
        // Proposal v2.3: never auto-grant default business roles or create ACTIVE users via JIT login.
        throw error(
          'SSO_USER_NOT_GRANTED',
          'User has not been granted access to QSystem',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const created = await this.prisma.withIdentity(resolved.id, (tx) =>
      this.createRefreshToken(tx, resolved.id, remember, deviceInfo),
    );
    const { token: accessToken, issuedAtMs } = this.signAccess(
      { id: resolved.id, role: resolved.role },
      created.id,
    );
    await this.sessions.registerSession({
      sid: created.id,
      userId: resolved.id,
      role: resolved.role,
      authenticatedAt: new Date(issuedAtMs).toISOString(),
      expiresAt: new Date(issuedAtMs + ACCESS_TTL_MS).toISOString(),
      ...(input.ssoSid?.trim() ? { ssoSid: input.ssoSid.trim() } : {}),
    });
    this.setAuthCookies(res, accessToken, created.raw, remember);
    return {
      accessToken,
      userId: resolved.id,
      role: resolved.role,
    };
  }

  /**
   * Revoke QSystem sessions by `(issuer, subject)` and/or Keycloak `sid`.
   * Strictly preserves user business roles/permissions (Proposal v2.3 H19).
   */
  async revokeSessionsBySsoIdentity(
    issuer: string,
    subject?: string,
    sid?: string,
  ): Promise<{ revoked: boolean; userId?: string }> {
    let revoked = false;
    let userId: string | undefined;

    const trimmedSid = sid?.trim();
    if (trimmedSid) {
      await this.sessions.revokeSsoSid(trimmedSid);
      revoked = true;
    }

    const normIssuer = issuer?.trim().replace(/\/+$/, '');
    const normSubject = subject?.trim();
    if (normIssuer && normSubject) {
      const link = await this.prisma.ssoIdentityLink.findUnique({
        where: { issuer_subject: { issuer: normIssuer, subject: normSubject } },
        select: { userId: true },
      });
      if (link) {
        userId = link.userId;
        await this.prisma.withIdentity(link.userId, (tx) => this.revokeChain(tx, link.userId));
        await this.sessions.revokeUserSessionsBefore(link.userId, Date.now());
        revoked = true;
      }
    }

    return { revoked, userId };
  }

  private async setTxUserContext(tx: TxClient, userId: string): Promise<void> {
    if (typeof (tx as unknown as { $executeRaw?: unknown }).$executeRaw !== 'function') {
      return;
    }
    let tenantId: string | null = null;
    if (typeof (tx as unknown as { $queryRaw?: unknown }).$queryRaw === 'function') {
      const rows = await tx.$queryRaw<Array<{ tenant_id: string | null }>>`
        SELECT tenant_id FROM auth_user_tenant_lookup(${userId})
      `;
      tenantId = rows?.[0]?.tenant_id ?? null;
    }
    if (tenantId) {
      await tx.$executeRaw(
        Prisma.sql`SELECT set_config('app.current_user_id', ${userId}, true), set_config('app.current_tenant_id', ${tenantId}, true)`,
      );
      return;
    }
    await tx.$executeRaw(
      Prisma.sql`SELECT set_config('app.current_user_id', ${userId}, true)`,
    );
    const identity = await tx.user.findUnique({
      where: { id: userId },
      select: { tenantId: true },
    });
    await tx.$executeRaw(
      Prisma.sql`SELECT set_config('app.current_tenant_id', ${identity?.tenantId ?? DEFAULT_TENANT_ID}, true)`,
    );
  }

  private isAppDetachedForQSystem(event: SsoLifecycleEvent): boolean {
    const payload = event.payload ?? {};
    const readLower = (val: unknown): string | undefined =>
      typeof val === 'string' && val.trim().length > 0 ? val.trim().toLowerCase() : undefined;

    const targetAppId = readLower(payload.applicationId);
    const targetClientId = readLower(payload.clientId);
    const targetAppCode = readLower(payload.appCode);
    const targetSubject = readLower(event.subject);

    // If no target app identifier was supplied at all, fail safe and apply to this app.
    if (!targetAppId && !targetClientId && !targetAppCode && !targetSubject) {
      return true;
    }

    const configuredAppId = readLower(process.env.SSO_APP_ID);
    const configuredClientId = readLower(process.env.OIDC_CLIENT_ID);
    const configuredAppCode = readLower(process.env.SSO_APP_CODE) ?? 'qsystem';

    const localIds = new Set<string>(
      [configuredAppId, configuredClientId, configuredAppCode].filter(
        (v): v is string => Boolean(v),
      ),
    );

    if (targetAppId && configuredAppId && targetAppId === configuredAppId) return true;
    if (targetClientId && configuredClientId && targetClientId === configuredClientId) return true;
    if (targetAppCode && targetAppCode === configuredAppCode) return true;
    if (targetSubject && localIds.has(targetSubject)) return true;

    return false;
  }

  /**
   * Apply a RabbitMQ SSO lifecycle event atomically with idempotency (`sso_processed_events`)
   * and monotonic `eventVersion` ordering (`sso_identity_links.last_event_version`).
   */
  async applySsoLifecycleEvent(event: SsoLifecycleEvent): Promise<SsoLifecycleApplyResult> {
    const eventId = event.eventId?.trim();
    if (!eventId) {
      throw error('INVALID_LIFECYCLE_EVENT', 'Lifecycle event missing eventId', HttpStatus.BAD_REQUEST);
    }
    const version = BigInt(event.eventVersion ?? 0);
    const normIssuer = event.issuer?.trim().replace(/\/+$/, '') || undefined;
    const normSubject = event.subject?.trim() || undefined;
    const tenantSlug = event.tenantSlug?.trim() || getSsoTenantSlug();
    const payload = event.payload ?? {};

    const usersToRevoke = new Set<string>();
    const sidsToRevoke = new Set<string>();
    let creatingProcessedEvent = false;

    let outcome: SsoLifecycleApplyResult;
    try {
      outcome = await this.prisma.$transaction(async (tx) => {
        const alreadyProcessed = await tx.ssoProcessedEvent.findUnique({
          where: { eventId },
        });
        if (alreadyProcessed) {
          return 'IGNORED_DUPLICATE' as const;
        }

        const subjectScoped = new Set([
          'USER_CREATED',
          'USER_UPDATED',
          'USER_DISABLED',
          'USER_ENABLED',
          'SESSION_REVOKED',
        ]);

        if (subjectScoped.has(event.eventType)) {
          const link =
            normIssuer && normSubject
              ? await tx.ssoIdentityLink.findUnique({
                  where: { issuer_subject: { issuer: normIssuer, subject: normSubject } },
                })
              : null;

          if (link && version <= link.lastEventVersion) {
            creatingProcessedEvent = true;
            await tx.ssoProcessedEvent.create({
              data: {
                eventId,
                issuer: normIssuer ?? null,
                subject: normSubject ?? null,
                eventVersion: version,
              },
            });
            creatingProcessedEvent = false;
            return 'IGNORED_STALE' as const;
          }

          if (event.eventType === 'USER_CREATED') {
            if (link) {
              await tx.ssoIdentityLink.update({
                where: { id: link.id },
                data: { lastEventVersion: version },
              });
            } else if (normIssuer && normSubject && typeof payload.email === 'string' && payload.email.trim()) {
              const normalizedEmail = payload.email.trim().toLowerCase();
              let existingUser: LookupRow | null = null;
              if (typeof (tx as unknown as { $queryRaw?: unknown }).$queryRaw === 'function') {
                const rows = await tx.$queryRaw<LookupRow[]>`
                  SELECT id, password_hash, role, department_id, status
                  FROM auth_user_lookup(${normalizedEmail})
                `;
                existingUser = rows?.[0] ?? null;
              } else {
                existingUser = await this.lookupIdentity(normalizedEmail);
              }
              if (existingUser) {
                await tx.ssoIdentityLink.create({
                  data: {
                    issuer: normIssuer,
                    subject: normSubject,
                    userId: existingUser.id,
                    tenantSlug,
                    lastEventVersion: version,
                    ssoDisabled: existingUser.status !== 'ACTIVE',
                    tenantDisabled: false,
                    appDetached: false,
                  },
                });
              }
            }
          } else if (event.eventType === 'USER_UPDATED') {
            if (link) {
              const nextEmail =
                typeof payload.email === 'string' && payload.email.trim().length > 0
                  ? payload.email.trim().toLowerCase()
                  : undefined;
              const nextNameRaw =
                typeof payload.fullName === 'string'
                  ? payload.fullName
                  : typeof payload.name === 'string'
                    ? payload.name
                    : undefined;
              const nextName =
                nextNameRaw && nextNameRaw.trim().length > 0 ? nextNameRaw.trim() : undefined;

              if (nextEmail || nextName) {
                await this.setTxUserContext(tx, link.userId);
                await tx.user.update({
                  where: { id: link.userId },
                  data: {
                    ...(nextEmail ? { email: nextEmail } : {}),
                    ...(nextName ? { name: nextName } : {}),
                  },
                });
              }
              await tx.ssoIdentityLink.update({
                where: { id: link.id },
                data: { lastEventVersion: version },
              });
            }
          } else if (event.eventType === 'USER_DISABLED') {
            if (typeof payload.sid === 'string' && payload.sid.trim()) {
              sidsToRevoke.add(payload.sid.trim());
            }
            if (link) {
              await tx.ssoIdentityLink.update({
                where: { id: link.id },
                data: { ssoDisabled: true, lastEventVersion: version },
              });
              await this.setTxUserContext(tx, link.userId);
              await this.revokeChain(tx, link.userId);
              usersToRevoke.add(link.userId);
            }
          } else if (event.eventType === 'USER_ENABLED') {
            if (link) {
              // Strictly clears ssoDisabled only — NEVER clears tenantDisabled/appDetached and NEVER elevates User.role
              await tx.ssoIdentityLink.update({
                where: { id: link.id },
                data: { ssoDisabled: false, lastEventVersion: version },
              });
            }
          } else if (event.eventType === 'SESSION_REVOKED') {
            if (typeof payload.sid === 'string' && payload.sid.trim()) {
              sidsToRevoke.add(payload.sid.trim());
            }
            if (link) {
              await tx.ssoIdentityLink.update({
                where: { id: link.id },
                data: { lastEventVersion: version },
              });
              await this.setTxUserContext(tx, link.userId);
              await this.revokeChain(tx, link.userId);
              usersToRevoke.add(link.userId);
            }
          }
        } else if (
          event.eventType === 'TENANT_DISABLED' ||
          event.eventType === 'TENANT_SUSPENDED' ||
          event.eventType === 'TENANT_DELETED'
        ) {
          const affectedLinks = await tx.ssoIdentityLink.findMany({
            where: { tenantSlug },
            select: { userId: true },
          });
          await tx.ssoIdentityLink.updateMany({
            where: { tenantSlug },
            data: { tenantDisabled: true },
          });
          const uniqueUserIds = Array.from(new Set(affectedLinks.map((l) => l.userId)));
          for (const uid of uniqueUserIds) {
            await this.setTxUserContext(tx, uid);
            await this.revokeChain(tx, uid);
            usersToRevoke.add(uid);
          }
        } else if (
          event.eventType === 'TENANT_ENABLED' ||
          event.eventType === 'TENANT_ACTIVATED'
        ) {
          await tx.ssoIdentityLink.updateMany({
            where: { tenantSlug },
            data: { tenantDisabled: false },
          });
        } else if (event.eventType === 'APP_DETACHED' && this.isAppDetachedForQSystem(event)) {
          const affectedLinks = await tx.ssoIdentityLink.findMany({
            where: { tenantSlug },
            select: { userId: true },
          });
          await tx.ssoIdentityLink.updateMany({
            where: { tenantSlug },
            data: { appDetached: true },
          });
          const uniqueUserIds = Array.from(new Set(affectedLinks.map((l) => l.userId)));
          for (const uid of uniqueUserIds) {
            await this.setTxUserContext(tx, uid);
            await this.revokeChain(tx, uid);
            usersToRevoke.add(uid);
          }
        }

        creatingProcessedEvent = true;
        await tx.ssoProcessedEvent.create({
          data: {
            eventId,
            issuer: normIssuer ?? null,
            subject: normSubject ?? null,
            eventVersion: version,
          },
        });
        creatingProcessedEvent = false;

        return 'PROCESSED' as const;
      });
    } catch (err) {
      if (creatingProcessedEvent && (err as { code?: string } | null)?.code === 'P2002') {
        return 'IGNORED_DUPLICATE';
      }
      throw err;
    }

    if (outcome === 'PROCESSED') {
      const now = Date.now();
      for (const sid of sidsToRevoke) {
        await this.sessions.revokeSsoSid(sid);
      }
      for (const uid of usersToRevoke) {
        await this.sessions.revokeUserSessionsBefore(uid, now);
      }
    }

    return outcome;
  }

  /**
   * Offline RS256 Bearer Access Token verification (Proposal v2.3 H13, H15, H21).
   * Zero network calls to SSO introspection or UserInfo on API requests.
   */
  async verifyExternalSsoBearer(
    bearerToken: string,
    ssoClientOverride?: QSystemSsoClient,
  ): Promise<{ userId: string; role: string; issuer: string; subject: string; email: string }> {
    const token = bearerToken?.trim();
    if (!token) {
      throw codedUnauthorized('UNAUTHORIZED', 'Missing Authorization Bearer token');
    }
    const client = ssoClientOverride ?? getSsoClientFromEnv();
    if (!client) {
      throw error('SSO_NOT_CONFIGURED', 'OIDC SSO is not configured on this server', HttpStatus.SERVICE_UNAVAILABLE);
    }

    const expectedAudience = process.env.OIDC_CLIENT_ID?.trim() || undefined;
    let claims;
    try {
      claims = await client.verifyAccessToken(token, { expectedAudience });
    } catch (err) {
      if (err instanceof SsoClientError) {
        throw codedUnauthorized(err.code, err.message);
      }
      throw codedUnauthorized('INVALID_TOKEN', 'Invalid external SSO access token');
    }

    if (claims.sid && (await this.sessions.isSsoSidRevoked(claims.sid))) {
      throw codedUnauthorized('SESSION_REVOKED', 'SSO session has been revoked');
    }

    const issuer = claims.iss?.trim().replace(/\/+$/, '');
    const subject = claims.sub?.trim();
    if (!issuer || !subject) {
      throw codedUnauthorized('INVALID_TOKEN', 'Access token missing iss or sub claim');
    }

    const link = await this.prisma.ssoIdentityLink.findUnique({
      where: { issuer_subject: { issuer, subject } },
    });

    if (!link) {
      throw error(
        'SSO_USER_NOT_GRANTED',
        'User has not been granted access to QSystem',
        HttpStatus.FORBIDDEN,
      );
    }

    this.assertSsoLinkActive(link);

    const linkedUser = await this.prisma.withIdentity(link.userId, (tx) =>
      tx.user.findUnique({
        where: { id: link.userId },
        select: { id: true, email: true, role: true, status: true },
      }),
    );

    if (!linkedUser) {
      throw error(
        'SSO_USER_NOT_GRANTED',
        'User has not been granted access to QSystem',
        HttpStatus.FORBIDDEN,
      );
    }

    if (linkedUser.status !== 'ACTIVE') {
      throw error(
        'SSO_USER_DISABLED',
        'SSO user is disabled or inactive in QSystem',
        HttpStatus.FORBIDDEN,
      );
    }

    const issuedAtMs = typeof claims.iat === 'number' ? claims.iat * 1000 : undefined;
    if (await this.sessions.isSessionRevoked(claims.sid, linkedUser.id, issuedAtMs)) {
      throw codedUnauthorized('SESSION_REVOKED', 'Session has been revoked');
    }

    return {
      userId: linkedUser.id,
      role: linkedUser.role,
      issuer,
      subject,
      email: linkedUser.email,
    };
  }

  private verifyAccessPayload(token: string): AccessTokenPayload {
    try {
      const payload = jwt.verify(token, this.jwtSecret, {
        algorithms: ['HS256'],
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      }) as AccessTokenPayload;
      if (!payload?.sub || !payload?.role) throw new Error('bad payload');
      return payload;
    } catch {
      throw codedUnauthorized('INVALID_CREDENTIALS', 'Invalid or expired access token');
    }
  }

  verifyAccess(token: string): RequestViewer {
    const payload = this.verifyAccessPayload(token);
    return { id: payload.sub, role: payload.role };
  }

  async verifyAccessAsync(token: string): Promise<RequestViewer> {
    const payload = this.verifyAccessPayload(token);
    const revoked = await this.sessions.isSessionRevoked(
      payload.sid,
      payload.sub,
      payload.iatMs,
    );
    if (revoked) {
      throw codedUnauthorized('SESSION_REVOKED', 'Session has been revoked');
    }
    return { id: payload.sub, role: payload.role };
  }

  private async revokeChain(tx: TxClient, userId: string): Promise<void> {
    await tx.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
