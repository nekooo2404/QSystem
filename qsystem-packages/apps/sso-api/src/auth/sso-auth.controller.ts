import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { assertSsoCsrf } from '../security/http-hardening';
import { SsoAuthService } from './sso-auth.service';

@Controller('sso')
export class SsoAuthController {
  constructor(@Inject(SsoAuthService) private readonly auth: SsoAuthService) {}

  @Post('auth/login')
  @HttpCode(200)
  async login(
    @Body() body: { email: string; password: string },
    @Req() req: ExpressRequest,
    @Res({ passthrough: true }) res: ExpressResponse,
  ) {
    return this.auth.loginWithPassword(body, req, res);
  }

  @Post('auth/mfa/verify')
  @HttpCode(200)
  async verifyMfa(
    @Body() body: { mfaToken: string; code: string },
    @Req() req: ExpressRequest,
    @Res({ passthrough: true }) res: ExpressResponse,
  ) {
    return this.auth.verifyMfaLogin(body, req, res);
  }

  @Post('auth/password-reset/request')
  @HttpCode(200)
  async requestPasswordReset(@Body() body: { email: string }, @Req() req: ExpressRequest) {
    const out = await this.auth.requestPasswordReset(body?.email ?? '', req);
    return { ok: true, ...out };
  }

  @Post('auth/password-reset/confirm')
  @HttpCode(200)
  async confirmPasswordReset(
    @Body() body: { token: string; newPassword: string },
    @Req() req: ExpressRequest,
  ) {
    return this.auth.confirmPasswordReset(body?.token ?? '', body?.newPassword ?? '', req);
  }

  @Get('account/me')
  async me(@Req() req: ExpressRequest) {
    const session = await this.auth.resolveSession(req);
    if (!session) {
      throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Chưa đăng nhập SSO.' });
    }
    return {
      sessionId: session.sessionId,
      tenantId: session.tenantId,
      amr: session.amr,
      stepUpVerifiedAt: session.stepUpVerifiedAt,
      user: session.user,
    };
  }

  @Patch('account/profile')
  async updateProfile(@Body() body: Record<string, unknown>, @Req() req: ExpressRequest) {
    assertSsoCsrf(req);
    const session = await this.auth.resolveSession(req);
    if (!session) throw new UnauthorizedException();
    return this.auth.updateOwnProfile(session, body);
  }

  @Post('account/step-up')
  @HttpCode(200)
  async stepUp(
    @Body() body: { password?: string; totpCode?: string },
    @Req() req: ExpressRequest,
  ) {
    assertSsoCsrf(req);
    const session = await this.auth.resolveSession(req);
    if (!session) throw new UnauthorizedException();
    return this.auth.verifyStepUp(session, body ?? {}, req);
  }

  @Patch('account/password')
  async changePassword(
    @Body() body: { currentPassword: string; newPassword: string },
    @Req() req: ExpressRequest,
  ) {
    assertSsoCsrf(req);
    const session = await this.auth.resolveSession(req);
    if (!session) throw new UnauthorizedException();
    await this.auth.changePassword(
      session.user.id,
      body.currentPassword,
      body.newPassword,
      req,
      session.sessionId,
    );
    return { ok: true };
  }

  @Post('account/mfa/enroll')
  async enrollMfa(@Req() req: ExpressRequest) {
    assertSsoCsrf(req);
    const session = await this.auth.resolveSession(req);
    if (!session) throw new UnauthorizedException();
    return this.auth.enrollMfa(session.user.id, session.user.email);
  }

  @Post('account/mfa/confirm')
  async confirmMfa(@Body() body: { code: string }, @Req() req: ExpressRequest) {
    assertSsoCsrf(req);
    const session = await this.auth.resolveSession(req);
    if (!session) throw new UnauthorizedException();
    return this.auth.confirmMfa(session.user.id, body.code, req);
  }

  @Delete('account/mfa')
  async disableMfa(@Req() req: ExpressRequest) {
    assertSsoCsrf(req);
    const session = await this.auth.resolveSession(req);
    if (!session) throw new UnauthorizedException();
    this.auth.assertStepUpFresh(session);
    return this.auth.disableMfa(session.user.id, req);
  }

  @Get('account/sessions')
  async listSessions(@Req() req: ExpressRequest) {
    const session = await this.auth.resolveSession(req);
    if (!session) throw new UnauthorizedException();
    return {
      items: await this.auth.listUserSessions(session.user.id, session.sessionId),
    };
  }

  @Delete('account/sessions/:id')
  @HttpCode(204)
  async revokeSession(@Param('id') id: string, @Req() req: ExpressRequest): Promise<void> {
    assertSsoCsrf(req);
    const session = await this.auth.resolveSession(req);
    if (!session) throw new UnauthorizedException();
    await this.auth.revokeUserSession(session.user.id, id, req);
  }
}
