import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Patch,
  Post,
  Delete,
  Param,
  Query,
  Req,
  Res,
  ValidationPipe,
} from '@nestjs/common';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { SsoClientError } from '@qsystem/sso-client';
import {
  ACCESS_COOKIE,
  codedUnauthorized,
  IamService,
  REFRESH_COOKIE,
  type RequestViewer,
} from './iam.service';
import {
  ChangePasswordDto,
  LoginDto,
  UpdateAvatarDto,
  UpdateProfileDto,
  type MeResponse,
} from './dto/login.dto';
import { CurrentUser } from './current-user.decorator';
import { assertSameOriginCsrf, extractDeviceInfo } from './csrf.util';
import { Public } from './jwt-auth.guard';
import { LoginRateLimiter, loginLimitKey } from './login-rate-limit';
import { isProductionLike } from '../config/env.config';
import {
  getConfiguredSsoProviders,
  getSsoClientFromEnv,
  getSsoTenantSlug,
  isBreakGlassEmail,
  isSsoEnforced,
} from './sso-oidc';

@Controller()
export class IamController {
  // NOTE: explicit @Inject — vitest runs through esbuild, which does not emit
  // decorator metadata, so constructor-param DI needs explicit tokens.
  constructor(
    @Inject(IamService) private readonly iam: IamService,
    @Inject(LoginRateLimiter) private readonly limiter: LoginRateLimiter,
  ) {}

  private rateLimitIp(req: ExpressRequest): string {
    const baseIp = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    if (process.env.NODE_ENV !== 'test') return baseIp;
    const rawSuite = req.headers['x-test-suite-id'];
    const suiteId = Array.isArray(rawSuite) ? rawSuite[0] : rawSuite;
    if (typeof suiteId === 'string' && suiteId.trim().length > 0) {
      return `suite:${suiteId.trim()}:${baseIp}`;
    }
    return baseIp;
  }

  private wantsCookieOnlyTransport(req: ExpressRequest): boolean {
    const raw = req.headers['x-auth-transport'];
    const val = Array.isArray(raw) ? raw[0] : raw;
    return typeof val === 'string' && val.trim().toLowerCase() === 'cookie';
  }

  private extractBearerToken(req: ExpressRequest): string | undefined {
    const header = req.headers.authorization;
    if (typeof header === 'string' && header.startsWith('Bearer ') && header.length > 7) {
      return header.slice(7).trim();
    }
    return undefined;
  }

