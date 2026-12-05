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
  Req,
  Res,
  ValidationPipe,
} from '@nestjs/common';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { ACCESS_COOKIE, IamService, REFRESH_COOKIE, type RequestViewer } from './iam.service';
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
import { getConfiguredSsoProviders } from './sso-oidc';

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
  ): Promise<{ ok: true }> {
    assertSameOriginCsrf(req);
    const cookies = (req.cookies as Record<string, string> | undefined) ?? {};
    const raw = cookies[REFRESH_COOKIE];
    const accessToken = cookies[ACCESS_COOKIE] ?? this.extractBearerToken(req);
    await this.iam.logout(raw, res, accessToken);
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
    return {
      providers: getConfiguredSsoProviders(),
      mfa: {
        totpSupported: true,
        recoveryCodesSupported: true,
      },
    };
  }
}
