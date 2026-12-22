import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { QSystemSsoClient } from '@qsystem/sso-client';

export interface OidcProviderConfig {
  id: string;
  name: string;
  issuer: string;
  authorizationEndpoint: string;
  clientId: string;
  redirectUri: string;
  scopes: string[];
}

export interface PkceChallenge {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
  state: string;
  nonce: string;
}

function base64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/** Generate RFC 7636 PKCE S256 verifier/challenge along with CSRF state and OIDC nonce. */
export function generatePkceChallenge(): PkceChallenge {
  const codeVerifier = base64Url(randomBytes(32));
  const codeChallenge = base64Url(createHash('sha256').update(codeVerifier, 'utf8').digest());
  return {
    codeVerifier,
    codeChallenge,
    codeChallengeMethod: 'S256',
    state: base64Url(randomBytes(24)),
    nonce: base64Url(randomBytes(24)),
  };
}

/** Build OIDC Authorization Code + PKCE S256 redirect URL. */
export function buildOidcAuthorizationUrl(
  provider: OidcProviderConfig,
  pkce: PkceChallenge,
): string {
  const url = new URL(provider.authorizationEndpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', provider.clientId);
  url.searchParams.set('redirect_uri', provider.redirectUri);
  url.searchParams.set('scope', provider.scopes.join(' '));
  url.searchParams.set('state', pkce.state);
  url.searchParams.set('nonce', pkce.nonce);
  url.searchParams.set('code_challenge', pkce.codeChallenge);
  url.searchParams.set('code_challenge_method', pkce.codeChallengeMethod);
  return url.toString();
}

export function isSsoEnforced(env: Record<string, string | undefined> = process.env): boolean {
  return env.SSO_ENFORCED?.trim() === 'true';
}

/**
 * Break-glass emergency account allowlist (Microsoft Entra Emergency Access pattern).
 * Only accounts listed in BREAK_GLASS_EMAILS may bypass SSO_ENFORCED via POST /auth/login.
 */
export function isBreakGlassEmail(
  email: string | undefined,
  env: Record<string, string | undefined> = process.env,
): boolean {
  const normalized = email?.trim().toLowerCase();
  if (!normalized) return false;
  const raw = env.BREAK_GLASS_EMAILS ?? '';
  const allowlist = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return allowlist.includes(normalized);
}

export function getSsoTenantSlug(
  env: Record<string, string | undefined> = process.env,
): string {
  return env.SSO_TENANT_SLUG?.trim() || 'cty-b';
}

export function getSsoAppId(
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  return env.SSO_APP_ID?.trim() || undefined;
}

export function getSsoRabbitMqUrl(
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  return env.SSO_RABBITMQ_URL?.trim() || undefined;
}

let cachedSsoClientKey: string | undefined;
let cachedSsoClient: QSystemSsoClient | undefined;

export function resetSsoClientCache(): void {
  cachedSsoClientKey = undefined;
  cachedSsoClient = undefined;
}

export function createSsoClientFromEnv(
  env: Record<string, string | undefined> = process.env,
): QSystemSsoClient | null {
  const issuer = env.OIDC_ISSUER?.trim();
  const clientId = env.OIDC_CLIENT_ID?.trim();
  if (!issuer || !clientId) {
    return null;
  }
  const discoveryIssuer = env.OIDC_DISCOVERY_ISSUER?.trim() || undefined;
  const appOrigin = (env.APP_ORIGIN?.trim() || 'http://localhost:3000').replace(/\/+$/, '');
  const redirectUri = env.OIDC_REDIRECT_URI?.trim() || `${appOrigin}/api/auth/sso/callback`;
  const postLogoutRedirectUri = env.OIDC_POST_LOGOUT_REDIRECT_URI?.trim() || `${appOrigin}/login`;
  const scopes = (env.OIDC_SCOPES?.trim() || 'openid profile email')
    .split(/\s+/)
    .filter(Boolean);

  let clientSecret = env.OIDC_CLIENT_SECRET?.trim() || undefined;
  const secretFile = env.OIDC_CLIENT_SECRET_FILE?.trim();
  if (!clientSecret && secretFile) {
    try {
      clientSecret = readFileSync(secretFile, 'utf8').trim() || undefined;
    } catch {
      clientSecret = undefined;
    }
  }

  return new QSystemSsoClient({
    issuer,
    discoveryIssuer,
    clientId,
    clientSecret,
    redirectUri,
    postLogoutRedirectUri,
    scopes,
  });
}

/**
 * Returns a config-keyed cached QSystemSsoClient so JWKS caching, single-flight
 * refresh, cooldown, and unknown-kid negative caching persist across requests.
 */
export function getSsoClientFromEnv(
  env: Record<string, string | undefined> = process.env,
): QSystemSsoClient | null {
  const issuer = env.OIDC_ISSUER?.trim();
  const clientId = env.OIDC_CLIENT_ID?.trim();
  if (!issuer || !clientId) {
    return null;
  }
  const key = [
    issuer,
    env.OIDC_DISCOVERY_ISSUER?.trim() || '',
    clientId,
    env.OIDC_CLIENT_SECRET?.trim() || '',
    env.OIDC_CLIENT_SECRET_FILE?.trim() || '',
    env.OIDC_REDIRECT_URI?.trim() || '',
    env.OIDC_POST_LOGOUT_REDIRECT_URI?.trim() || '',
    env.OIDC_SCOPES?.trim() || 'openid profile email',
    env.APP_ORIGIN?.trim() || '',
  ].join('|');

  if (cachedSsoClient && cachedSsoClientKey === key) {
    return cachedSsoClient;
  }
  const created = createSsoClientFromEnv(env);
  if (!created) return null;
  cachedSsoClientKey = key;
  cachedSsoClient = created;
  return created;
}

/**
 * Discover configured Enterprise OIDC SSO providers from runtime environment.
 * Returns only public discovery metadata (never exposes client secrets).
 */
export function getConfiguredSsoProviders(
  env: Record<string, string | undefined> = process.env,
): Array<{ id: string; name: string; protocol: 'OIDC'; issuer: string }> {
  const issuer = env.OIDC_ISSUER?.trim();
  const clientId = env.OIDC_CLIENT_ID?.trim();
  if (!issuer || !clientId) {
    return [];
  }
  return [
    {
      id: (env.OIDC_PROVIDER_ID?.trim() || 'enterprise-oidc').toLowerCase(),
      name: env.OIDC_PROVIDER_NAME?.trim() || 'Enterprise SSO (OIDC)',
      protocol: 'OIDC',
      issuer,
    },
  ];
}
