import { generatePkcePair } from './pkce';
import { assertJwtClaims, decodeJwt, verifyRs256Signature } from './jwt-verify';
import {
  SsoClientError,
  type AuthorizationRequestResult,
  type BackchannelLogoutClaims,
  type JwksDocument,
  type OidcDiscoveryDocument,
  type OidcIdTokenClaims,
  type OidcTokenResponse,
  type OidcUserInfo,
  type RsaJwk,
  type SsoClientConfig,
} from './types';

const BACKCHANNEL_LOGOUT_EVENT = 'http://schemas.openid.net/event/backchannel-logout';

export class QSystemSsoClient {
  private readonly issuer: string;
  private readonly clientId: string;
  private readonly clientSecret?: string;
  private readonly redirectUri: string;
  private readonly scopes: string[];
  private readonly postLogoutRedirectUri?: string;
  private readonly clockToleranceSeconds: number;
  private readonly cacheTtlMs: number;
  private readonly fetchImpl: typeof fetch;

  private discoveryCache?: { doc: OidcDiscoveryDocument; expiresAt: number };
  private jwksCache?: { doc: JwksDocument; expiresAt: number };

  constructor(config: SsoClientConfig) {
    if (!config.issuer?.trim()) {
      throw new SsoClientError('INVALID_CONFIG', 'issuer is required');
    }
    if (!config.clientId?.trim()) {
      throw new SsoClientError('INVALID_CONFIG', 'clientId is required');
    }
    if (!config.redirectUri?.trim()) {
      throw new SsoClientError('INVALID_CONFIG', 'redirectUri is required');
    }
    this.issuer = config.issuer.trim().replace(/\/+$/, '');
    this.clientId = config.clientId.trim();
    this.clientSecret = config.clientSecret?.trim() || undefined;
    this.redirectUri = config.redirectUri.trim();
    this.scopes = config.scopes?.length ? config.scopes : ['openid', 'profile', 'email'];
    this.postLogoutRedirectUri = config.postLogoutRedirectUri?.trim() || undefined;
    this.clockToleranceSeconds = config.clockToleranceSeconds ?? 60;
    this.cacheTtlMs = config.cacheTtlMs ?? 5 * 60 * 1000;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  async discover(forceRefresh = false): Promise<OidcDiscoveryDocument> {
    if (!forceRefresh && this.discoveryCache && this.discoveryCache.expiresAt > Date.now()) {
      return this.discoveryCache.doc;
    }
    const url = `${this.issuer}/.well-known/openid-configuration`;
    const res = await this.fetchImpl(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      throw new SsoClientError(
        'DISCOVERY_FAILED',
        `OIDC discovery failed with status ${res.status}`,
        res.status,
      );
    }
    const doc = (await res.json()) as OidcDiscoveryDocument;
    if (!doc.issuer || !doc.authorization_endpoint || !doc.token_endpoint || !doc.jwks_uri) {
      throw new SsoClientError('DISCOVERY_INVALID', 'OIDC discovery document is missing required fields');
    }
    this.discoveryCache = { doc, expiresAt: Date.now() + this.cacheTtlMs };
    return doc;
  }

  async getJwks(forceRefresh = false): Promise<JwksDocument> {
    if (!forceRefresh && this.jwksCache && this.jwksCache.expiresAt > Date.now()) {
      return this.jwksCache.doc;
    }
    const discovery = await this.discover();
    const res = await this.fetchImpl(discovery.jwks_uri, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      throw new SsoClientError('JWKS_FAILED', `JWKS fetch failed with status ${res.status}`, res.status);
    }
    const doc = (await res.json()) as JwksDocument;
    if (!Array.isArray(doc.keys)) {
      throw new SsoClientError('JWKS_INVALID', 'JWKS response does not contain a keys array');
    }
    this.jwksCache = { doc, expiresAt: Date.now() + this.cacheTtlMs };
    return doc;
  }

  private async findSigningKey(kid?: string): Promise<RsaJwk> {
    let jwks = await this.getJwks(false);
    let key = kid ? jwks.keys.find((k) => k.kid === kid) : jwks.keys[0];
    if (!key) {
      jwks = await this.getJwks(true);
      key = kid ? jwks.keys.find((k) => k.kid === kid) : jwks.keys[0];
    }
    if (!key) {
      throw new SsoClientError('KEY_NOT_FOUND', `No matching signing key found for kid=${kid ?? '<none>'}`);
    }
    return key;
  }

  async createAuthorizationRequest(options?: {
    redirectUri?: string;
    scopes?: string[];
    prompt?: 'none' | 'login' | 'consent';
    loginHint?: string;
    state?: string;
    nonce?: string;
  }): Promise<AuthorizationRequestResult> {
    const discovery = await this.discover();
    const pkce = generatePkcePair();
    const state = options?.state ?? pkce.state;
    const nonce = options?.nonce ?? pkce.nonce;

    const url = new URL(discovery.authorization_endpoint);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', this.clientId);
    url.searchParams.set('redirect_uri', options?.redirectUri ?? this.redirectUri);
    url.searchParams.set('scope', (options?.scopes ?? this.scopes).join(' '));
    url.searchParams.set('state', state);
    url.searchParams.set('nonce', nonce);
    url.searchParams.set('code_challenge', pkce.codeChallenge);
    url.searchParams.set('code_challenge_method', pkce.codeChallengeMethod);
    if (options?.prompt) url.searchParams.set('prompt', options.prompt);
    if (options?.loginHint) url.searchParams.set('login_hint', options.loginHint);

    return {
      url: url.toString(),
      state,
      nonce,
      codeVerifier: pkce.codeVerifier,
      codeChallenge: pkce.codeChallenge,
    };
  }

  async exchangeCode(params: {
    code: string;
    codeVerifier: string;
    redirectUri?: string;
    expectedNonce?: string;
  }): Promise<{ tokens: OidcTokenResponse; claims?: OidcIdTokenClaims }> {
    const discovery = await this.discover();
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code: params.code,
      redirect_uri: params.redirectUri ?? this.redirectUri,
      client_id: this.clientId,
      code_verifier: params.codeVerifier,
    });
    if (this.clientSecret) {
      body.set('client_secret', this.clientSecret);
    }

