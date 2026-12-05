import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as argon2 from 'argon2';
import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import {
  ACCESS_COOKIE,
  assertCookieWriteCsrf,
  CSRF_COOKIE,
  extractDeviceInfo,
  IamService,
  JwtAuthGuard,
  parseCookieHeader,
  REFRESH_COOKIE,
  SessionStoreService,
} from '../src/iam';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;

function createMockRes() {
  const cookies = new Map<string, { value: string; opts: Record<string, unknown> }>();
  const cleared: string[] = [];
  return {
    cookies,
    cleared,
    cookie(name: string, val: string, opts: Record<string, unknown>) {
      cookies.set(name, { value: val, opts });
    },
    clearCookie(name: string) {
      cleared.push(name);
      cookies.delete(name);
    },
  };
}

describe('Approach A+ Zero-JS-Token Auth (httpOnly Access Cookie + Redis Session + CSRF + 30d Remember)', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    process.env.TEST_JWT_SECRET = 'approach-a-plus-unit-secret-key';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('sets 30-day persistent refresh cookie + DB expiry when remember=true, and 12h session cookie when remember=false', async () => {
    const passwordHash = await argon2.hash('StrongPass123!');
    const createdRows: Array<Record<string, unknown>> = [];
    const prisma = {
      lookupIdentity: vi.fn(async () => [
        { id: 'user-1', password_hash: passwordHash, role: 'MANAGER', department_id: 'd-1', status: 'ACTIVE' },
      ]),
      withIdentity: vi.fn(async (_uid: string, fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          refreshToken: {
            create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
              const id = `sid-${createdRows.length + 1}`;
              createdRows.push({ id, ...data });
              return { id };
            }),
          },
        }),
      ),
    } as never;

    const sessions = new SessionStoreService();
    const iam = new IamService(prisma, sessions);

    // 1) remember = true -> 30 days in both DB & cookie maxAge + httpOnly access_token + CSRF cookie
    const resRemember = createMockRes();
    const out1 = await iam.login('mgr@qsystem.vn', 'StrongPass123!', resRemember, true, 'Chrome/131 Windows');
    expect(out1.accessToken).toEqual(expect.any(String));
    expect(resRemember.cookies.get(ACCESS_COOKIE)?.opts).toMatchObject({ httpOnly: true });
    expect(resRemember.cookies.get(REFRESH_COOKIE)?.opts).toMatchObject({
      httpOnly: true,
      maxAge: THIRTY_DAYS_MS,
    });
    expect(resRemember.cookies.get(CSRF_COOKIE)?.opts).toMatchObject({
      httpOnly: false,
      maxAge: THIRTY_DAYS_MS,
    });
    const dbRememberExpiry = (createdRows[0].expiresAt as Date).getTime() - Date.now();
    expect(dbRememberExpiry).toBeGreaterThan(THIRTY_DAYS_MS - 10_000);
    expect(createdRows[0].deviceInfo).toBe('Chrome/131 Windows');
    expect(createdRows[0].lastUsedAt).toBeInstanceOf(Date);

    // 2) remember = false -> 12 hours in DB, session cookie (no maxAge)
    const resSession = createMockRes();
    await iam.login('mgr@qsystem.vn', 'StrongPass123!', resSession, false, 'Safari/18 macOS');
    expect(resSession.cookies.get(REFRESH_COOKIE)?.opts.maxAge).toBeUndefined();
    expect(resSession.cookies.get(CSRF_COOKIE)?.opts.maxAge).toBeUndefined();
    const dbSessionExpiry = (createdRows[1].expiresAt as Date).getTime() - Date.now();
    expect(dbSessionExpiry).toBeLessThanOrEqual(TWELVE_HOURS_MS + 5_000);
    expect(dbSessionExpiry).toBeGreaterThan(TWELVE_HOURS_MS - 10_000);
  });

  it('revokes access JWT immediately (0s delay) in SessionStoreService on logout, revokeSession, and changePassword', async () => {
    const passwordHash = await argon2.hash('StrongPass123!');
    let nextSid = 0;
    const prisma = {
      lookupIdentity: vi.fn(async () => [
        { id: 'user-2', password_hash: passwordHash, role: 'EMPLOYEE', department_id: 'd-1', status: 'ACTIVE' },
      ]),
      lookupRefresh: vi.fn(async () => [
        {
          id: 'sid-1',
          user_id: 'user-2',
          expires_at: new Date(Date.now() + THIRTY_DAYS_MS),
          revoked_at: null,
          replaced_by_id: null,
          remember: true,
        },
      ]),
      withIdentity: vi.fn(async (_uid: string, fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          refreshToken: {
            create: vi.fn(async () => ({ id: `sid-${++nextSid}` })),
            update: vi.fn(async () => ({ id: 'sid-1' })),
            updateMany: vi.fn(async () => ({ count: 1 })),
          },
          user: {
            findUnique: vi.fn(async () => ({ passwordHash })),
            update: vi.fn(async () => ({ id: 'user-2' })),
          },
        }),
      ),
    } as never;

    const sessions = new SessionStoreService();
    const iam = new IamService(prisma, sessions);

    const res = createMockRes();
    const { accessToken } = await iam.login('emp@qsystem.vn', 'StrongPass123!', res, true);

    // Valid before logout
    await expect(iam.verifyAccessAsync(accessToken)).resolves.toEqual({ id: 'user-2', role: 'EMPLOYEE' });

    // Logout immediately revokes sid-1 and clears all 3 cookies
    const rawRefresh = res.cookies.get(REFRESH_COOKIE)!.value;
    await iam.logout(rawRefresh, res, accessToken);
    expect(res.cleared).toEqual(expect.arrayContaining([ACCESS_COOKIE, REFRESH_COOKIE, CSRF_COOKIE]));
    await expect(iam.verifyAccessAsync(accessToken)).rejects.toThrow(/revoked/i);

    // Remote revokeSession immediately revokes sid-2
    const resRemote = createMockRes();
    const { accessToken: tokenRemote } = await iam.login('emp@qsystem.vn', 'StrongPass123!', resRemote, true);
    await expect(iam.verifyAccessAsync(tokenRemote)).resolves.toEqual({ id: 'user-2', role: 'EMPLOYEE' });
    await iam.revokeSession({ id: 'user-2', role: 'EMPLOYEE' }, 'sid-2');
    await expect(iam.verifyAccessAsync(tokenRemote)).rejects.toThrow(/revoked/i);

    // Fresh login (sid-3) followed by changePassword revokes all live access tokens instantaneously
    const res2 = createMockRes();
    const { accessToken: token2 } = await iam.login('emp@qsystem.vn', 'StrongPass123!', res2, true);
    await expect(iam.verifyAccessAsync(token2)).resolves.toEqual({ id: 'user-2', role: 'EMPLOYEE' });
    await iam.changePassword({ id: 'user-2', role: 'EMPLOYEE' }, 'StrongPass123!', 'BrandNewPass9!');
    await expect(iam.verifyAccessAsync(token2)).rejects.toThrow(/revoked/i);
  });

  it('JwtAuthGuard authenticates httpOnly access_token cookies and enforces CSRF double-guard on writes', async () => {
    const iam = {
      verifyAccessAsync: vi.fn(async () => ({ id: 'user-3', role: 'DIRECTOR' })),
    } as unknown as IamService;
    const reflector = {
      getAllAndOverride: vi.fn(() => false),
    } as unknown as Reflector;
    const guard = new JwtAuthGuard(reflector, iam);

    const makeCtx = (req: Record<string, unknown>) =>
      ({
        getHandler: () => ({}),
        getClass: () => ({}),
        switchToHttp: () => ({ getRequest: () => req }),
      }) as unknown as ExecutionContext;

    // 1) GET with httpOnly access_token cookie succeeds without CSRF header
    const getReq: Record<string, unknown> = {
      method: 'GET',
      headers: {},
      cookies: { [ACCESS_COOKIE]: 'jwt-from-cookie' },
    };
    await expect(guard.canActivate(makeCtx(getReq))).resolves.toBe(true);
    expect(getReq.user).toEqual({ id: 'user-3', role: 'DIRECTOR' });

    // 2) POST with httpOnly access_token cookie + qsystem_csrf cookie but MISSING X-CSRF-Token -> 403 CSRF_FORBIDDEN
    const badPostReq: Record<string, unknown> = {
      method: 'POST',
      headers: { host: 'app.qsystem.vn', origin: 'https://app.qsystem.vn' },
      protocol: 'https',
      cookies: { [ACCESS_COOKIE]: 'jwt-from-cookie', [CSRF_COOKIE]: 'csrf-secret' },
    };
    await expect(guard.canActivate(makeCtx(badPostReq))).rejects.toThrow(/CSRF/i);

    // 3) POST with matching X-CSRF-Token + same-origin succeeds
    const goodPostReq: Record<string, unknown> = {
      method: 'POST',
      headers: {
        host: 'app.qsystem.vn',
        origin: 'https://app.qsystem.vn',
        'x-csrf-token': 'csrf-secret',
        'x-requested-with': 'QSystem',
      },
      protocol: 'https',
      cookies: { [ACCESS_COOKIE]: 'jwt-from-cookie', [CSRF_COOKIE]: 'csrf-secret' },
    };
    await expect(guard.canActivate(makeCtx(goodPostReq))).resolves.toBe(true);

    // 4) POST with cross-origin Origin is rejected even if CSRF token matches
    const crossOriginReq: Record<string, unknown> = {
      method: 'POST',
      headers: {
        host: 'app.qsystem.vn',
        origin: 'https://evil.example',
        'x-csrf-token': 'csrf-secret',
      },
      protocol: 'https',
      cookies: { [ACCESS_COOKIE]: 'jwt-from-cookie', [CSRF_COOKIE]: 'csrf-secret' },
    };
    await expect(guard.canActivate(makeCtx(crossOriginReq))).rejects.toThrow(/Cross-origin/i);
  });

  it('parses Socket.IO Cookie headers and sanitizes device User-Agent metadata cleanly', () => {
    const parsed = parseCookieHeader('foo=bar; access_token=abc.def.ghi; qsystem_csrf=xyz');
    expect(parsed[ACCESS_COOKIE]).toBe('abc.def.ghi');
    expect(parsed[CSRF_COOKIE]).toBe('xyz');

    expect(extractDeviceInfo({ headers: { 'user-agent': 'Mozilla/5.0\r\nEvil\tAgent' } })).toBe(
      'Mozilla/5.0 Evil Agent',
    );
    expect(() =>
      assertCookieWriteCsrf({
        method: 'GET',
        headers: {},
        cookies: {},
      } as never),
    ).not.toThrow();
  });
});
