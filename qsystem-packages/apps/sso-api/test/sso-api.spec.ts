import { describe, expect, it, vi } from 'vitest';
import { QSystemSsoClient, generatePkcePair } from '@qsystem/sso-client';
import { JwksService } from '../src/crypto/jwks.service';
import { buildOtpAuthUri, generateTotpCode, generateTotpSecret, verifyTotpCode } from '../src/crypto/totp';
import { OidcService } from '../src/oidc/oidc.service';
import { SsoAuditService } from '../src/audit/sso-audit.service';
import { SsoAuthService } from '../src/auth/sso-auth.service';
import { hashSecret } from '../src/crypto/hash';

describe('@qsystem/sso-api core', () => {
  it('generates and verifies RFC 6238 TOTP codes', () => {
    const secret = generateTotpSecret();
    const now = Date.now();
    const code = generateTotpCode(secret, { timestampMs: now });
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, code, { timestampMs: now })).toBe(true);
    expect(verifyTotpCode(secret, '000000', { timestampMs: now })).toBe(false);
    expect(buildOtpAuthUri({ issuer: 'QSystem SSO', accountName: 'a@b.vn', secret })).toContain(
      'otpauth://totp/',
    );
  });

  it('issues and verifies RS256 JWKS tokens and completes OIDC Auth Code + PKCE + Refresh Rotation', async () => {
    process.env.SSO_SKIP_DB_CONNECT = 'true';
    process.env.SSO_ISSUER = 'http://localhost:4100';
    process.env.SSO_WEB_URL = 'http://localhost:3100';

    const clientSecretHash = await hashSecret('top-secret');
    const interactions = new Map<string, Record<string, unknown>>();
    const authCodes = new Map<string, Record<string, unknown>>();
    const refreshTokens = new Map<string, Record<string, unknown>>();

    const mockUser = {
      id: 'user-1',
      tenantId: 'default',
      email: 'alice@qsystem.vn',
      emailVerified: true,
      name: 'Alice Nguyen',
      avatarUrl: null,
      groups: ['engineering'],
      ssoRole: 'SSO_USER' as const,
      isAdmin: false,
      status: 'ACTIVE',
      mfaEnabled: false,
      securityStamp: 'stamp-1',
    };

    const mockSession = {
      id: 'sess-1',
      userId: mockUser.id,
      amr: ['pwd'],
      revokedAt: null,
      expiresAt: new Date(Date.now() + 3600_000),
      user: mockUser,
    };

    const mockClient = {
      id: 'c-1',
      clientId: 'qsystem-web',
      clientSecretHash,
      name: 'QSystem Web',
      description: 'Main app',
      redirectUris: ['http://localhost:3000/auth/sso/callback'],
      postLogoutRedirectUris: ['http://localhost:3000/login'],
      backchannelLogoutUri: 'http://localhost:4000/auth/sso/backchannel-logout',
      allowedScopes: ['openid', 'profile', 'email', 'groups', 'offline_access'],
      trusted: true,
      active: true,
    };

    const mockPrisma = {
      ssoClient: {
        findUnique: vi.fn(async ({ where }: { where: { clientId: string } }) =>
          where.clientId === mockClient.clientId ? mockClient : null,
        ),
        findMany: vi.fn(async () => [mockClient]),
      },
      ssoInteraction: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const item = { id: 'inter-1', ...data };
          interactions.set('inter-1', item);
          return item;
        }),
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) => interactions.get(where.id) ?? null),
        update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const cur = interactions.get(where.id);
          const next = { ...cur, ...data };
          interactions.set(where.id, next);
          return next;
        }),
      },
      ssoConsent: {
        findUnique: vi.fn(async () => null),
      },
      ssoAuthorizationCode: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const item = { id: 'code-1', ...data, user: mockUser, session: mockSession };
          authCodes.set(String(data.codeHash), item);
          return item;
        }),
        findUnique: vi.fn(async ({ where }: { where: { codeHash: string } }) => authCodes.get(where.codeHash) ?? null),
        update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          for (const [k, v] of authCodes.entries()) {
            if (v.id === where.id) authCodes.set(k, { ...v, ...data });
          }
        }),
      },
      ssoRefreshToken: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const item = {
            id: `rt-${refreshTokens.size + 1}`,
            revokedAt: null,
            ...data,
            user: mockUser,
            session: mockSession,
          };
          refreshTokens.set(String(data.tokenHash), item);
          return item;
        }),
        findUnique: vi.fn(
          async ({ where }: { where: { tokenHash: string } }) => refreshTokens.get(where.tokenHash) ?? null,
        ),
        update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          for (const [k, v] of refreshTokens.entries()) {
            if (v.id === where.id) refreshTokens.set(k, { ...v, ...data });
          }
        }),
        updateMany: vi.fn(async ({ where, data }: { where: { familyId?: string }; data: Record<string, unknown> }) => {
          for (const [k, v] of refreshTokens.entries()) {
            if (!where.familyId || v.familyId === where.familyId) {
              refreshTokens.set(k, { ...v, ...data });
            }
          }
        }),
      },
      ssoAuditLog: { create: vi.fn(async () => ({})) },
    };

    const jwks = new JwksService();
    const audit = new SsoAuditService(mockPrisma as never);
    const auth = new SsoAuthService(mockPrisma as never, audit);
    vi.spyOn(auth, 'resolveSession').mockResolvedValue({
      sessionId: mockSession.id,
      tenantId: 'default',
      stepUpVerifiedAt: new Date(),
      amr: ['pwd'],
      user: mockUser,
    });

    const oidc = new OidcService(mockPrisma as never, jwks, auth, audit);
    const pkce = generatePkcePair();

    const { redirectTo } = await oidc.startAuthorization(
      {
        response_type: 'code',
        client_id: 'qsystem-web',
        redirect_uri: 'http://localhost:3000/auth/sso/callback',
        scope: 'openid profile email groups offline_access',
        state: pkce.state,
        nonce: pkce.nonce,
        code_challenge: pkce.codeChallenge,
        code_challenge_method: 'S256',
      },
      {} as never,
    );

    const callbackUrl = new URL(redirectTo);
    const code = callbackUrl.searchParams.get('code');
    expect(code).toBeTruthy();
    expect(callbackUrl.searchParams.get('state')).toBe(pkce.state);

    const tokenRes = await oidc.exchangeToken({
      grant_type: 'authorization_code',
      code: code!,
      redirect_uri: 'http://localhost:3000/auth/sso/callback',
      code_verifier: pkce.codeVerifier,
      client_id: 'qsystem-web',
      client_secret: 'top-secret',
    });

    expect(tokenRes.access_token).toBeTruthy();
    expect(tokenRes.id_token).toBeTruthy();
    expect(tokenRes.refresh_token).toBeTruthy();

    // Verify minted ID token using @qsystem/sso-client
    const jwksDoc = await jwks.getJwks();
    const discoveryDoc = oidc.getDiscoveryDocument();
    const sdk = new QSystemSsoClient({
      issuer: 'http://localhost:4100',
      clientId: 'qsystem-web',
      redirectUri: 'http://localhost:3000/auth/sso/callback',
      fetchImpl: (async (url: string | URL | Request) => {
        const u = String(url);
        if (u.endsWith('openid-configuration')) return new Response(JSON.stringify(discoveryDoc));
        if (u.endsWith('jwks.json')) return new Response(JSON.stringify(jwksDoc));
        return new Response('not found', { status: 404 });
      }) as typeof fetch,
    });

    const claims = await sdk.verifyIdToken(tokenRes.id_token!, { expectedNonce: pkce.nonce });
    expect(claims.sub).toBe('user-1');
    expect(claims.email).toBe('alice@qsystem.vn');
    expect(claims.groups).toEqual(['engineering']);

    // Rotate refresh token
    const refreshed = await oidc.exchangeToken({
      grant_type: 'refresh_token',
      refresh_token: tokenRes.refresh_token,
      client_id: 'qsystem-web',
      client_secret: 'top-secret',
    });
    expect(refreshed.refresh_token).toBeTruthy();
    expect(refreshed.refresh_token).not.toBe(tokenRes.refresh_token);

    // Reusing old refresh token must fail and revoke the family
    await expect(
      oidc.exchangeToken({
        grant_type: 'refresh_token',
        refresh_token: tokenRes.refresh_token,
        client_id: 'qsystem-web',
        client_secret: 'top-secret',
      }),
    ).rejects.toThrow();
  });
});