    const res = await this.fetchImpl(discovery.token_endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: body.toString(),
    });
    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw new SsoClientError(
        String(payload.error ?? 'TOKEN_EXCHANGE_FAILED'),
        String(payload.error_description ?? `Token exchange failed (${res.status})`),
        res.status,
      );
    }

    const tokens = payload as unknown as OidcTokenResponse;
    let claims: OidcIdTokenClaims | undefined;
    if (tokens.id_token) {
      claims = await this.verifyIdToken(tokens.id_token, {
        expectedNonce: params.expectedNonce,
      });
    }
    return { tokens, claims };
  }

  async refreshTokens(refreshToken: string): Promise<OidcTokenResponse> {
    const discovery = await this.discover();
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: this.clientId,
    });
    if (this.clientSecret) {
      body.set('client_secret', this.clientSecret);
    }
    const res = await this.fetchImpl(discovery.token_endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: body.toString(),
    });
    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw new SsoClientError(
        String(payload.error ?? 'REFRESH_FAILED'),
        String(payload.error_description ?? `Token refresh failed (${res.status})`),
        res.status,
      );
    }
    return payload as unknown as OidcTokenResponse;
  }

  async fetchUserInfo(accessToken: string): Promise<OidcUserInfo> {
    const discovery = await this.discover();
    const res = await this.fetchImpl(discovery.userinfo_endpoint, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new SsoClientError('USERINFO_FAILED', `UserInfo failed with status ${res.status}`, res.status);
    }
    return (await res.json()) as OidcUserInfo;
  }

  async revokeToken(token: string, tokenTypeHint?: 'access_token' | 'refresh_token'): Promise<void> {
    const discovery = await this.discover();
    if (!discovery.revocation_endpoint) return;
    const body = new URLSearchParams({
      token,
      client_id: this.clientId,
    });
    if (this.clientSecret) body.set('client_secret', this.clientSecret);
    if (tokenTypeHint) body.set('token_type_hint', tokenTypeHint);
    const res = await this.fetchImpl(discovery.revocation_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!res.ok) {
      throw new SsoClientError('REVOKE_FAILED', `Token revocation failed (${res.status})`, res.status);
    }
  }

  async buildLogoutUrl(options?: {
    idTokenHint?: string;
    postLogoutRedirectUri?: string;
    state?: string;
  }): Promise<string> {
    const discovery = await this.discover();
    const endpoint = discovery.end_session_endpoint ?? `${this.issuer}/oauth/logout`;
    const url = new URL(endpoint);
    url.searchParams.set('client_id', this.clientId);
    if (options?.idTokenHint) url.searchParams.set('id_token_hint', options.idTokenHint);
    const postLogout = options?.postLogoutRedirectUri ?? this.postLogoutRedirectUri;
    if (postLogout) url.searchParams.set('post_logout_redirect_uri', postLogout);
    if (options?.state) url.searchParams.set('state', options.state);
    return url.toString();
  }

  async verifyIdToken(
    idToken: string,
    options?: { expectedNonce?: string },
  ): Promise<OidcIdTokenClaims> {
    const decoded = decodeJwt<OidcIdTokenClaims>(idToken);
    const key = await this.findSigningKey(decoded.header.kid);
    if (!verifyRs256Signature(decoded, key)) {
      throw new SsoClientError('INVALID_SIGNATURE', 'ID token RS256 signature verification failed');
    }
    assertJwtClaims(decoded.payload, {
      expectedIssuer: this.issuer,
      expectedAudience: this.clientId,
      expectedNonce: options?.expectedNonce,
      clockToleranceSeconds: this.clockToleranceSeconds,
    });
    return decoded.payload;
  }

  async verifyAccessToken(
    accessToken: string,
    options?: { expectedAudience?: string },
  ): Promise<OidcIdTokenClaims> {
    const decoded = decodeJwt<OidcIdTokenClaims>(accessToken);
    if (decoded.payload.token_use === 'id') {
      throw new SsoClientError('TOKEN_SUBSTITUTION', 'ID token cannot be used as an API access token');
    }
    const key = await this.findSigningKey(decoded.header.kid);
    if (!verifyRs256Signature(decoded, key)) {
      throw new SsoClientError('INVALID_SIGNATURE', 'Access token RS256 signature verification failed');
    }
    assertJwtClaims(decoded.payload, {
      expectedIssuer: this.issuer,
      expectedAudience: options?.expectedAudience,
      clockToleranceSeconds: this.clockToleranceSeconds,
    });
    return decoded.payload;
  }

  async introspectToken(token: string): Promise<{ active: boolean; [key: string]: unknown }> {
    const discovery = await this.discover();
    const endpoint = discovery.introspection_endpoint ?? `${this.issuer}/oauth/introspect`;
    const body = new URLSearchParams({ token, client_id: this.clientId });
    if (this.clientSecret) body.set('client_secret', this.clientSecret);
    const res = await this.fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: body.toString(),
    });
    if (!res.ok) {
      throw new SsoClientError('INTROSPECT_FAILED', `Introspection failed (${res.status})`, res.status);
    }
    return (await res.json()) as { active: boolean; [key: string]: unknown };
  }

  async verifyBackchannelLogoutToken(logoutToken: string): Promise<BackchannelLogoutClaims> {
    const decoded = decodeJwt<BackchannelLogoutClaims>(logoutToken);
    const key = await this.findSigningKey(decoded.header.kid);
    if (!verifyRs256Signature(decoded, key)) {
      throw new SsoClientError('INVALID_SIGNATURE', 'Logout token RS256 signature verification failed');
    }
    assertJwtClaims(decoded.payload as unknown as Record<string, unknown>, {
      expectedIssuer: this.issuer,
      expectedAudience: this.clientId,
      clockToleranceSeconds: this.clockToleranceSeconds,
    });
    const events = decoded.payload.events;
    if (!events || typeof events !== 'object' || !(BACKCHANNEL_LOGOUT_EVENT in events)) {
      throw new SsoClientError('INVALID_LOGOUT_TOKEN', 'Missing backchannel-logout event claim');
    }
    if (!decoded.payload.sub && !decoded.payload.sid) {
      throw new SsoClientError('INVALID_LOGOUT_TOKEN', 'Logout token must contain sub or sid');
    }
    if ('nonce' in (decoded.payload as unknown as Record<string, unknown>)) {
      throw new SsoClientError('INVALID_LOGOUT_TOKEN', 'Logout token must not contain nonce');
    }
    return decoded.payload;
  }
}
