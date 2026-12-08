import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { SsoAuthService } from '../auth/sso-auth.service';
import {
  WebAuthnService,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from './webauthn.service';
import { assertSsoCsrf } from '../security/http-hardening';

@Controller('sso')
export class WebAuthnController {
  constructor(
    @Inject(WebAuthnService) private readonly webauthn: WebAuthnService,
    @Inject(SsoAuthService) private readonly auth: SsoAuthService,
  ) {}

  @Post('auth/passkey/options')
  @HttpCode(200)
  async authOptions(@Req() req: ExpressRequest) {
    assertSsoCsrf(req);
    return this.webauthn.createAuthenticationOptions(req);
  }

  @Post('auth/passkey/verify')
  @HttpCode(200)
  async authVerify(
    @Body() body: { txId: string; response: AuthenticationResponseJSON },
    @Req() req: ExpressRequest,
    @Res({ passthrough: true }) res: ExpressResponse,
  ) {
    assertSsoCsrf(req);
    return this.webauthn.verifyAuthentication(body.txId, body.response, req, res);
  }

  @Get('account/passkeys')
  async listPasskeys(@Req() req: ExpressRequest) {
    const session = await this.auth.resolveSession(req);
    if (!session) throw new UnauthorizedException();
    return { items: await this.webauthn.listUserPasskeys(session.user.id) };
  }

  @Post('account/passkeys/register/options')
  @HttpCode(200)
  async registerOptions(@Req() req: ExpressRequest) {
    assertSsoCsrf(req);
    const session = await this.auth.resolveSession(req);
    if (!session) throw new UnauthorizedException();
    return this.webauthn.createRegistrationOptions(session, req);
  }

  @Post('account/passkeys/register/verify')
  @HttpCode(200)
  async registerVerify(
    @Body() body: { response: RegistrationResponseJSON; deviceName?: string },
    @Req() req: ExpressRequest,
  ) {
    assertSsoCsrf(req);
    const session = await this.auth.resolveSession(req);
    if (!session) throw new UnauthorizedException();
    return this.webauthn.verifyRegistration(session, body.response, body.deviceName, req);
  }

  @Delete('account/passkeys/:id')
  @HttpCode(204)
  async deletePasskey(@Param('id') id: string, @Req() req: ExpressRequest): Promise<void> {
    assertSsoCsrf(req);
    const session = await this.auth.resolveSession(req);
    if (!session) throw new UnauthorizedException();
    await this.webauthn.deleteUserPasskey(session.user.id, id, req);
  }
}