  @Public()
  @Post('auth/login')
  @HttpCode(201)
  async login(
    @Body() body: LoginDto,
    @Req() req: ExpressRequest,
    @Res({ passthrough: true }) res: ExpressResponse,
  ): Promise<{ accessToken: string } | { authenticated: true }> {
    const ip = this.rateLimitIp(req);
    const email = (body?.email ?? '').trim().toLowerCase();
    const ssoActiveAndEnforced = isSsoEnforced() && getConfiguredSsoProviders().length > 0;
    const isBreakGlass = ssoActiveAndEnforced && isBreakGlassEmail(email);

    if (ssoActiveAndEnforced && !isBreakGlass) {
      throw new HttpException(
        {
          code: 'SSO_REQUIRED',
          message:
            'Hệ thống đang bắt buộc đăng nhập qua QSystem SSO. Chỉ tài khoản quản trị khẩn cấp (Break-Glass) mới được phép dùng mật khẩu trực tiếp.',
        },
        HttpStatus.FORBIDDEN,
      );
    }

    if (isBreakGlass) {
      console.warn(
        JSON.stringify({
          level: 'warn',
          severity: 'CRITICAL',
          event: 'BREAK_GLASS_LOGIN_ATTEMPT',
          email,
          ip,
          timestamp: new Date().toISOString(),
        }),
      );
    }

    const accountKey = loginLimitKey(ip, body?.email ?? '');
    // Strict per-IP bucket: every attempt consumes, so spraying guesses across
    // emails from one IP trips 5/min; the per-account bucket protects other
    // users behind the same NAT from one account's failures. acquire() records
    // the attempt and decides inside one tx, so parallel requests can't all
    // pass before any of them is counted.
    if (!(await this.limiter.acquire(ip, accountKey))) {
      throw new HttpException(
        { code: 'RATE_LIMITED', message: 'Too many login attempts, try again later' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    try {
      const out = await this.iam.login(
        body?.email ?? '',
        body?.password ?? '',
        res,
        body?.remember ?? true,
        extractDeviceInfo(req),
      );
      await this.limiter.clearFailures(accountKey);
      return this.wantsCookieOnlyTransport(req) ? { authenticated: true } : out;
    } catch (err) {
      // Only failures consume the per-account budget; a success clears it.
      if (
        err instanceof HttpException &&
        err.getStatus() === HttpStatus.UNAUTHORIZED
      ) {
        await this.limiter.recordFailure(accountKey);
      }
      throw err;
    }
  }

  @Public()
  @Post('auth/refresh')
  @HttpCode(201)
  async refresh(
    @Req() req: ExpressRequest,
    @Res({ passthrough: true }) res: ExpressResponse,
  ): Promise<{ accessToken: string } | { authenticated: true }> {
    assertSameOriginCsrf(req);
    const raw = (req.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE];
    const out = await this.iam.refresh(raw, res, extractDeviceInfo(req));
    return this.wantsCookieOnlyTransport(req) ? { authenticated: true } : out;
  }

  // Public-idempotent: always 200, even with no cookie. Chosen over a
  // guard-optional route so logout never 401s on an expired access token.
  @Public()
  @Post('auth/logout')
  @HttpCode(200)
  async logout(
    @Req() req: ExpressRequest,
    @Res({ passthrough: true }) res: ExpressResponse,
  ): Promise<{ ok: true; ssoLogoutUrl?: string }> {
    assertSameOriginCsrf(req);
    const cookies = (req.cookies as Record<string, string> | undefined) ?? {};
    const raw = cookies[REFRESH_COOKIE];
    const accessToken = cookies[ACCESS_COOKIE] ?? this.extractBearerToken(req);
    const idTokenHint = cookies['qsystem_sso_id_token'];
    await this.iam.logout(raw, res, accessToken);
    const cookieSecure = isProductionLike() && process.env.COOKIE_SECURE !== 'false';
    res.clearCookie('qsystem_sso_id_token', {
      httpOnly: true,
      secure: cookieSecure,
      sameSite: 'lax',
      path: '/',
    });
    res.clearCookie('qsystem_sso_tx', {
      httpOnly: true,
      secure: cookieSecure,
      sameSite: 'lax',
      path: '/',
    });
    res.cookie('qsystem_logged_out', '1', {
      httpOnly: false,
      secure: cookieSecure,
      sameSite: 'lax',
      path: '/',
      maxAge: 24 * 60 * 60 * 1000,
    });

    const client = getSsoClientFromEnv();
    if (client) {
      try {
        const appOrigin = this.resolvePublicAppOrigin(req);
        const postLogoutRedirectUri = `${appOrigin}/login?logged_out=1`;
        const rawLogoutUrl = await client.buildLogoutUrl({
          idTokenHint: idTokenHint?.trim() || undefined,
          postLogoutRedirectUri,
        });
        return { ok: true, ssoLogoutUrl: this.rewriteToPublicSsoUrl(rawLogoutUrl) };
      } catch {
        // Local session is already revoked; fall back cleanly if IdP discovery is unavailable.
      }
    }
    return { ok: true };
  }

  @Get('me')
  async me(@CurrentUser() user: RequestViewer | undefined): Promise<MeResponse> {
    return this.iam.me(user);
  }

  @Patch('me')
  async updateProfile(
    @CurrentUser() user: RequestViewer | undefined,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, expectedType: UpdateProfileDto }))
    body: UpdateProfileDto,
  ): Promise<{ name: string }> {
    return this.iam.updateProfile(user, body.name);
  }

  @Patch('me/password')
  async changePassword(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: ChangePasswordDto,
    @Res({ passthrough: true }) res: ExpressResponse,
  ): Promise<{ ok: true }> {
    await this.iam.changePassword(user, body.oldPassword, body.newPassword);
    this.iam.clearRefreshCookie(res);
    return { ok: true };
  }

