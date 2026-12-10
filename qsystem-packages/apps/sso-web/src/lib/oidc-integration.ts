export interface OidcDiscoveryMeta {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint: string;
  jwks_uri: string;
  revocation_endpoint?: string;
  end_session_endpoint?: string;
  scopes_supported?: string[];
}

export interface MultiAppClientSummary {
  clientId: string;
  name: string;
  redirectUris: string[];
  postLogoutRedirectUris: string[];
  allowedScopes: string[];
  isConfidential?: boolean;
}

export function resolvePublicIssuer(discovery: OidcDiscoveryMeta | null): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    // Prefer public browser origin when issuer points to internal container hostname
    if (!discovery?.issuer || /^https?:\/\/(sso-api|localhost|127\.0\.0\.1)(:\d+)?/i.test(discovery.issuer)) {
      return window.location.origin;
    }
  }
  return discovery?.issuer || (typeof window !== 'undefined' ? window.location.origin : '');
}

export function buildIntegrationEnvSnippet(
  client: MultiAppClientSummary,
  discovery: OidcDiscoveryMeta | null,
): string {
  const issuer = resolvePublicIssuer(discovery);
  const redirect = client.redirectUris[0] ?? 'https://app.congty.vn/auth/callback';
  const postLogout = client.postLogoutRedirectUris[0] ?? 'https://app.congty.vn/login';
  const scopes = (client.allowedScopes.length ? client.allowedScopes : ['openid', 'profile', 'email']).join(' ');

  const lines = [
    `# Cấu hình OIDC cho ứng dụng: ${client.name}`,
    `OIDC_ISSUER=${issuer}`,
    `OIDC_DISCOVERY_URL=${issuer}/.well-known/openid-configuration`,
    `OIDC_CLIENT_ID=${client.clientId}`,
    client.isConfidential !== false
      ? `OIDC_CLIENT_SECRET=<dan_client_secret_cua_ban_vao_day>`
      : `# Public Client (SPA / Mobile) — dùng PKCE S256, không cần CLIENT_SECRET`,
    `OIDC_REDIRECT_URI=${redirect}`,
    `OIDC_POST_LOGOUT_REDIRECT_URI=${postLogout}`,
    `OIDC_SCOPES="${scopes}"`,
  ];
  return lines.join('\n');
}
