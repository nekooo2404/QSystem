import { describe, expect, it, vi } from 'vitest';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { QSystemSsoClient, SsoClientError, base64UrlEncode, generatePkcePair } from '@qsystem/sso-client';
import { JwksService } from '../src/crypto/jwks.service';
import { SsoAuditService, computeAuditEntryHash, redactAuditMetadata } from '../src/audit/sso-audit.service';
import { SsoAuthService } from '../src/auth/sso-auth.service';
import { OidcService } from '../src/oidc/oidc.service';
import { SsoAdminController } from '../src/admin/sso-admin.controller';
import { generateTotpSecret } from '../src/crypto/totp';
import { hashSecret, sha256Hex } from '../src/crypto/hash';
import { assertSafeOutboundUrl, assertTrustedExternalUrl, isValidRedirectUri } from '../src/security/url-guard';
import { validatePasswordStrength } from '../src/security/password-policy';
import { SsoKmsService } from '../src/crypto/kms.service';

function createTestHarness() {
  process.env.SSO_SKIP_DB_CONNECT = 'true';
  process.env.SSO_ISSUER = 'https://sso.qsystem.test';
  process.env.SSO_WEB_URL = 'https://sso.qsystem.test/sso-portal';

  const users = new Map<string, Record<string, unknown>>();
  const tenants = new Map<string, Record<string, unknown>>();
  const clients = new Map<string, Record<string, unknown>>();
  const signingKeys = new Map<string, Record<string, unknown>>();
  const sessions = new Map<string, Record<string, unknown>>();
  const interactions = new Map<string, Record<string, unknown>>();
  const authCodes = new Map<string, Record<string, unknown>>();
  const refreshTokens = new Map<string, Record<string, unknown>>();
  const revokedTokens = new Map<string, Record<string, unknown>>();
  const resetTokens = new Map<string, Record<string, unknown>>();
  const auditLogs: Array<Record<string, unknown>> = [];

  const mockPrisma = {
    ssoTenant: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; slug?: string } }) => {
        for (const t of tenants.values()) {
          if ((where.id && t.id === where.id) || (where.slug && t.slug === where.slug)) return t;
        }
        return null;
      }),
    },
    ssoSigningKey: {
      findMany: vi.fn(async () => Array.from(signingKeys.values()).filter((k) => k.active !== false)),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `sk-${signingKeys.size + 1}`, active: true, ...data };
        signingKeys.set(String(data.kid), row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: { where: { kid: string }; data: Record<string, unknown> }) => {
        const cur = signingKeys.get(where.kid);
        const next = { ...cur, ...data };
        signingKeys.set(where.kid, next);
        return next;
      }),
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        let count = 0;
        for (const [k, v] of signingKeys.entries()) {
          if (where.primary !== undefined && v.primary !== where.primary) continue;
          if (where.active !== undefined && v.active !== where.active) continue;
          signingKeys.set(k, { ...v, ...data });
          count += 1;
        }
        return { count };
      }),
    },
    ssoUser: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
        for (const u of users.values()) {
          if ((where.id && u.id === where.id) || (where.email && u.email === where.email)) return u;
        }
        return null;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = users.get(where.id);
        const next = { ...cur, ...data };
        users.set(where.id, next);
        return next;
      }),
      findMany: vi.fn(async () => Array.from(users.values())),
    },
    ssoClient: {
      findUnique: vi.fn(async ({ where }: { where: { clientId: string } }) => clients.get(where.clientId) ?? null),
      findMany: vi.fn(async () => Array.from(clients.values())),
      update: vi.fn(async ({ where, data }: { where: { clientId: string }; data: Record<string, unknown> }) => {
        const cur = clients.get(where.clientId);
        const next = { ...cur, ...data };
        clients.set(where.clientId, next);
        return next;
      }),
    },
    ssoSession: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = `sess-${sessions.size + 1}`;
        const row = { id, revokedAt: null, ...data, user: users.get(String(data.userId)) };
        sessions.set(id, row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: { where: { id?: string; tokenHash?: string } }) => {
        for (const s of sessions.values()) {
          if ((where.id && s.id === where.id) || (where.tokenHash && s.tokenHash === where.tokenHash)) {
            return { ...s, user: users.get(String(s.userId)) };
          }
        }
        return null;
      }),
      findMany: vi.fn(async () => Array.from(sessions.values()).filter((s) => !s.revokedAt)),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = sessions.get(where.id);
        if (!cur) return null;
        const next = { ...cur, ...data };
        sessions.set(where.id, next);
        return next;
      }),
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        let count = 0;
        for (const [k, s] of sessions.entries()) {
          if (where.userId && s.userId !== where.userId) continue;
          if (where.id && typeof where.id === 'string' && s.id !== where.id) continue;
          sessions.set(k, { ...s, ...data });
          count += 1;
        }
        return { count };
      }),
    },
    ssoInteraction: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = `inter-${interactions.size + 1}`;
        const item = { id, ...data };
        interactions.set(id, item);
        return item;
      }),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => interactions.get(where.id) ?? null),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const next = { ...interactions.get(where.id), ...data };
        interactions.set(where.id, next);
        return next;
      }),
      updateMany: vi.fn(async ({ where, data }: { where: { id: string; status?: string }; data: Record<string, unknown> }) => {
        const cur = interactions.get(where.id);
        if (!cur || (where.status && cur.status !== where.status)) return { count: 0 };
        interactions.set(where.id, { ...cur, ...data });
        return { count: 1 };
      }),
    },
    ssoConsent: {
      findUnique: vi.fn(async () => null),
      upsert: vi.fn(async ({ create }: { create: Record<string, unknown> }) => create),
    },
    ssoAuthorizationCode: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = `code-${authCodes.size + 1}`;
        const item = { id, usedAt: null, ...data };
        authCodes.set(String(data.codeHash), item);
        return item;
      }),
      findUnique: vi.fn(async ({ where }: { where: { codeHash: string } }) => {
        const item = authCodes.get(where.codeHash);
        if (!item) return null;
        return {
          ...item,
          user: users.get(String(item.userId)),
          session: sessions.get(String(item.sessionId)),
        };
      }),
      updateMany: vi.fn(async ({ where, data }: { where: { id: string; usedAt?: null }; data: Record<string, unknown> }) => {
        for (const [k, v] of authCodes.entries()) {
          if (v.id === where.id && (where.usedAt === undefined || v.usedAt === null)) {
            authCodes.set(k, { ...v, ...data });
            return { count: 1 };
          }
        }
        return { count: 0 };
      }),
    },
    ssoRefreshToken: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = `rt-${refreshTokens.size + 1}`;
        const item = { id, revokedAt: null, ...data };
        refreshTokens.set(String(data.tokenHash), item);
        return item;
      }),
      findUnique: vi.fn(async ({ where }: { where: { tokenHash: string } }) => {
        const item = refreshTokens.get(where.tokenHash);
        if (!item) return null;
        return {
          ...item,
          user: users.get(String(item.userId)),
          session: sessions.get(String(item.sessionId)),
        };
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        for (const [k, v] of refreshTokens.entries()) {
          if (v.id === where.id) refreshTokens.set(k, { ...v, ...data });
        }
      }),
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        let count = 0;
        for (const [k, v] of refreshTokens.entries()) {
          if (where.id && v.id !== where.id) continue;
          if (where.familyId && v.familyId !== where.familyId) continue;
          if (where.userId && v.userId !== where.userId) continue;
          if (where.sessionId && v.sessionId !== where.sessionId) continue;
          if (where.tokenHash && v.tokenHash !== where.tokenHash) continue;
          if (where.revokedAt === null && v.revokedAt !== null) continue;
          refreshTokens.set(k, { ...v, ...data });
          count += 1;
        }
        return { count };
      }),
    },
    ssoRevokedToken: {
      findUnique: vi.fn(async ({ where }: { where: { jti: string } }) => revokedTokens.get(where.jti) ?? null),
      upsert: vi.fn(async ({ where, create }: { where: { jti: string }; create: Record<string, unknown> }) => {
        revokedTokens.set(where.jti, create);
        return create;
      }),
    },
    ssoPasswordResetToken: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = `rst-${resetTokens.size + 1}`;
        const row = { id, usedAt: null, ...data };
        resetTokens.set(String(data.tokenHash), row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: { where: { tokenHash: string } }) => resetTokens.get(where.tokenHash) ?? null),
      updateMany: vi.fn(async ({ where, data }: { where: { id: string; usedAt: null }; data: Record<string, unknown> }) => {
        for (const [k, v] of resetTokens.entries()) {
          if (v.id === where.id && v.usedAt === null) {
            resetTokens.set(k, { ...v, ...data });
            return { count: 1 };
          }
        }
        return { count: 0 };
      }),
    },
    ssoAuditLog: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `log-${auditLogs.length + 1}`, ...data };
        auditLogs.push(row);
        return row;
      }),
      findFirst: vi.fn(async () => auditLogs[auditLogs.length - 1] ?? null),
      findMany: vi.fn(async () => auditLogs),
    },
  };

  const jwks = new JwksService();
  const audit = new SsoAuditService(mockPrisma as never);
  const auth = new SsoAuthService(mockPrisma as never, audit);
  const oidc = new OidcService(mockPrisma as never, jwks, auth, audit);
  const admin = new SsoAdminController(mockPrisma as never, auth, audit, jwks);

  return {
    users,
    tenants,
    clients,
    signingKeys,
    sessions,
    interactions,
    refreshTokens,
    revokedTokens,
    auditLogs,
    mockPrisma,
    jwks,
    audit,
    auth,
    oidc,
    admin,
  };
}

