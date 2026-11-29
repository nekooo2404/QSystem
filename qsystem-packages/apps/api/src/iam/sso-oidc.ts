import { createHash, randomBytes } from 'node:crypto';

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
