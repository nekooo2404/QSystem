export interface SsoRuntimeConfig {
  port: number;
  issuer: string;
  ssoWebUrl: string;
  corsOrigins: string[];
  sessionCookieName: string;
  // Enterprise Balanced Defaults (Section 4.1)
  authCodeTtlSeconds: number;
  accessTokenTtlSeconds: number;
  idTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  passwordResetTtlSeconds: number;
  sessionIdleSeconds: number;
  sessionAbsoluteSeconds: number;
  adminIdleSeconds: number;
  stepUpFreshnessSeconds: number;
  maxConcurrentSessions: number;
  maxFailedLogins: number;
  lockoutDurationSeconds: number;
  maxOtpAttempts: number;
  interactionTtlSeconds: number;
  cookieSecure: boolean;
  scimBearerToken?: string;
  metricsAuthToken?: string;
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
    authCodeTtlSeconds: Number(env.SSO_AUTH_CODE_TTL_SECONDS ?? 90),
    accessTokenTtlSeconds: Number(env.SSO_ACCESS_TOKEN_TTL_SECONDS ?? 60 * 10),
    idTokenTtlSeconds: Number(env.SSO_ID_TOKEN_TTL_SECONDS ?? 60 * 10),
    refreshTokenTtlSeconds: Number(env.SSO_REFRESH_TOKEN_TTL_SECONDS ?? 60 * 60 * 24 * 7),
    passwordResetTtlSeconds: Number(env.SSO_PASSWORD_RESET_TTL_SECONDS ?? 60 * 15),
    sessionIdleSeconds: Number(env.SSO_SESSION_IDLE_SECONDS ?? 60 * 30),
    sessionAbsoluteSeconds: Number(env.SSO_SESSION_ABSOLUTE_SECONDS ?? 60 * 60 * 12),
    adminIdleSeconds: Number(env.SSO_ADMIN_IDLE_SECONDS ?? 60 * 15),
    stepUpFreshnessSeconds: Number(env.SSO_STEP_UP_FRESHNESS_SECONDS ?? 60 * 10),
    maxConcurrentSessions: Number(env.SSO_MAX_CONCURRENT_SESSIONS ?? 5),
    maxFailedLogins: Number(env.SSO_MAX_FAILED_LOGINS ?? 5),
    lockoutDurationSeconds: Number(env.SSO_LOCKOUT_DURATION_SECONDS ?? 60 * 15),
    maxOtpAttempts: Number(env.SSO_MAX_OTP_ATTEMPTS ?? 5),
    interactionTtlSeconds: Number(env.SSO_INTERACTION_TTL_SECONDS ?? 60 * 10),
    cookieSecure:
      env.SSO_COOKIE_SECURE === 'true' ||
      (env.NODE_ENV === 'production' && env.SSO_COOKIE_SECURE !== 'false'),
    scimBearerToken: env.SSO_SCIM_TOKEN?.trim() || undefined,
    metricsAuthToken: env.SSO_METRICS_TOKEN?.trim() || undefined,
  };
}