  @Patch('me/avatar')
  async updateAvatar(
    @CurrentUser() user: RequestViewer | undefined,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, expectedType: UpdateAvatarDto }))
    body: UpdateAvatarDto,
  ): Promise<{ avatarUrl: string | null }> {
    return this.iam.updateAvatar(user, body?.avatarUrl ?? null);
  }

  @Get('auth/sessions')
  async listSessions(
    @CurrentUser() user: RequestViewer | undefined,
    @Req() req: ExpressRequest,
  ) {
    const raw = (req.cookies as Record<string, string> | undefined)?.refresh_token;
    return this.iam.listSessions(user, raw);
  }

  @Delete('auth/sessions/:id')
  @HttpCode(204)
  async revokeSession(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ): Promise<void> {
    await this.iam.revokeSession(user, id);
  }

  /** Public discovery of configured Enterprise OIDC SSO providers & MFA readiness. */
  @Public()
  @Get(['api/v1/auth/sso/providers', 'auth/sso/providers'])
  listSsoProviders() {
    const providers = getConfiguredSsoProviders().map((p) => ({
      ...p,
      loginUrl: '/api/auth/sso/login',
    }));
    return {
      providers,
      ssoEnforced: providers.length > 0 && isSsoEnforced(),
      mfa: {
        totpSupported: true,
        recoveryCodesSupported: true,
      },
    };
  }

  private resolvePublicAppOrigin(req: ExpressRequest, requestedOrigin?: string): string {
    const allowedOrigins = new Set<string>([
      'https://qsystem.is-local.org',
      'https://192.168.1.102',
      'https://103.75.185.136',
      'http://localhost:3000',
    ]);
    for (const raw of [process.env.APP_ORIGIN ?? '', process.env.CORS_ORIGINS ?? '']) {
      for (const entry of raw.split(',')) {
        const cleaned = entry.trim().replace(/\/+$/, '');
        if (cleaned) allowedOrigins.add(cleaned);
      }
    }

    if (requestedOrigin?.trim()) {
      try {
        const parsedOrigin = new URL(requestedOrigin.trim()).origin.replace(/\/+$/, '');
        if (allowedOrigins.has(parsedOrigin)) {
          return parsedOrigin;
        }
      } catch {
        // ignore invalid origin
      }
    }

    const trustProxy = process.env.TRUST_PROXY?.trim() === 'true';
    const forwardedHost = trustProxy
      ? req.get('x-forwarded-host')?.split(',')[0]?.trim()
      : undefined;
    const forwardedProto = trustProxy
      ? req.get('x-forwarded-proto')?.split(',')[0]?.trim()
      : undefined;
    if (forwardedHost && !/^(api|web|localhost|127\.0\.0\.1)(:\d+)?$/i.test(forwardedHost)) {
      const proto = forwardedProto || req.protocol || 'https';
      return `${proto}://${forwardedHost}`.replace(/\/+$/, '');
    }
    const referer = req.get('referer')?.trim();
    if (referer) {
      try {
        return new URL(referer).origin.replace(/\/+$/, '');
      } catch {
        // ignore invalid referer
      }
    }
    const host = req.get('host')?.trim();
    if (host && !/^(api|web)(:\d+)?$/i.test(host)) {
      const proto = forwardedProto || req.protocol || 'https';
      return `${proto}://${host}`.replace(/\/+$/, '');
    }
    return (process.env.APP_ORIGIN?.trim() || 'http://localhost:3000').replace(/\/+$/, '');
  }

  private rewriteToPublicSsoUrl(rawUrl: string): string {
    const publicSsoRaw = process.env.OIDC_PUBLIC_URL?.trim().replace(/\/+$/, '');
    if (publicSsoRaw === 'same-origin') {
      const parsed = new URL(rawUrl);
      return `${parsed.pathname}${parsed.search}`;
    }
    if (publicSsoRaw) {
      const parsed = new URL(rawUrl);
      return `${publicSsoRaw}${parsed.pathname}${parsed.search}`;
    }
    return rawUrl;
  }

  /** Initiate OIDC Authorization Code + PKCE S256 login against QSystem SSO. */
  @Public()
  @Get(['api/v1/auth/sso/login', 'auth/sso/login'])
  async startSsoLogin(
    @Query('next') nextPath: string | undefined,
    @Query('origin') clientOrigin: string | undefined,
    @Req() req: ExpressRequest,
    @Res() res: ExpressResponse,
  ) {
    const client = getSsoClientFromEnv();
    if (!client) {
      throw new HttpException(
        { code: 'SSO_NOT_CONFIGURED', message: 'OIDC SSO is not configured on this server' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    const appOrigin = this.resolvePublicAppOrigin(req, clientOrigin);
    const redirectUri = process.env.OIDC_REDIRECT_URI?.trim() || `${appOrigin}/api/auth/sso/callback`;
    const authReq = await client.createAuthorizationRequest({ redirectUri });
    const safeNext =
      nextPath && nextPath.startsWith('/') && !nextPath.startsWith('//') && !nextPath.startsWith('/\\')
        ? nextPath
        : '/';
    const txPayload = Buffer.from(
      JSON.stringify({
        state: authReq.state,
        nonce: authReq.nonce,
        codeVerifier: authReq.codeVerifier,
        redirectUri,
        appOrigin,
        next: safeNext,
      }),
      'utf8',
    ).toString('base64url');

    res.cookie('qsystem_sso_tx', txPayload, {
      httpOnly: true,
      secure: isProductionLike() && process.env.COOKIE_SECURE !== 'false',
      sameSite: 'lax',
      path: '/',
      maxAge: 20 * 60 * 1000,
    });

    const redirectUrl = this.rewriteToPublicSsoUrl(authReq.url);
    return res.redirect(302, redirectUrl);
  }

  /** OIDC Authorization Code callback — sets httpOnly refresh_token cookie and redirects to web callback. */
  @Public()
  @Get(['api/v1/auth/sso/callback', 'auth/sso/callback'])
  async handleSsoCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') oidcError: string | undefined,
    @Req() req: ExpressRequest,
    @Res() res: ExpressResponse,
  ) {
    const fallbackOrigin =
      process.env.OIDC_PUBLIC_URL?.trim() === 'same-origin' ? '' : this.resolvePublicAppOrigin(req);
    const cookieSecure = isProductionLike() && process.env.COOKIE_SECURE !== 'false';
    const clearTx = () =>
      res.clearCookie('qsystem_sso_tx', {
        httpOnly: true,
        secure: cookieSecure,
        sameSite: 'lax',
        path: '/',
      });

    if (oidcError) {
      clearTx();
      return res.redirect(302, `${fallbackOrigin}/login?sso_error=${encodeURIComponent(oidcError)}`);
    }

    const client = getSsoClientFromEnv();
    const rawTx = (req.cookies as Record<string, string | undefined> | undefined)?.qsystem_sso_tx;
    if (!client || !code || !state) {
      clearTx();
      return res.redirect(302, `${fallbackOrigin}/login?sso_error=invalid_sso_callback`);
    }
    if (!rawTx) {
      clearTx();
      return res.redirect(302, `${fallbackOrigin}/login?sso_error=sso_session_expired`);
    }

    let tx: {
      state: string;
      nonce: string;
      codeVerifier: string;
      redirectUri?: string;
      appOrigin?: string;
      next?: string;
    };
    try {
      tx = JSON.parse(Buffer.from(rawTx, 'base64url').toString('utf8'));
    } catch {
      clearTx();
      return res.redirect(302, `${fallbackOrigin}/login?sso_error=invalid_sso_state`);
    }

    const appOrigin =
      process.env.OIDC_PUBLIC_URL?.trim() === 'same-origin' ? '' : tx.appOrigin || fallbackOrigin;
    if (tx.state !== state) {
      clearTx();
      return res.redirect(302, `${appOrigin}/login?sso_error=state_mismatch`);
    }

    try {
      const { tokens, claims } = await client.exchangeCode({
        code,
        codeVerifier: tx.codeVerifier,
        redirectUri: tx.redirectUri,
        expectedNonce: tx.nonce,
      });
      const needsUserInfo = !claims?.sub || !claims?.email || claims?.email_verified === undefined;
      const userInfo = needsUserInfo ? await client.fetchUserInfo(tokens.access_token) : undefined;
      const issuer = (claims?.iss ?? process.env.OIDC_ISSUER ?? '').trim();
      const subject = claims?.sub ?? userInfo?.sub;
      const email = claims?.email ?? userInfo?.email;
      const emailVerified = claims?.email_verified ?? userInfo?.email_verified;
      const name = claims?.name ?? userInfo?.name;
      const avatarUrl =
        typeof claims?.picture === 'string'
          ? claims.picture
          : typeof userInfo?.picture === 'string'
            ? userInfo.picture
            : null;

      if (!issuer || !subject) {
        clearTx();
        return res.redirect(302, `${appOrigin}/login?sso_error=missing_subject`);
      }

      await this.iam.completeSsoLoginByIdentity(
        {
          issuer,
          subject,
          email,
          emailVerified,
          name,
          avatarUrl,
          ssoSid: claims?.sid,
          tenantSlug: getSsoTenantSlug(),
        },
        res,
        true,
        extractDeviceInfo(req),
      );
      if (tokens.id_token) {
        res.cookie('qsystem_sso_id_token', tokens.id_token, {
          httpOnly: true,
          secure: cookieSecure,
          sameSite: 'lax',
          path: '/',
          maxAge: 8 * 60 * 60 * 1000,
        });
      }
      res.clearCookie('qsystem_logged_out', {
        httpOnly: false,
        secure: cookieSecure,
        sameSite: 'lax',
        path: '/',
      });
      clearTx();
      const safeNext =
        tx.next && tx.next.startsWith('/') && !tx.next.startsWith('//') && !tx.next.startsWith('/\\')
          ? tx.next
          : '/';
      return res.redirect(302, `${appOrigin}/auth/sso/callback?next=${encodeURIComponent(safeNext)}`);
    } catch (err) {
      clearTx();
      if (err instanceof HttpException && err.getStatus() === HttpStatus.FORBIDDEN) {
        const body = err.getResponse() as { code?: string };
        const codeParam =
          body?.code === 'SSO_USER_DISABLED'
            ? 'user_disabled'
            : body?.code === 'SSO_EMAIL_UNVERIFIED'
              ? 'email_unverified'
              : 'user_not_granted';
        return res.redirect(302, `${appOrigin}/login?sso_error=${codeParam}`);
      }
      return res.redirect(302, `${appOrigin}/login?sso_error=sso_exchange_failed`);
    }
  }

  /**
   * OIDC Back-Channel Logout receiver (RFC 8962).
   * Accepts `application/x-www-form-urlencoded` (Keycloak default) or JSON `logout_token`,
   * enforces `jti` replay protection, and revokes sessions by `(iss, sub, sid)` without touching roles.
   */
  @Public()
  @Post(['api/v1/auth/sso/backchannel-logout', 'auth/sso/backchannel-logout'])
  @HttpCode(200)
  async handleSsoBackchannelLogout(
    @Body() body: Record<string, unknown> | undefined,
    @Req() req?: ExpressRequest,
  ) {
    const client = getSsoClientFromEnv();
    const rawFromBody = typeof body?.logout_token === 'string' ? body.logout_token : undefined;
    const reqBody = req?.body as Record<string, unknown> | undefined;
    const rawFromReq = typeof reqBody?.logout_token === 'string' ? reqBody.logout_token : undefined;
    const logoutToken = (rawFromBody ?? rawFromReq)?.trim();

    if (!client || !logoutToken) {
      throw new HttpException(
        { code: 'INVALID_LOGOUT_TOKEN', message: 'Missing logout_token or SSO not configured' },
        HttpStatus.BAD_REQUEST,
      );
    }

    let claims;
    try {
      claims = await client.verifyBackchannelLogoutToken(logoutToken);
    } catch (err) {
      const code = err instanceof SsoClientError ? err.code : 'INVALID_LOGOUT_TOKEN';
      const message = err instanceof Error ? err.message : 'Invalid logout_token';
      throw new HttpException({ code, message }, HttpStatus.BAD_REQUEST);
    }

    const fresh = await this.iam.tryConsumeLogoutJti(claims.jti);
    if (!fresh) {
      throw new HttpException(
        { code: 'INVALID_LOGOUT_TOKEN', message: 'Logout token jti replay detected' },
        HttpStatus.BAD_REQUEST,
      );
    }

    await this.iam.revokeSessionsBySsoIdentity(claims.iss, claims.sub, claims.sid);
    return { ok: true, sub: claims.sub, sid: claims.sid };
  }

  /**
   * Offline RS256 Bearer Access Token verification endpoint (Proposal v2.3).
   * Validates JWKS signature, aud, ID-token isolation, sid revocation, and local QSystem RBAC.
   */
  @Public()
  @Get(['api/v1/auth/sso/verify-bearer', 'auth/sso/verify-bearer'])
  async verifySsoBearer(@Req() req: ExpressRequest) {
    const token = this.extractBearerToken(req);
    if (!token) {
      throw codedUnauthorized('UNAUTHORIZED', 'Missing Authorization Bearer token');
    }
    return this.iam.verifyExternalSsoBearer(token);
  }
}
