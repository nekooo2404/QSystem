export interface SsoRuntimeConfig {
  port: number;
  issuer: string;
  ssoWebUrl: string;
  corsOrigins: string[];
  sessionCookieName: string;
  sessionTtlSeconds: number;
  accessTokenTtlSeconds: number;
  idTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  authCodeTtlSeconds: number;
  interactionTtlSeconds: number;
  cookieSecure: boolean;
}

export function getSsoConfig(env: Record<string, string | undefined> = process.env): SsoRuntimeConfig {
  const port = Number(env.SSO_API_PORT ?? env.PORT ?? 4100) || 4100;
  const issuer = (env.SSO_ISSUER?.trim() || `http://localhost:${port}`).replace(/\/+$/, '');
  const ssoWebUrl = (env.SSO_WEB_URL?.trim() || 'http://localhost:3100').replace(/\/+$/, '');
  const corsOrigins = (env.SSO_CORS_ORIGINS ?? `${ssoWebUrl},http://localhost:3000`)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    port,
    issuer,
    ssoWebUrl,
    corsOrigins,
    sessionCookieName: env.SSO_SESSION_COOKIE_NAME?.trim() || 'qsystem_sso_session',
    sessionTtlSeconds: Number(env.SSO_SESSION_TTL_SECONDS ?? 60 * 60 * 24 * 7),
    accessTokenTtlSeconds: Number(env.SSO_ACCESS_TOKEN_TTL_SECONDS ?? 60 * 15),
    idTokenTtlSeconds: Number(env.SSO_ID_TOKEN_TTL_SECONDS ?? 60 * 15),
    refreshTokenTtlSeconds: Number(env.SSO_REFRESH_TOKEN_TTL_SECONDS ?? 60 * 60 * 24 * 30),
    authCodeTtlSeconds: Number(env.SSO_AUTH_CODE_TTL_SECONDS ?? 60 * 5),
    interactionTtlSeconds: Number(env.SSO_INTERACTION_TTL_SECONDS ?? 60 * 10),
    cookieSecure:
      env.SSO_COOKIE_SECURE === 'true' ||
      (env.NODE_ENV === 'production' && env.SSO_COOKIE_SECURE !== 'false'),
  };
}
