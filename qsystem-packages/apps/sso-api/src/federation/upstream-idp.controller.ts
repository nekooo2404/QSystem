import { BadRequestException, Controller, Get, Inject, Param, Query, Req, Res } from '@nestjs/common';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { UpstreamIdpService, type UpstreamProviderId } from './upstream-idp.service';

@Controller('sso/federation')
export class UpstreamIdpController {
  constructor(@Inject(UpstreamIdpService) private readonly federation: UpstreamIdpService) {}

  @Get('providers')
  listProviders() {
    return {
      providers: this.federation.getConfiguredProviders().map((p) => ({
        id: p.id,
        name: p.name,
      })),
    };
  }

  @Get(':provider/start')
  async start(
    @Param('provider') provider: string,
    @Query('interaction') interactionId: string | undefined,
    @Res() res: ExpressResponse,
  ) {
    if (provider !== 'google' && provider !== 'microsoft') {
      throw new BadRequestException({ code: 'UNKNOWN_PROVIDER', message: 'Nhà cung cấp không hỗ trợ.' });
    }
    const url = await this.federation.startLogin(provider as UpstreamProviderId, interactionId, res);
    return res.redirect(302, url);
  }

  @Get(':provider/callback')
  async callback(
    @Param('provider') provider: string,
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Req() req: ExpressRequest,
    @Res() res: ExpressResponse,
  ) {
    if (provider !== 'google' && provider !== 'microsoft') {
      throw new BadRequestException({ code: 'UNKNOWN_PROVIDER', message: 'Nhà cung cấp không hỗ trợ.' });
    }
    if (!code || !state) {
      throw new BadRequestException({ code: 'MISSING_PARAMS', message: 'Thiếu code hoặc state.' });
    }
    const { redirectTo } = await this.federation.handleCallback(
      provider as UpstreamProviderId,
      code,
      state,
      req,
      res,
    );
    return res.redirect(302, redirectTo);
  }
}
