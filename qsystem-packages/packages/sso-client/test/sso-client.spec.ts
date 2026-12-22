import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  QSystemSsoClient,
  SsoClientError,
  base64UrlEncode,
  generatePkcePair,
  verifyPkceS256,
} from '../src';

function createSignedJwt(
  payload: Record<string, unknown>,
  privateKeyPem: string,
  kid = 'key-1',
  extraHeader: Record<string, unknown> = {},
): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid, ...extraHeader }));
  const body = base64UrlEncode(JSON.stringify(payload));
  const input = `${header}.${body}`;
  const sig = sign('RSA-SHA256', Buffer.from(input, 'utf8'), privateKeyPem);
  return `${input}.${base64UrlEncode(sig)}`;
}

describe('@qsystem/sso-client', () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const publicJwk = publicKey.export({ format: 'jwk' }) as { kty: 'RSA'; n: string; e: string };
  const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const issuer = 'https://sso.qsystem.test';

  function createMockFetch(overrides?: { idTokenNonce?: string }) {
    return (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === `${issuer}/.well-known/openid-configuration`) {
        return new Response(
          JSON.stringify({
            issuer,
            authorization_endpoint: `${issuer}/oauth/authorize`,
            token_endpoint: `${issuer}/oauth/token`,
            userinfo_endpoint: `${issuer}/oauth/userinfo`,
            jwks_uri: `${issuer}/.well-known/jwks.json`,
            revocation_endpoint: `${issuer}/oauth/revoke`,
            end_session_endpoint: `${issuer}/oauth/logout`,
            response_types_supported: ['code'],
            subject_types_supported: ['public'],
            id_token_signing_alg_values_supported: ['RS256'],
            scopes_supported: ['openid', 'profile', 'email'],
            code_challenge_methods_supported: ['S256'],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === `${issuer}/.well-known/jwks.json`) {
        return new Response(
          JSON.stringify({
            keys: [{ kty: 'RSA', use: 'sig', alg: 'RS256', kid: 'key-1', n: publicJwk.n, e: publicJwk.e }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === `${issuer}/oauth/token`) {
        const now = Math.floor(Date.now() / 1000);
        const idToken = createSignedJwt(
          {
            iss: issuer,
            sub: 'sso-user-1',
            aud: 'qsystem-web',
            iat: now,
            exp: now + 300,
            nonce: overrides?.idTokenNonce ?? 'test-nonce',
            email: 'alice@company.vn',
            name: 'Alice Nguyen',
          },
          privatePem,
        );
        return new Response(
          JSON.stringify({
            access_token: 'access-123',
            token_type: 'Bearer',
            expires_in: 900,
            refresh_token: 'refresh-123',
            id_token: idToken,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;
  }

  it('generates and verifies PKCE S256 pairs', () => {
    const pkce = generatePkcePair();
    expect(pkce.codeChallengeMethod).toBe('S256');
    expect(verifyPkceS256(pkce.codeVerifier, pkce.codeChallenge)).toBe(true);
    expect(verifyPkceS256('wrong-verifier', pkce.codeChallenge)).toBe(false);
  });

  it('builds authorization URL and exchanges authorization code with RS256 ID token verification', async () => {
    const client = new QSystemSsoClient({
      issuer,
      clientId: 'qsystem-web',
      clientSecret: 'secret-1',
      redirectUri: 'https://qsystem.test/auth/sso/callback',
      fetchImpl: createMockFetch({ idTokenNonce: 'fixed-nonce' }),
    });

    const authReq = await client.createAuthorizationRequest({ nonce: 'fixed-nonce' });
    const parsed = new URL(authReq.url);
    expect(parsed.origin).toBe(issuer);
    expect(parsed.pathname).toBe('/oauth/authorize');
    expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
    expect(parsed.searchParams.get('client_id')).toBe('qsystem-web');

    const { tokens, claims } = await client.exchangeCode({
      code: 'auth-code-xyz',
      codeVerifier: authReq.codeVerifier,
      expectedNonce: 'fixed-nonce',
    });
    expect(tokens.access_token).toBe('access-123');
    expect(claims?.sub).toBe('sso-user-1');
    expect(claims?.email).toBe('alice@company.vn');
  });

  it('verifies valid backchannel logout tokens and rejects tokens with nonce', async () => {
    const client = new QSystemSsoClient({
      issuer,
      clientId: 'qsystem-web',
      redirectUri: 'https://qsystem.test/auth/sso/callback',
      fetchImpl: createMockFetch(),
    });
    const now = Math.floor(Date.now() / 1000);
    const validLogout = createSignedJwt(
      {
        iss: issuer,
        sub: 'sso-user-1',
        sid: 'sid-1',
        aud: 'qsystem-web',
        iat: now,
        exp: now + 120,
        jti: 'jti-1',
        events: { 'http://schemas.openid.net/event/backchannel-logout': {} },
      },
      privatePem,
    );

    const verified = await client.verifyBackchannelLogoutToken(validLogout);
    expect(verified.sub).toBe('sso-user-1');
    expect(verified.sid).toBe('sid-1');

    const badLogout = createSignedJwt(
      {
        iss: issuer,
        sub: 'sso-user-1',
        aud: 'qsystem-web',
        iat: now,
        exp: now + 120,
        jti: 'jti-2',
        nonce: 'forbidden-nonce',
        events: { 'http://schemas.openid.net/event/backchannel-logout': {} },
      },
      privatePem,
    );
    await expect(client.verifyBackchannelLogoutToken(badLogout)).rejects.toBeInstanceOf(SsoClientError);
  });

  it('rejects alg=none, forbidden jku headers, and ID-as-access token substitution via jose', async () => {
    const client = new QSystemSsoClient({
      issuer,
      clientId: 'qsystem-web',
      redirectUri: 'https://qsystem.test/auth/sso/callback',
      fetchImpl: createMockFetch(),
    });
    const now = Math.floor(Date.now() / 1000);

    // 1. alg=none
    const algNone = `${base64UrlEncode(JSON.stringify({ alg: 'none', typ: 'JWT', kid: 'key-1' }))}.${base64UrlEncode(
      JSON.stringify({ iss: issuer, sub: 'u1', aud: 'qsystem-web', iat: now, exp: now + 300 }),
    )}.`;
    await expect(client.verifyIdToken(algNone)).rejects.toMatchObject({ code: 'INVALID_SIGNATURE' });

    // 2. jku header injection
    const jkuHeader = base64UrlEncode(
      JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'key-1', jku: 'https://evil.example/jwks.json' }),
    );
    const jkuBody = base64UrlEncode(
      JSON.stringify({ iss: issuer, sub: 'u1', aud: 'qsystem-web', iat: now, exp: now + 300 }),
    );
    const jkuSig = base64UrlEncode(sign('RSA-SHA256', Buffer.from(`${jkuHeader}.${jkuBody}`), privatePem));
    await expect(client.verifyIdToken(`${jkuHeader}.${jkuBody}.${jkuSig}`)).rejects.toMatchObject({
      code: 'INVALID_SIGNATURE',
    });

    // 3. ID token passed to verifyAccessToken
    const idToken = createSignedJwt(
      { iss: issuer, sub: 'u1', aud: 'qsystem-web', token_use: 'id', iat: now, exp: now + 300 },
      privatePem,
    );
    await expect(client.verifyAccessToken(idToken)).rejects.toMatchObject({ code: 'TOKEN_SUBSTITUTION' });
  });

  it('prevents JWKS fetch storms on unknown kid floods via cooldown & negative cache, and fails closed on JWKS outage', async () => {
    let jwksFetchCount = 0;
    const baseFetch = createMockFetch();
    const countingFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === `${issuer}/.well-known/jwks.json`) {
        jwksFetchCount++;
      }
      return baseFetch(input, init);
    }) as typeof fetch;

    const client = new QSystemSsoClient({
      issuer,
      clientId: 'qsystem-web',
      redirectUri: 'https://qsystem.test/auth/sso/callback',
      fetchImpl: countingFetch,
      jwksRefreshCooldownMs: 30_000,
      unknownKidTtlMs: 60_000,
      staleWindowMs: 30 * 60 * 1000,
    });

    const now = Math.floor(Date.now() / 1000);
    // Warm cache with valid token
    const validToken = createSignedJwt(
      { iss: issuer, sub: 'u1', aud: 'qsystem-web', iat: now, exp: now + 300 },
      privatePem,
      'key-1',
    );
    await expect(client.verifyAccessToken(validToken, { expectedAudience: 'qsystem-web' })).resolves.toMatchObject({
      sub: 'u1',
    });
    expect(jwksFetchCount).toBe(1);

    // Flood 20 unknown kids -> cooldown & negative cache must block repeated JWKS fetches
    for (let i = 0; i < 20; i++) {
      const unknownToken = createSignedJwt(
        { iss: issuer, sub: 'u1', aud: 'qsystem-web', iat: now, exp: now + 300 },
        privatePem,
        `unknown-kid-${i}`,
      );
      await expect(client.verifyAccessToken(unknownToken)).rejects.toMatchObject({ code: 'KEY_NOT_FOUND' });
    }
    // Must stay at 1 (no forced refetch during 30s cooldown after initial fetch)
    expect(jwksFetchCount).toBe(1);

    // Outage with NO cached JWKS fails closed with JWKS_FAILED
    const outageFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === `${issuer}/.well-known/jwks.json`) {
        return new Response('Service Unavailable', { status: 503 });
      }
      return baseFetch(input, init);
    }) as typeof fetch;

    const outageClient = new QSystemSsoClient({
      issuer,
      clientId: 'qsystem-web',
      redirectUri: 'https://qsystem.test/auth/sso/callback',
      fetchImpl: outageFetch,
    });
    await expect(outageClient.verifyAccessToken(validToken)).rejects.toMatchObject({ code: 'JWKS_FAILED' });
  });

  it('rejects ID tokens with typ=ID or nonce in verifyAccessToken, enforces expectedAudience, and requires jti on logout token', async () => {
    const client = new QSystemSsoClient({
      issuer,
      clientId: 'qsystem-web',
      redirectUri: 'https://qsystem.test/auth/sso/callback',
      fetchImpl: createMockFetch(),
    });
    const now = Math.floor(Date.now() / 1000);

    // Header typ=ID
    const headerTypId = createSignedJwt(
      { iss: issuer, sub: 'u1', aud: 'qsystem-web', iat: now, exp: now + 300 },
      privatePem,
      'key-1',
      { typ: 'ID' },
    );
    await expect(
      client.verifyAccessToken(headerTypId, { expectedAudience: 'qsystem-web' }),
    ).rejects.toMatchObject({ code: 'TOKEN_SUBSTITUTION' });

    // Payload typ=ID (Keycloak ID token format)
    const payloadTypId = createSignedJwt(
      { iss: issuer, sub: 'u1', aud: 'qsystem-web', typ: 'ID', iat: now, exp: now + 300 },
      privatePem,
    );
    await expect(
      client.verifyAccessToken(payloadTypId, { expectedAudience: 'qsystem-web' }),
    ).rejects.toMatchObject({ code: 'TOKEN_SUBSTITUTION' });

    // Nonce present in access token
    const nonceToken = createSignedJwt(
      { iss: issuer, sub: 'u1', aud: 'qsystem-web', nonce: 'oidc-nonce-1', iat: now, exp: now + 300 },
      privatePem,
    );
    await expect(
      client.verifyAccessToken(nonceToken, { expectedAudience: 'qsystem-web' }),
    ).rejects.toMatchObject({ code: 'TOKEN_SUBSTITUTION' });

    // Audience mismatch
    const wrongAudToken = createSignedJwt(
      { iss: issuer, sub: 'u1', aud: 'demo-crm', iat: now, exp: now + 300 },
      privatePem,
    );
    await expect(
      client.verifyAccessToken(wrongAudToken, { expectedAudience: 'qsystem-web' }),
    ).rejects.toMatchObject({ code: 'INVALID_AUDIENCE' });

    // Back-channel logout token missing jti
    const logoutWithoutJti = createSignedJwt(
      {
        iss: issuer,
        sub: 'sso-user-1',
        sid: 'sid-1',
        aud: 'qsystem-web',
        iat: now,
        exp: now + 120,
        events: { 'http://schemas.openid.net/event/backchannel-logout': {} },
      },
      privatePem,
    );
    await expect(client.verifyBackchannelLogoutToken(logoutWithoutJti)).rejects.toMatchObject({
      code: 'INVALID_LOGOUT_TOKEN',
    });
  });

  it('honors jwksRefreshCooldownMs during stale-window outages instead of hammering down IdP on every call', async () => {
    let jwksFetchCount = 0;
    let idpDown = false;
    const baseFetch = createMockFetch();
    const flakyFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === `${issuer}/.well-known/jwks.json`) {
        jwksFetchCount++;
        if (idpDown) {
          return new Response('Service Unavailable', { status: 503 });
        }
      }
      return baseFetch(input, init);
    }) as typeof fetch;

    const client = new QSystemSsoClient({
      issuer,
      clientId: 'qsystem-web',
      redirectUri: 'https://qsystem.test/auth/sso/callback',
      fetchImpl: flakyFetch,
      cacheTtlMs: 50,
      jwksRefreshCooldownMs: 30_000,
      staleWindowMs: 30 * 60 * 1000,
    });

    const now = Math.floor(Date.now() / 1000);
    const validToken = createSignedJwt(
      { iss: issuer, sub: 'u1', aud: 'qsystem-web', iat: now, exp: now + 300 },
      privatePem,
      'key-1',
    );

    // 1. Warm JWKS cache
    await expect(client.verifyAccessToken(validToken, { expectedAudience: 'qsystem-web' })).resolves.toMatchObject({
      sub: 'u1',
    });
    expect(jwksFetchCount).toBe(1);

    // 2. Wait for cacheTtlMs (50ms) to expire while IdP goes down
    await new Promise((resolve) => setTimeout(resolve, 75));
    idpDown = true;

    // 3. Call verifyAccessToken 10 times during stale-window outage -> only 1 retry allowed within 30s cooldown
    for (let i = 0; i < 10; i++) {
      await expect(client.verifyAccessToken(validToken, { expectedAudience: 'qsystem-web' })).resolves.toMatchObject({
        sub: 'u1',
      });
    }
    expect(jwksFetchCount).toBe(2);
  });

  it('rejects valid RS256 RFC 8962 logout_token (typ=logout+jwt or events claim) passed to verifyAccessToken', async () => {
    const client = new QSystemSsoClient({
      issuer,
      clientId: 'qsystem-web',
      redirectUri: 'https://qsystem.test/auth/sso/callback',
      fetchImpl: createMockFetch(),
    });
    const now = Math.floor(Date.now() / 1000);

    // 1. Standard RFC 8962 logout_token with header typ=logout+jwt + events claim
    const logoutWithHeaderTyp = createSignedJwt(
      {
        iss: issuer,
        sub: 'sso-user-1',
        sid: 'sid-logout-1',
        aud: 'qsystem-web',
        iat: now,
        exp: now + 120,
        jti: 'jti-logout-sub-1',
        events: { 'http://schemas.openid.net/event/backchannel-logout': {} },
      },
      privatePem,
      'key-1',
      { typ: 'logout+jwt' },
    );
    await expect(
      client.verifyAccessToken(logoutWithHeaderTyp, { expectedAudience: 'qsystem-web' }),
    ).rejects.toMatchObject({ code: 'TOKEN_SUBSTITUTION' });

    // 2. Logout token with standard JWT header typ but events claim in body
    const logoutWithEventsOnly = createSignedJwt(
      {
        iss: issuer,
        sub: 'sso-user-1',
        sid: 'sid-logout-2',
        aud: 'qsystem-web',
        iat: now,
        exp: now + 120,
        jti: 'jti-logout-sub-2',
        events: { 'http://schemas.openid.net/event/backchannel-logout': {} },
      },
      privatePem,
      'key-1',
    );
    await expect(
      client.verifyAccessToken(logoutWithEventsOnly, { expectedAudience: 'qsystem-web' }),
    ).rejects.toMatchObject({ code: 'TOKEN_SUBSTITUTION' });

    // 3. Payload typ=LOGOUT+JWT (case-insensitive)
    const logoutWithBodyTyp = createSignedJwt(
      {
        iss: issuer,
        sub: 'sso-user-1',
        aud: 'qsystem-web',
        typ: 'LOGOUT+JWT',
        iat: now,
        exp: now + 120,
      },
      privatePem,
      'key-1',
    );
    await expect(
      client.verifyAccessToken(logoutWithBodyTyp, { expectedAudience: 'qsystem-web' }),
    ).rejects.toMatchObject({ code: 'TOKEN_SUBSTITUTION' });
  });

  it('recovers immediately after jwksRefreshCooldownMs when key rotation occurs inside cooldown (no 60s outage)', async () => {
    const rotatedPair = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const rotatedPublicJwk = rotatedPair.publicKey.export({ format: 'jwk' }) as {
      kty: 'RSA';
      n: string;
      e: string;
    };
    const rotatedPrivatePem = rotatedPair.privateKey
      .export({ type: 'pkcs8', format: 'pem' })
      .toString();

    let rotated = false;
    let jwksFetchCount = 0;
    const baseFetch = createMockFetch();
    const rotatingFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === `${issuer}/.well-known/jwks.json`) {
        jwksFetchCount++;
        const keys = rotated
          ? [
              { kty: 'RSA', use: 'sig', alg: 'RS256', kid: 'key-1', n: publicJwk.n, e: publicJwk.e },
              {
                kty: 'RSA',
                use: 'sig',
                alg: 'RS256',
                kid: 'key-2',
                n: rotatedPublicJwk.n,
                e: rotatedPublicJwk.e,
              },
            ]
          : [{ kty: 'RSA', use: 'sig', alg: 'RS256', kid: 'key-1', n: publicJwk.n, e: publicJwk.e }];
        return new Response(JSON.stringify({ keys }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return baseFetch(input, init);
    }) as typeof fetch;

    const client = new QSystemSsoClient({
      issuer,
      clientId: 'qsystem-web',
      redirectUri: 'https://qsystem.test/auth/sso/callback',
      fetchImpl: rotatingFetch,
      jwksRefreshCooldownMs: 80,
      unknownKidTtlMs: 60_000,
    });

    const now = Math.floor(Date.now() / 1000);
    const key1Token = createSignedJwt(
      { iss: issuer, sub: 'u1', aud: 'qsystem-web', iat: now, exp: now + 300 },
      privatePem,
      'key-1',
    );
    const key2Token = createSignedJwt(
      { iss: issuer, sub: 'u1', aud: 'qsystem-web', iat: now, exp: now + 300 },
      rotatedPrivatePem,
      'key-2',
    );

    // 1. Warm JWKS cache with key-1
    await expect(client.verifyAccessToken(key1Token, { expectedAudience: 'qsystem-web' })).resolves.toMatchObject({
      sub: 'u1',
    });
    expect(jwksFetchCount).toBe(1);

    // 2. Rotate IdP keys to include key-2 while STILL inside 80ms cooldown
    rotated = true;
    await expect(client.verifyAccessToken(key2Token, { expectedAudience: 'qsystem-web' })).rejects.toMatchObject({
      code: 'KEY_NOT_FOUND',
    });
    expect(jwksFetchCount).toBe(1);

    // 3. Immediately after 80ms cooldown elapses (well before 60s unknownKidTtlMs), key-2 MUST verify!
    await new Promise((resolve) => setTimeout(resolve, 110));
    await expect(client.verifyAccessToken(key2Token, { expectedAudience: 'qsystem-web' })).resolves.toMatchObject({
      sub: 'u1',
    });
    expect(jwksFetchCount).toBe(2);
  });
});
