import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { JwksService } from '../crypto/jwks.service';
import { SsoAuthService } from '../auth/sso-auth.service';
import { assertSsoCsrf } from '../security/http-hardening';
import { OidcService } from './oidc.service';

@Controller()
export class OidcController {
  constructor(
    @Inject(OidcService) private readonly oidc: OidcService,
    @Inject(JwksService) private readonly jwks: JwksService,
    @Inject(SsoAuthService) private readonly auth: SsoAuthService,
  ) {}

  @Get('.well-known/openid-configuration')
  discovery() {
    return this.oidc.getDiscoveryDocument();
  }

  @Get('.well-known/jwks.json')
  async jwksDocument() {
    return this.jwks.getJwks();
  }

  @Get('oauth/authorize')
  async authorize(
    @Query()
    query: {
      response_type?: string;
      client_id?: string;
      redirect_uri?: string;
      scope?: string;
      state?: string;
      nonce?: string;
      code_challenge?: string;
      code_challenge_method?: string;
      prompt?: string;
    },
    @Req() req: ExpressRequest,
    @Res() res: ExpressResponse,
  ) {
    const { redirectTo } = await this.oidc.startAuthorization(query, req);
    return res.redirect(302, redirectTo);
  }

  @Get('oauth/interactions/:id')
  async getInteraction(@Param('id') id: string, @Req() req: ExpressRequest) {
    const session = await this.auth.resolveSession(req);
    return this.oidc.getInteractionDetails(id, session);
  }

  @Get('oauth/interactions/:id/resume')
  async resumeInteraction(
    @Param('id') id: string,
    @Req() req: ExpressRequest,
    @Res() res: ExpressResponse,
  ) {
    const session = await this.auth.resolveSession(req);
    if (!session) {
      throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Chưa đăng nhập SSO.' });
    }
    const { redirectTo } = await this.oidc.continueInteraction(id, session);
    return res.redirect(302, redirectTo);
  }

  @Post('oauth/interactions/:id/resume')
  @HttpCode(200)
  async resumeInteractionJson(@Param('id') id: string, @Req() req: ExpressRequest) {
    assertSsoCsrf(req);
    const session = await this.auth.resolveSession(req);
    if (!session) {
      throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Chưa đăng nhập SSO.' });
    }
    return this.oidc.continueInteraction(id, session);
  }

  @Post('oauth/interactions/:id/consent')
  @HttpCode(200)
  async decideConsent(
    @Param('id') id: string,
    @Body() body: { decision: 'approve' | 'deny' },
    @Req() req: ExpressRequest,
  ) {
    assertSsoCsrf(req);
    const session = await this.auth.resolveSession(req);
    if (!session) {
      throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Chưa đăng nhập SSO.' });
    }
    return this.oidc.decideConsent(id, body.decision === 'approve' ? 'approve' : 'deny', session);
  }

  @Post('oauth/token')
  @HttpCode(200)
  async token(
    @Body()
    body: {
      grant_type?: string;
      code?: string;
      redirect_uri?: string;
      code_verifier?: string;
      refresh_token?: string;
      client_id?: string;
      client_secret?: string;
    },
    @Headers('authorization') authorization: string | undefined,
  ) {
    return this.oidc.exchangeToken(body, authorization);
  }

  @Get('oauth/userinfo')
  async userInfo(@Headers('authorization') authorization: string | undefined) {
    return this.oidc.getUserInfo(authorization);
  }

  @Post('oauth/introspect')
  @HttpCode(200)
  async introspect(
    @Body() body: { token?: string; client_id?: string; client_secret?: string },
    @Headers('authorization') authorization: string | undefined,
  ) {
    return this.oidc.introspectToken(body, authorization);
  }

  @Post('oauth/revoke')
  @HttpCode(200)
  async revoke(
    @Body() body: { token?: string; client_id?: string; client_secret?: string },
    @Headers('authorization') authorization: string | undefined,
  ) {
    await this.oidc.revokeToken(body, authorization);
    return { ok: true };
  }

  @Get('oauth/logout')
  async logoutGet(
    @Query() query: { client_id?: string; post_logout_redirect_uri?: string; state?: string },
    @Req() req: ExpressRequest,
    @Res() res: ExpressResponse,
  ) {
    const { redirectTo } = await this.oidc.logout(query, req, res);
    return res.redirect(302, redirectTo);
  }

  @Post('oauth/logout')
  @HttpCode(200)
  async logoutPost(
    @Body() body: { client_id?: string; post_logout_redirect_uri?: string; state?: string },
    @Req() req: ExpressRequest,
    @Res({ passthrough: true }) res: ExpressResponse,
  ) {
    assertSsoCsrf(req);
    return this.oidc.logout(body ?? {}, req, res);
  }
}