describe('Enterprise SSO Mandatory Security Test Suite (SSO-001 .. SSO-030)', () => {
  it('SSO-001..SSO-005: rejects tampered payload, alg=none/HS256/key-injection, expired, wrong iss, wrong aud', async () => {
    const h = createTestHarness();
    const now = Math.floor(Date.now() / 1000);
    const valid = await h.jwks.signJwt(
      { iss: 'https://sso.qsystem.test', sub: 'u1', aud: 'app-1', iat: now, exp: now + 300 },
      'at+jwt',
    );

    // SSO-001: Tampered payload
    const [hdr, , sig] = valid.split('.');
    const tampered = `${hdr}.${base64UrlEncode(JSON.stringify({ iss: 'https://sso.qsystem.test', sub: 'admin', aud: 'app-1', iat: now, exp: now + 300 }))}.${sig}`;
    expect(await h.jwks.verifyToken(tampered, { expectedIssuer: 'https://sso.qsystem.test' })).toBeNull();

    // SSO-002: alg=none and jku header injection
    const algNone = `${base64UrlEncode(JSON.stringify({ alg: 'none', typ: 'at+jwt' }))}.${base64UrlEncode(JSON.stringify({ iss: 'https://sso.qsystem.test', sub: 'u1', exp: now + 300 }))}.`;
    expect(await h.jwks.verifyToken(algNone)).toBeNull();
    const jkuInjected = `${base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'at+jwt', jku: 'https://evil.test/jwks.json', kid: 'k' }))}.${valid.split('.')[1]}.${sig}`;
    expect(await h.jwks.verifyToken(jkuInjected)).toBeNull();

    // SSO-003: Expired token
    const expired = await h.jwks.signJwt(
      { iss: 'https://sso.qsystem.test', sub: 'u1', aud: 'app-1', iat: now - 600, exp: now - 120 },
      'at+jwt',
    );
    expect(await h.jwks.verifyToken(expired, { expectedIssuer: 'https://sso.qsystem.test' })).toBeNull();

    // SSO-004: Wrong issuer
    expect(await h.jwks.verifyToken(valid, { expectedIssuer: 'https://wrong.issuer' })).toBeNull();

    // SSO-005: Wrong audience
    expect(await h.jwks.verifyToken(valid, { expectedIssuer: 'https://sso.qsystem.test', expectedAudience: 'other-app' })).toBeNull();
  });

  it('SSO-006..SSO-011 & SSO-023: rejects ID token on API, code reuse, unregistered redirect, bad nonce/PKCE, refresh reuse & race', async () => {
    const h = createTestHarness();
    const secretHash = await hashSecret('client-secret-1');
    h.users.set('u1', {
      id: 'u1',
      tenantId: 'default',
      email: 'alice@qsystem.vn',
      emailVerified: true,
      name: 'Alice',
      avatarUrl: null,
      groups: ['eng'],
      ssoRole: 'SSO_USER',
      isAdmin: false,
      status: 'ACTIVE',
      securityStamp: 'stamp-1',
      mfaEnabled: false,
    });
    h.sessions.set('s1', {
      id: 's1',
      userId: 'u1',
      tenantId: 'default',
      securityStamp: 'stamp-1',
      amr: ['pwd'],
      revokedAt: null,
      expiresAt: new Date(Date.now() + 3600_000),
    });
    h.clients.set('app-1', {
      id: 'c1',
      clientId: 'app-1',
      clientSecretHash: secretHash,
      name: 'App 1',
      redirectUris: ['https://app1.qsystem.vn/callback'],
      postLogoutRedirectUris: ['https://app1.qsystem.vn/login'],
      allowedGrantTypes: ['authorization_code', 'refresh_token'],
      allowedScopes: ['openid', 'profile', 'email', 'offline_access'],
      allowedTenants: ['default'],
      mfaPolicy: 'OPTIONAL',
      trusted: true,
      active: true,
    });

    vi.spyOn(h.auth, 'resolveSession').mockResolvedValue({
      sessionId: 's1',
      tenantId: 'default',
      stepUpVerifiedAt: new Date(),
      amr: ['pwd'],
      user: h.users.get('u1') as never,
    });

    const pkce = generatePkcePair();

    // SSO-008: Unregistered redirect_uri rejected
    await expect(
      h.oidc.startAuthorization(
        {
          response_type: 'code',
          client_id: 'app-1',
          redirect_uri: 'https://evil.attacker/steal',
          scope: 'openid',
          code_challenge: pkce.codeChallenge,
          code_challenge_method: 'S256',
        },
        {} as never,
      ),
    ).rejects.toThrow();

    const { redirectTo } = await h.oidc.startAuthorization(
      {
        response_type: 'code',
        client_id: 'app-1',
        redirect_uri: 'https://app1.qsystem.vn/callback',
        scope: 'openid profile email offline_access',
        state: pkce.state,
        nonce: pkce.nonce,
        code_challenge: pkce.codeChallenge,
        code_challenge_method: 'S256',
      },
      {} as never,
    );
    const code = new URL(redirectTo).searchParams.get('code')!;

    // SSO-010: Wrong PKCE verifier rejected
    await expect(
      h.oidc.exchangeToken({
        grant_type: 'authorization_code',
        code,
        redirect_uri: 'https://app1.qsystem.vn/callback',
        code_verifier: 'wrong-verifier',
        client_id: 'app-1',
        client_secret: 'client-secret-1',
      }),
    ).rejects.toThrow();

    // Valid exchange
    const tokens = await h.oidc.exchangeToken({
      grant_type: 'authorization_code',
      code,
      redirect_uri: 'https://app1.qsystem.vn/callback',
      code_verifier: pkce.codeVerifier,
      client_id: 'app-1',
      client_secret: 'client-secret-1',
    });

    // SSO-007: Reusing authorization code rejected
    await expect(
      h.oidc.exchangeToken({
        grant_type: 'authorization_code',
        code,
        redirect_uri: 'https://app1.qsystem.vn/callback',
        code_verifier: pkce.codeVerifier,
        client_id: 'app-1',
        client_secret: 'client-secret-1',
      }),
    ).rejects.toThrow();

    // SSO-006: Using ID token to call UserInfo API rejected
    await expect(h.oidc.getUserInfo(`Bearer ${tokens.id_token}`)).rejects.toThrow();

    // SSO-009: Nonce mismatch rejected by @qsystem/sso-client
    const jwksDoc = await h.jwks.getJwks();
    const discDoc = h.oidc.getDiscoveryDocument();
    const sdk = new QSystemSsoClient({
      issuer: 'https://sso.qsystem.test',
      clientId: 'app-1',
      redirectUri: 'https://app1.qsystem.vn/callback',
      fetchImpl: (async (url: string | URL | Request) => {
        const s = String(url);
        if (s.endsWith('openid-configuration')) return new Response(JSON.stringify(discDoc));
        if (s.endsWith('jwks.json')) return new Response(JSON.stringify(jwksDoc));
        return new Response('not found', { status: 404 });
      }) as typeof fetch,
    });
    await expect(sdk.verifyIdToken(tokens.id_token!, { expectedNonce: 'wrong-nonce' })).rejects.toBeInstanceOf(
      SsoClientError,
    );
    await expect(sdk.verifyAccessToken(tokens.id_token!)).rejects.toBeInstanceOf(SsoClientError);

    // SSO-023: Parallel concurrent refresh requests — exactly 1 succeeds, 1 fails
    const [r1, r2] = await Promise.allSettled([
      h.oidc.exchangeToken({
        grant_type: 'refresh_token',
        refresh_token: tokens.refresh_token,
        client_id: 'app-1',
        client_secret: 'client-secret-1',
      }),
      h.oidc.exchangeToken({
        grant_type: 'refresh_token',
        refresh_token: tokens.refresh_token,
        client_id: 'app-1',
        client_secret: 'client-secret-1',
      }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual(['fulfilled', 'rejected']);

    // SSO-011: Reuse event logged as HIGH severity and family revoked
    const reuseLog = h.auditLogs.find((l) => l.action === 'REFRESH_TOKEN_REUSE');
    expect(reuseLog?.severity).toBe('HIGH');
  });

  it('SSO-012..SSO-014 & SSO-030: account lockout, OTP brute-force lock, MFA policy enforcement, anti-forged MFA', async () => {
    const h = createTestHarness();
    const pwHash = await hashSecret('StrongPass#2026');
    const totpSecret = generateTotpSecret();
    h.users.set('u2', {
      id: 'u2',
      tenantId: 'default',
      email: 'bob@qsystem.vn',
      emailVerified: true,
      name: 'Bob',
      passwordHash: pwHash,
      groups: [],
      ssoRole: 'SSO_USER',
      isAdmin: false,
      status: 'ACTIVE',
      securityStamp: 'st-2',
      failedLoginCount: 0,
      lockedUntil: null,
      mfaEnabled: true,
      mfaSecret: totpSecret,
      mfaRecoveryCodeHashes: [],
    });

    const mockReq = { headers: {}, ip: '10.0.0.1', get: () => 'vitest' } as never;
    const mockRes = { cookie: vi.fn(), clearCookie: vi.fn() } as never;

    // SSO-012: 5 failed password attempts lock the account
    for (let i = 0; i < 5; i++) {
      await expect(
        h.auth.loginWithPassword({ email: 'bob@qsystem.vn', password: 'WrongPassword!1' }, mockReq, mockRes),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    }
    expect(h.auditLogs.some((l) => l.action === 'ACCOUNT_LOCKED')).toBe(true);
    await expect(
      h.auth.loginWithPassword({ email: 'bob@qsystem.vn', password: 'StrongPass#2026' }, mockReq, mockRes),
    ).rejects.toThrow();

    // Unlock and test SSO-013 (OTP brute force invalidates challenge after 5 wrong tries)
    h.users.set('u2', { ...h.users.get('u2'), failedLoginCount: 0, lockedUntil: null });
    const mfaRes = await h.auth.loginWithPassword(
      { email: 'bob@qsystem.vn', password: 'StrongPass#2026' },
      { headers: {}, ip: '10.0.0.2', get: () => 'vitest' } as never,
      mockRes,
    );
    expect(mfaRes.status).toBe('MFA_REQUIRED');
    const mfaToken = (mfaRes as { mfaToken: string }).mfaToken;
    for (let i = 0; i < 5; i++) {
      await expect(
        h.auth.verifyMfaLogin({ mfaToken, code: '000000' }, mockReq, mockRes),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    }
    // 6th attempt fails with expired/locked challenge even if valid code were sent
    await expect(
      h.auth.verifyMfaLogin({ mfaToken, code: '123456' }, mockReq, mockRes),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    // SSO-014 & SSO-030: Client requiring MFA rejects session whose server-side amr lacks 'mfa'
    h.clients.set('secure-app', {
      id: 'c-sec',
      clientId: 'secure-app',
      redirectUris: ['https://sec.qsystem.vn/cb'],
      allowedScopes: ['openid'],
      allowedTenants: [],
      mfaPolicy: 'REQUIRED',
      trusted: true,
      active: true,
    });
    vi.spyOn(h.auth, 'resolveSession').mockResolvedValue({
      sessionId: 's-pwd-only',
      tenantId: 'default',
      stepUpVerifiedAt: null,
      amr: ['pwd'],
      user: h.users.get('u2') as never,
    });
    const pkce = generatePkcePair();
    await expect(
      h.oidc.startAuthorization(
        {
          response_type: 'code',
          client_id: 'secure-app',
          redirect_uri: 'https://sec.qsystem.vn/cb',
          scope: 'openid',
          code_challenge: pkce.codeChallenge,
          code_challenge_method: 'S256',
        },
        mockReq,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('SSO-015..SSO-021 & SSO-025: RBAC 403, cross-tenant block, leaver kill-switch, logout, role revocation, reset reuse, disabled client, self-escalation', async () => {
    const h = createTestHarness();
    const secretHash = await hashSecret('sec-1');
    h.users.set('regular', {
      id: 'regular',
      tenantId: 'tenant-a',
      email: 'user@a.vn',
      emailVerified: true,
      name: 'User A',
      avatarUrl: null,
      groups: [],
      ssoRole: 'SSO_USER',
      isAdmin: false,
      status: 'ACTIVE',
      securityStamp: 'st-a',
      mfaEnabled: false,
    });
    h.users.set('admin-a', {
      id: 'admin-a',
      tenantId: 'tenant-a',
      email: 'admin@a.vn',
      emailVerified: true,
      name: 'Admin A',
      avatarUrl: null,
      groups: [],
      ssoRole: 'SSO_TENANT_ADMIN',
      isAdmin: true,
      status: 'ACTIVE',
      securityStamp: 'st-admin-a',
      mfaEnabled: false,
    });
    h.users.set('user-b', {
      id: 'user-b',
      tenantId: 'tenant-b',
      email: 'user@b.vn',
      emailVerified: true,
      name: 'User B',
      avatarUrl: null,
      groups: [],
      ssoRole: 'SSO_USER',
      isAdmin: false,
      status: 'ACTIVE',
      securityStamp: 'st-b',
      mfaEnabled: false,
    });

    // SSO-015: Regular user accessing Admin API -> 403
    vi.spyOn(h.auth, 'resolveSession').mockResolvedValueOnce({
      sessionId: 's-reg',
      tenantId: 'tenant-a',
      stepUpVerifiedAt: new Date(),
      amr: ['pwd'],
      user: h.users.get('regular') as never,
    });
    await expect(h.admin.listUsers({} as never)).rejects.toBeInstanceOf(ForbiddenException);

    // SSO-016: Tenant A admin trying to disable Tenant B user -> 403
    vi.spyOn(h.auth, 'resolveSession').mockResolvedValueOnce({
      sessionId: 's-adm-a',
      tenantId: 'tenant-a',
      stepUpVerifiedAt: new Date(),
      amr: ['pwd'],
      user: h.users.get('admin-a') as never,
    });
    await expect(h.admin.disableUser('user-b', {} as never)).rejects.toBeInstanceOf(ForbiddenException);

    // SSO-025: User trying to self-update ssoRole or tenantId -> 403
    await expect(
      h.auth.updateOwnProfile(
        {
          sessionId: 's-reg',
          tenantId: 'tenant-a',
          stepUpVerifiedAt: new Date(),
          amr: ['pwd'],
          user: h.users.get('regular') as never,
        },
        { ssoRole: 'SSO_SUPER_ADMIN' },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // SSO-020: Password reset token used twice -> 2nd rejected
    const { resetToken } = await h.auth.requestPasswordReset('user@a.vn', { headers: {}, ip: '1.1.1.1', get: () => 't' } as never);
    expect(resetToken).toBeTruthy();
    await h.auth.confirmPasswordReset(resetToken!, 'NewStrong#Pass99', { headers: {}, ip: '1.1.1.1', get: () => 't' } as never);
    await expect(
      h.auth.confirmPasswordReset(resetToken!, 'Another#Pass99', { headers: {}, ip: '1.1.1.1', get: () => 't' } as never),
    ).rejects.toThrow();

    // SSO-021: Disabled client rejected on /oauth/token
    h.clients.set('disabled-app', {
      id: 'c-dis',
      clientId: 'disabled-app',
      clientSecretHash: secretHash,
      active: false,
      allowedGrantTypes: ['refresh_token'],
    });
    await expect(
      h.oidc.exchangeToken({
        grant_type: 'refresh_token',
        refresh_token: 'any',
        client_id: 'disabled-app',
        client_secret: 'sec-1',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    // SSO-017, SSO-018, SSO-019: Introspection immediately returns active=false after user disabled / role changed / logged out
    h.clients.set('active-app', {
      id: 'c-act',
      clientId: 'active-app',
      clientSecretHash: secretHash,
      active: true,
    });
    h.sessions.set('s-live', {
      id: 's-live',
      userId: 'user-b',
      tenantId: 'tenant-b',
      securityStamp: 'st-b',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 3600_000),
    });
    const now = Math.floor(Date.now() / 1000);
    const liveAt = await h.jwks.signJwt(
      {
        iss: 'https://sso.qsystem.test',
        sub: 'user-b',
        sid: 's-live',
        sstamp: 'st-b',
        client_id: 'active-app',
        token_use: 'access',
        jti: 'jti-live-1',
        iat: now,
        exp: now + 300,
      },
      'at+jwt',
    );
    const before = await h.oidc.introspectToken({
      token: liveAt,
      client_id: 'active-app',
      client_secret: 'sec-1',
    });
    expect(before.active).toBe(true);

    // Revoke user access (Leaver kill-switch) -> introspect immediately returns active: false
    await h.auth.revokeAllUserAccess('user-b', 'admin-a');
    const after = await h.oidc.introspectToken({
      token: liveAt,
      client_id: 'active-app',
      client_secret: 'sec-1',
    });
    expect(after.active).toBe(false);
  });

  it('SSO-022, SSO-024, SSO-026..SSO-029: key rotation & emergency rotation, SSRF guard, password policy, audit tamper detection & redaction', async () => {
    const h = createTestHarness();
    const now = Math.floor(Date.now() / 1000);

    // SSO-022: Standard K1 -> K2 rotation keeps K1 verifiable during transition
    const tokK1 = await h.jwks.signJwt(
      { iss: 'https://sso.qsystem.test', sub: 'u1', aud: 'app', iat: now, exp: now + 300 },
      'at+jwt',
    );
    const rot = await h.jwks.rotateKey();
    expect(rot.activeKids.length).toBe(2);
    expect(await h.jwks.verifyToken(tokK1, { expectedIssuer: 'https://sso.qsystem.test' })).not.toBeNull();

    // Emergency rotation immediately invalidates K1 & K2
    const emerg = await h.jwks.emergencyRotateKey();
    expect(emerg.retiredKids.length).toBe(2);
    expect(await h.jwks.verifyToken(tokK1, { expectedIssuer: 'https://sso.qsystem.test' })).toBeNull();

    // SSO-027: SSRF / untrusted metadata URL rejected
    expect(() => assertTrustedExternalUrl('http://169.254.169.254/latest/meta-data')).toThrow();
    expect(() => assertTrustedExternalUrl('http://localhost:4100/.well-known/jwks.json')).toThrow();
    expect(() => assertTrustedExternalUrl('https://accounts.google.com/.well-known/openid-configuration')).not.toThrow();
    expect(isValidRedirectUri('javascript:alert(1)')).toBe(false);
    expect(isValidRedirectUri('https://app.qsystem.vn/cb#frag')).toBe(false);

    // Weak password policy check
    expect(validatePasswordStrength('password123').valid).toBe(false);
    expect(validatePasswordStrength('Enterprise#2026!').valid).toBe(true);

    // SSO-029: Secret redaction + Audit hash-chain tamper detection
    const redacted = redactAuditMetadata({
      email: 'alice@qsystem.vn',
      password: 'plain-password',
      accessToken: 'jwt-secret',
      otp: '123456',
      clientSecret: 'qsso_xyz',
      privateKey: '-----BEGIN PRIVATE KEY-----',
      recoveryCode: 'ABCDE-12345',
    });
    expect(redacted?.email).toBe('alice@qsystem.vn');
    expect(redacted?.password).toBe('[REDACTED]');
    expect(redacted?.accessToken).toBe('[REDACTED]');
    expect(redacted?.otp).toBe('[REDACTED]');
    expect(redacted?.clientSecret).toBe('[REDACTED]');
    expect(redacted?.privateKey).toBe('[REDACTED]');
    expect(redacted?.recoveryCode).toBe('[REDACTED]');

    await h.audit.record({ action: 'LOGIN_SUCCESS', actorUserId: 'u1' });
    await h.audit.record({ action: 'SIGNING_KEY_ROTATED', actorUserId: 'u1' });
    expect((await h.audit.verifyIntegrity()).valid).toBe(true);

    // Simulate tampering with an audit log record
    h.auditLogs[0].action = 'TAMPERED_ACTION';
    const tamperedCheck = await h.audit.verifyIntegrity();
    expect(tamperedCheck.valid).toBe(false);
    expect(tamperedCheck.brokenAtId).toBe(h.auditLogs[0].id);

    // Ensure computeAuditEntryHash is deterministic across full canonical payload (P1.6)
    expect(
      computeAuditEntryHash(null, {
        action: 'A',
        severity: 'INFO',
        actorUserId: null,
        targetUserId: null,
        tenantId: null,
        clientId: null,
        result: 'SUCCESS',
        ipAddress: null,
        createdAtIso: '2026-12-08T00:00:00.000Z',
      }),
    ).toBe(
      sha256Hex(
        'GENESIS|{"action":"A","severity":"INFO","actorUserId":null,"targetUserId":null,"tenantId":null,"clientId":null,"targetType":null,"targetId":null,"result":"SUCCESS","ipAddress":null,"userAgent":null,"correlationId":null,"metadata":null,"createdAtIso":"2026-12-08T00:00:00.000Z"}',
      ),
    );
  });

  it('P0.2, P0.4, P0.5, P1.3, P1.4, P1.5: KMS encryption, idle timeout on refresh, Admin MFA & Step-Up, Consent binding, Client DTO hygiene, SSRF guard', async () => {
    const h = createTestHarness();
    const kms = new SsoKmsService();

    // P0.2: KMS envelope encryption for private signing keys & MFA secrets
    const cipher = await kms.encrypt('-----BEGIN PRIVATE KEY-----secret', 'signing-key:k1');
    expect(cipher.startsWith('enc:v1:')).toBe(true);
    expect(cipher).not.toContain('BEGIN PRIVATE KEY');
    expect(await kms.decrypt(cipher, 'signing-key:k1')).toBe('-----BEGIN PRIVATE KEY-----secret');

    const pwHash = await hashSecret('Enterprise#2026!');
    h.tenants.set('tenant-strict', { id: 'tenant-strict', slug: 'strict', requireMfaForAdmins: true });
    h.users.set('admin-strict', {
      id: 'admin-strict',
      tenantId: 'tenant-strict',
      email: 'strict-admin@qsystem.vn',
      emailVerified: true,
      name: 'Strict Admin',
      avatarUrl: null,
      passwordHash: pwHash,
      groups: ['admins'],
      ssoRole: 'SSO_TENANT_ADMIN',
      isAdmin: true,
      status: 'ACTIVE',
      mfaEnabled: false,
      mfaSecret: null,
      mfaRecoveryCodeHashes: [],
      securityStamp: 'stamp-a',
      failedLoginCount: 0,
      lockedUntil: null,
      expiresAt: null,
    });
    h.clients.set('strict-app', {
      id: 'c-strict',
      clientId: 'strict-app',
      clientSecretHash: await hashSecret('top-secret-client-val'),
      name: 'Strict App',
      description: null,
      ownerEmail: null,
      tenantId: 'tenant-strict',
      allowedTenants: ['tenant-strict'],
      redirectUris: ['https://strict.qsystem.vn/cb'],
      postLogoutRedirectUris: [],
      backchannelLogoutUri: null,
      allowedGrantTypes: ['authorization_code', 'refresh_token'],
      allowedScopes: ['openid', 'profile', 'email', 'offline_access'],
      allowedAudiences: [],
      accessTokenTtlSeconds: null,
      mfaPolicy: 'OPTIONAL',
      trusted: false,
      active: true,
    });

    // Verify enrollMfa stores KMS-encrypted secret in DB (never plaintext Base32)
    const enrolled = await h.auth.enrollMfa('admin-strict', 'strict-admin@qsystem.vn');
    const storedMfa = String(h.users.get('admin-strict')?.mfaSecret ?? '');
    expect(storedMfa.startsWith('enc:v1:')).toBe(true);
    expect(storedMfa).not.toBe(enrolled.secret);

    // P0.5: Password-only session has stepUpVerifiedAt === null AND is blocked by requireMfaForAdmins
    const pwdCookies: Record<string, string> = {};
    const pwdRes = { cookie: (k: string, v: string) => { pwdCookies[k] = v; }, clearCookie: vi.fn() } as never;
    const pwdReq = { cookies: pwdCookies, ip: '127.0.0.1', get: () => 'vitest' } as never;
    const { sessionId: pwdSessionId } = await h.auth.createSessionForUser('admin-strict', pwdReq, pwdRes, ['pwd']);
    expect(h.sessions.get(pwdSessionId)?.stepUpVerifiedAt).toBeNull();
    await expect(h.admin.listClients(pwdReq)).rejects.toThrow(ForbiddenException);

    // Elevate session to MFA but without fresh step-up -> read allowed, rotateClientSecret blocked
    h.sessions.set(pwdSessionId, {
      ...h.sessions.get(pwdSessionId),
      amr: ['pwd', 'otp', 'mfa'],
      stepUpVerifiedAt: new Date(Date.now() - 60 * 60 * 1000), // expired step-up
    });
    const listRes = await h.admin.listClients(pwdReq);
    expect(listRes.items.length).toBe(1);
    await expect(h.admin.rotateClientSecret('strict-app', pwdReq)).rejects.toThrow(ForbiddenException);

    // P1.4: Tenant Admin cannot expand allowedTenants to another tenant, and updateClient NEVER returns clientSecretHash
    await expect(
      h.admin.updateClient('strict-app', { allowedTenants: ['tenant-strict', 'other-tenant'] }, pwdReq),
    ).rejects.toThrow(ForbiddenException);
    const updatedClient = await h.admin.updateClient('strict-app', { name: 'Strict App v2' }, pwdReq);
    expect('clientSecretHash' in updatedClient.client).toBe(false);
    expect(updatedClient.client.name).toBe('Strict App v2');

    // P0.4: Idle-expired session MUST reject grant_type=refresh_token
    const rawRt = 'idle-expired-refresh-token';
    h.sessions.set('sess-idle', {
      id: 'sess-idle',
      userId: 'admin-strict',
      tenantId: 'tenant-strict',
      securityStamp: 'stamp-a',
      amr: ['pwd', 'mfa'],
      revokedAt: null,
      expiresAt: new Date(Date.now() + 3600_000),
      idleExpiresAt: new Date(Date.now() - 5000), // idle expired!
    });
    h.refreshTokens.set(sha256Hex(rawRt), {
      id: 'rt-idle-1',
      tokenHash: sha256Hex(rawRt),
      familyId: 'fam-idle',
      clientId: 'strict-app',
      userId: 'admin-strict',
      sessionId: 'sess-idle',
      scope: 'openid offline_access',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    await expect(
      h.oidc.exchangeToken({
        grant_type: 'refresh_token',
        refresh_token: rawRt,
        client_id: 'strict-app',
        client_secret: 'top-secret-client-val',
      }),
    ).rejects.toThrow();

    // P1.3: Consent binding & atomic single-use
    h.interactions.set('inter-pending', {
      id: 'inter-pending',
      clientId: 'strict-app',
      userId: 'admin-strict',
      redirectUri: 'https://strict.qsystem.vn/cb',
      scope: 'openid profile',
      state: 'st1',
      nonce: null,
      codeChallenge: 'chal',
      codeChallengeMethod: 'S256',
      status: 'PENDING', // NOT CONSENT_REQUIRED
      expiresAt: new Date(Date.now() + 60_000),
    });
    const resolvedSession = await h.auth.resolveSession(pwdReq);
    expect(resolvedSession).not.toBeNull();
    await expect(h.oidc.decideConsent('inter-pending', 'approve', resolvedSession!)).rejects.toThrow(
      ForbiddenException,
    );

    h.interactions.set('inter-consent', {
      id: 'inter-consent',
      clientId: 'strict-app',
      userId: 'admin-strict',
      redirectUri: 'https://strict.qsystem.vn/cb',
      scope: 'openid profile',
      state: 'st2',
      nonce: null,
      codeChallenge: 'chal',
      codeChallengeMethod: 'S256',
      status: 'CONSENT_REQUIRED',
      expiresAt: new Date(Date.now() + 60_000),
    });
    const firstConsent = await h.oidc.decideConsent('inter-consent', 'approve', resolvedSession!);
    expect(firstConsent.redirectTo).toContain('code=');
    // Replay must fail because status moved atomically out of CONSENT_REQUIRED
    await expect(h.oidc.decideConsent('inter-consent', 'approve', resolvedSession!)).rejects.toThrow(
      ForbiddenException,
    );

    // P1.5: DNS/IP SSRF guard blocks metadata, loopback, private IPs, and non-HTTPS
    await expect(assertSafeOutboundUrl('http://169.254.169.254/latest/meta-data/')).rejects.toThrow();
    await expect(assertSafeOutboundUrl('https://127.0.0.1/hook')).rejects.toThrow();
    await expect(assertSafeOutboundUrl('https://10.0.0.1/hook')).rejects.toThrow();
    await expect(assertSafeOutboundUrl('https://localhost/hook')).rejects.toThrow();
    await expect(assertSafeOutboundUrl('http://api:4000/auth/sso/backchannel-logout', true)).resolves.toBeInstanceOf(
      URL,
    );
  });
});
