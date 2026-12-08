import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { verifyPkceS256, type OidcDiscoveryDocument } from '@qsystem/sso-client';
import { getSsoConfig } from '../config/sso.config';
import { SsoPrismaService } from '../prisma/sso-prisma.service';
import { JwksService } from '../crypto/jwks.service';
import { SsoAuthService, type AuthenticatedSsoSession } from '../auth/sso-auth.service';
import { SsoAuditService } from '../audit/sso-audit.service';
import { generateOpaqueToken, sha256Hex, verifySecret } from '../crypto/hash';

const BACKCHANNEL_LOGOUT_EVENT = 'http://schemas.openid.net/event/backchannel-logout';

@Injectable()
export class OidcService {
  constructor(
    @Inject(SsoPrismaService) private readonly prisma: SsoPrismaService,
    @Inject(JwksService) private readonly jwks: JwksService,
    @Inject(SsoAuthService) private readonly auth: SsoAuthService,
    @Inject(SsoAuditService) private readonly audit: SsoAuditService,
  ) {}

  getDiscoveryDocument(): OidcDiscoveryDocument {
    const { issuer } = getSsoConfig();
    return {
      issuer,
      authorization_endpoint: `${issuer}/oauth/authorize`,
      token_endpoint: `${issuer}/oauth/token`,
      userinfo_endpoint: `${issuer}/oauth/userinfo`,
      jwks_uri: `${issuer}/.well-known/jwks.json`,
      revocation_endpoint: `${issuer}/oauth/revoke`,
      end_session_endpoint: `${issuer}/oauth/logout`,
      response_types_supported: ['code'],
      subject_types_supported: ['public'],
      id_token_signing_alg_values_supported: ['RS256'],
      scopes_supported: ['openid', 'profile', 'email', 'groups', 'offline_access'],
      code_challenge_methods_supported: ['S256'],
      backchannel_logout_supported: true,
      backchannel_logout_session_supported: true,
    };
  }

  private normalizeScopes(rawScope: string | undefined, allowedScopes: string[]): string[] {
    const requested = (rawScope ?? 'openid profile email')
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const allowedSet = new Set(allowedScopes);
    const filtered = requested.filter((s) => allowedSet.has(s));
    if (!filtered.includes('openid')) {
      throw new BadRequestException({
        error: 'invalid_scope',
        error_description: 'openid scope is required',
      });
    }
    return Array.from(new Set(filtered));
  }

  async startAuthorization(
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
    req: ExpressRequest,
  ): Promise<{ redirectTo: string }> {
    if (query.response_type !== 'code') {
      throw new BadRequestException({
        error: 'unsupported_response_type',
        error_description: 'Only response_type=code is supported',
      });
    }
    if (!query.client_id || !query.redirect_uri) {
      throw new BadRequestException({
        error: 'invalid_request',
        error_description: 'client_id and redirect_uri are required',
      });
    }
    if (!query.code_challenge || (query.code_challenge_method ?? 'S256') !== 'S256') {
      throw new BadRequestException({
        error: 'invalid_request',
        error_description: 'PKCE code_challenge with S256 is required',
      });
    }

    const client = await this.prisma.ssoClient.findUnique({ where: { clientId: query.client_id } });
    if (!client || !client.active) {
      throw new BadRequestException({
        error: 'unauthorized_client',
        error_description: 'Unknown or inactive OAuth client',
      });
    }
    if (!client.redirectUris.includes(query.redirect_uri)) {
      throw new BadRequestException({
        error: 'invalid_request',
        error_description: 'redirect_uri is not registered for this client',
      });
    }

    const scopes = this.normalizeScopes(query.scope, client.allowedScopes);
    const cfg = getSsoConfig();
    const interaction = await this.prisma.ssoInteraction.create({
      data: {
        clientId: client.clientId,
        redirectUri: query.redirect_uri,
        scope: scopes.join(' '),
        state: query.state ?? null,
        nonce: query.nonce ?? null,
        codeChallenge: query.code_challenge,
        codeChallengeMethod: 'S256',
        prompt: query.prompt ?? null,
        status: 'PENDING',
        expiresAt: new Date(Date.now() + cfg.interactionTtlSeconds * 1000),
      },
    });

    const session = await this.auth.resolveSession(req);
    if (!session || query.prompt === 'login') {
      if (query.prompt === 'none') {
        return {
          redirectTo: this.buildErrorRedirect(query.redirect_uri, 'login_required', query.state),
        };
      }
      return {
        redirectTo: `${cfg.ssoWebUrl}/login?interaction=${encodeURIComponent(interaction.id)}`,
      };
    }

    return this.continueInteraction(interaction.id, session);
  }

  async continueInteraction(
    interactionId: string,
    session: AuthenticatedSsoSession,
  ): Promise<{ redirectTo: string }> {
    const cfg = getSsoConfig();
    const interaction = await this.prisma.ssoInteraction.findUnique({ where: { id: interactionId } });
    if (!interaction || interaction.expiresAt <= new Date()) {
      throw new BadRequestException({
        error: 'invalid_request',
        error_description: 'Authorization interaction expired or not found',
      });
    }

    const client = await this.prisma.ssoClient.findUnique({
      where: { clientId: interaction.clientId },
    });
    if (!client || !client.active) {
      throw new BadRequestException({ error: 'unauthorized_client', error_description: 'Client inactive' });
    }

    const requestedScopes = interaction.scope.split(/\s+/).filter(Boolean);
    const existingConsent = await this.prisma.ssoConsent.findUnique({
      where: { userId_clientId: { userId: session.user.id, clientId: client.clientId } },
    });
    const hasConsent =
      client.trusted ||
      (existingConsent != null && requestedScopes.every((s) => existingConsent.scopes.includes(s)));

    if (!hasConsent || interaction.prompt === 'consent') {
      await this.prisma.ssoInteraction.update({
        where: { id: interaction.id },
        data: { userId: session.user.id, status: 'CONSENT_REQUIRED' },
      });
      return {
        redirectTo: `${cfg.ssoWebUrl}/consent?interaction=${encodeURIComponent(interaction.id)}`,
      };
    }

    return this.issueCodeRedirect(interaction, session);
  }

  async getInteractionDetails(interactionId: string, session: AuthenticatedSsoSession | null) {
    const interaction = await this.prisma.ssoInteraction.findUnique({ where: { id: interactionId } });
    if (!interaction || interaction.expiresAt <= new Date()) {
      throw new BadRequestException({ code: 'INTERACTION_EXPIRED', message: 'Phiên cấp quyền đã hết hạn.' });
    }
    const client = await this.prisma.ssoClient.findUnique({
      where: { clientId: interaction.clientId },
    });
    if (!client) {
      throw new BadRequestException({ code: 'CLIENT_NOT_FOUND', message: 'Ứng dụng không tồn tại.' });
    }
    return {
      id: interaction.id,
      status: interaction.status,
      scopes: interaction.scope.split(/\s+/).filter(Boolean),
      client: {
        clientId: client.clientId,
        name: client.name,
        description: client.description,
        trusted: client.trusted,
      },
      authenticated: Boolean(session),
      user: session?.user ?? null,
    };
  }

  async decideConsent(
    interactionId: string,
    decision: 'approve' | 'deny',
    session: AuthenticatedSsoSession,
  ): Promise<{ redirectTo: string }> {
    const interaction = await this.prisma.ssoInteraction.findUnique({ where: { id: interactionId } });
    if (!interaction || interaction.expiresAt <= new Date()) {
      throw new BadRequestException({ code: 'INTERACTION_EXPIRED', message: 'Phiên cấp quyền đã hết hạn.' });
    }
    if (decision === 'deny') {
      await this.prisma.ssoInteraction.update({
        where: { id: interaction.id },
        data: { status: 'DENIED', userId: session.user.id },
      });
      return {
        redirectTo: this.buildErrorRedirect(interaction.redirectUri, 'access_denied', interaction.state),
      };
    }

    const scopes = interaction.scope.split(/\s+/).filter(Boolean);
    await this.prisma.ssoConsent.upsert({
      where: { userId_clientId: { userId: session.user.id, clientId: interaction.clientId } },
      update: { scopes },
      create: { userId: session.user.id, clientId: interaction.clientId, scopes },
    });

    return this.issueCodeRedirect(interaction, session);
  }

  private async issueCodeRedirect(
    interaction: {
      id: string;
      clientId: string;
      redirectUri: string;
      scope: string;
      state: string | null;
      nonce: string | null;
      codeChallenge: string;
      codeChallengeMethod: string;
    },
    session: AuthenticatedSsoSession,
  ): Promise<{ redirectTo: string }> {
    const cfg = getSsoConfig();
    const rawCode = generateOpaqueToken(32);
    await this.prisma.ssoAuthorizationCode.create({
      data: {
        codeHash: sha256Hex(rawCode),
        clientId: interaction.clientId,
        userId: session.user.id,
        sessionId: session.sessionId,
        redirectUri: interaction.redirectUri,
        scope: interaction.scope,
        nonce: interaction.nonce,
        codeChallenge: interaction.codeChallenge,
        codeChallengeMethod: interaction.codeChallengeMethod,
        expiresAt: new Date(Date.now() + cfg.authCodeTtlSeconds * 1000),
      },
    });
    await this.prisma.ssoInteraction.update({
      where: { id: interaction.id },
      data: { status: 'APPROVED', userId: session.user.id },
    });

    const redirect = new URL(interaction.redirectUri);
    redirect.searchParams.set('code', rawCode);
    if (interaction.state) redirect.searchParams.set('state', interaction.state);
    return { redirectTo: redirect.toString() };
  }

  private buildErrorRedirect(redirectUri: string, error: string, state?: string | null): string {
    const url = new URL(redirectUri);
    url.searchParams.set('error', error);
    if (state) url.searchParams.set('state', state);
    return url.toString();
  }

  private async authenticateClient(
    clientId: string | undefined,
    clientSecret: string | undefined,
    authHeader: string | undefined,
  ) {
    let resolvedId = clientId?.trim();
    let resolvedSecret = clientSecret?.trim();
    if (authHeader?.startsWith('Basic ')) {
      const decoded = Buffer.from(authHeader.slice(6), 'base64').toString('utf8');
      const idx = decoded.indexOf(':');
      if (idx > 0) {
        resolvedId = decodeURIComponent(decoded.slice(0, idx));
        resolvedSecret = decodeURIComponent(decoded.slice(idx + 1));
      }
    }
    if (!resolvedId) {
      throw new UnauthorizedException({ error: 'invalid_client', error_description: 'Missing client_id' });
    }
    const client = await this.prisma.ssoClient.findUnique({ where: { clientId: resolvedId } });
    if (!client || !client.active) {
      throw new UnauthorizedException({ error: 'invalid_client', error_description: 'Client not found' });
    }
    if (client.clientSecretHash) {
      const ok = await verifySecret(client.clientSecretHash, resolvedSecret ?? '');
      if (!ok) {
        throw new UnauthorizedException({
          error: 'invalid_client',
          error_description: 'Invalid client_secret',
        });
      }
    }
    return client;
  }

  async exchangeToken(
    body: {
      grant_type?: string;
      code?: string;
      redirect_uri?: string;
      code_verifier?: string;
      refresh_token?: string;
      client_id?: string;
      client_secret?: string;
    },
    authHeader?: string,
  ) {
    const client = await this.authenticateClient(body.client_id, body.client_secret, authHeader);
    if (body.grant_type === 'authorization_code') {
      return this.handleAuthorizationCodeGrant(client.clientId, body);
    }
    if (body.grant_type === 'refresh_token') {
      return this.handleRefreshTokenGrant(client.clientId, body.refresh_token);
    }
    throw new BadRequestException({
      error: 'unsupported_grant_type',
      error_description: 'Supported grant_types: authorization_code, refresh_token',
    });
  }

  private async handleAuthorizationCodeGrant(
    clientId: string,
    body: { code?: string; redirect_uri?: string; code_verifier?: string },
  ) {
    if (!body.code || !body.redirect_uri || !body.code_verifier) {
      throw new BadRequestException({
        error: 'invalid_request',
        error_description: 'code, redirect_uri and code_verifier are required',
      });
    }

    const codeHash = sha256Hex(body.code);
    const record = await this.prisma.ssoAuthorizationCode.findUnique({
      where: { codeHash },
      include: { user: true, session: true },
    });

    if (
      !record ||
      record.usedAt ||
      record.expiresAt <= new Date() ||
      record.clientId !== clientId ||
      record.redirectUri !== body.redirect_uri
    ) {
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'Authorization code is invalid, expired, or already used',
      });
    }

    if (!verifyPkceS256(body.code_verifier, record.codeChallenge)) {
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'PKCE code_verifier verification failed',
      });
    }

    await this.prisma.ssoAuthorizationCode.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    });

    return this.mintTokenBundle({
      clientId,
      user: record.user,
      sessionId: record.sessionId,
      amr: record.session.amr,
      scope: record.scope,
      nonce: record.nonce ?? undefined,
    });
  }

  private async handleRefreshTokenGrant(clientId: string, rawRefreshToken: string | undefined) {
    if (!rawRefreshToken) {
      throw new BadRequestException({
        error: 'invalid_request',
        error_description: 'refresh_token is required',
      });
    }
    const tokenHash = sha256Hex(rawRefreshToken);
    const existing = await this.prisma.ssoRefreshToken.findUnique({
      where: { tokenHash },
      include: { user: true, session: true },
    });

    if (!existing || existing.clientId !== clientId) {
      throw new BadRequestException({ error: 'invalid_grant', error_description: 'Invalid refresh_token' });
    }

    // Reuse detection: if a revoked token is presented again, revoke the entire token family.
    if (existing.revokedAt) {
      await this.prisma.ssoRefreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'Refresh token reuse detected; token family revoked',
      });
    }

    if (existing.expiresAt <= new Date() || existing.session.revokedAt || existing.user.status !== 'ACTIVE') {
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'Refresh token or SSO session expired',
      });
    }

    const bundle = await this.mintTokenBundle({
      clientId,
      user: existing.user,
      sessionId: existing.sessionId,
      amr: existing.session.amr,
      scope: existing.scope,
      familyId: existing.familyId,
    });

    await this.prisma.ssoRefreshToken.update({
      where: { id: existing.id },
      data: { revokedAt: new Date(), replacedById: bundle.refreshTokenId ?? null },
    });

    const { refreshTokenId: _omit, ...response } = bundle;
    return response;
  }

  private async mintTokenBundle(params: {
    clientId: string;
    user: {
      id: string;
      email: string;
      emailVerified: boolean;
      name: string;
      avatarUrl: string | null;
      groups: string[];
    };
    sessionId: string;
    amr: string[];
    scope: string;
    nonce?: string;
    familyId?: string;
  }) {
    const cfg = getSsoConfig();
    const now = Math.floor(Date.now() / 1000);
    const scopes = params.scope.split(/\s+/).filter(Boolean);

    const accessToken = await this.jwks.signJwt({
      iss: cfg.issuer,
      sub: params.user.id,
      aud: [params.clientId, `${cfg.issuer}/oauth/userinfo`],
      sid: params.sessionId,
      scope: params.scope,
      email: scopes.includes('email') ? params.user.email : undefined,
      name: scopes.includes('profile') ? params.user.name : undefined,
      groups: scopes.includes('groups') ? params.user.groups : undefined,
      iat: now,
      exp: now + cfg.accessTokenTtlSeconds,
      jti: generateOpaqueToken(12),
    });

    const idTokenPayload: Record<string, unknown> = {
      iss: cfg.issuer,
      sub: params.user.id,
      aud: params.clientId,
      sid: params.sessionId,
      iat: now,
      exp: now + cfg.idTokenTtlSeconds,
      amr: params.amr,
    };
    if (params.nonce) idTokenPayload.nonce = params.nonce;
    if (scopes.includes('email')) {
      idTokenPayload.email = params.user.email;
      idTokenPayload.email_verified = params.user.emailVerified;
    }
    if (scopes.includes('profile')) {
      idTokenPayload.name = params.user.name;
      if (params.user.avatarUrl) idTokenPayload.picture = params.user.avatarUrl;
    }
    if (scopes.includes('groups')) {
      idTokenPayload.groups = params.user.groups;
    }
    const idToken = await this.jwks.signJwt(idTokenPayload);

    let rawRefreshToken: string | undefined;
    let refreshTokenId: string | undefined;
    if (scopes.includes('offline_access')) {
      rawRefreshToken = generateOpaqueToken(32);
      const created = await this.prisma.ssoRefreshToken.create({
        data: {
          tokenHash: sha256Hex(rawRefreshToken),
          familyId: params.familyId ?? generateOpaqueToken(16),
          clientId: params.clientId,
          userId: params.user.id,
          sessionId: params.sessionId,
          scope: params.scope,
          expiresAt: new Date(Date.now() + cfg.refreshTokenTtlSeconds * 1000),
        },
      });
      refreshTokenId = created.id;
    }

    return {
      access_token: accessToken,
      token_type: 'Bearer' as const,
      expires_in: cfg.accessTokenTtlSeconds,
      id_token: idToken,
      refresh_token: rawRefreshToken,
      scope: params.scope,
      refreshTokenId,
    };
  }

  async getUserInfo(authHeader: string | undefined) {
    if (!authHeader?.startsWith('Bearer ')) {
      throw new UnauthorizedException({ error: 'invalid_token', error_description: 'Missing Bearer token' });
    }
    const token = authHeader.slice(7).trim();
    const claims = await this.jwks.verifyToken<{ sub: string; scope?: string }>(token);
    if (!claims?.sub) {
      throw new UnauthorizedException({ error: 'invalid_token', error_description: 'Invalid access token' });
    }
    const user = await this.prisma.ssoUser.findUnique({ where: { id: claims.sub } });
    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException({ error: 'invalid_token', error_description: 'User inactive' });
    }
    const scopes = (claims.scope ?? 'openid profile email').split(/\s+/);
    const out: Record<string, unknown> = { sub: user.id };
    if (scopes.includes('email')) {
      out.email = user.email;
      out.email_verified = user.emailVerified;
    }
    if (scopes.includes('profile')) {
      out.name = user.name;
      if (user.avatarUrl) out.picture = user.avatarUrl;
    }
    if (scopes.includes('groups')) {
      out.groups = user.groups;
    }
    return out;
  }

  async revokeToken(body: { token?: string; client_id?: string; client_secret?: string }, authHeader?: string) {
    await this.authenticateClient(body.client_id, body.client_secret, authHeader);
    if (!body.token) return;
    await this.prisma.ssoRefreshToken.updateMany({
      where: { tokenHash: sha256Hex(body.token), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /**
   * RP-Initiated Logout + Back-Channel Logout fan-out to every client that has a backchannelLogoutUri.
   */
  async logout(
    params: {
      client_id?: string;
      post_logout_redirect_uri?: string;
      state?: string;
    },
    req: ExpressRequest,
    res: ExpressResponse,
  ): Promise<{ redirectTo: string; backchannelNotified: number }> {
    const cfg = getSsoConfig();
    const session = await this.auth.resolveSession(req);
    let backchannelNotified = 0;

    if (session) {
      const now = new Date();
      await this.prisma.ssoSession.update({
        where: { id: session.sessionId },
        data: { revokedAt: now },
      });
      await this.prisma.ssoRefreshToken.updateMany({
        where: { sessionId: session.sessionId, revokedAt: null },
        data: { revokedAt: now },
      });

      const clients = await this.prisma.ssoClient.findMany({
        where: { active: true, backchannelLogoutUri: { not: null } },
      });

      backchannelNotified = await this.dispatchBackchannelLogouts(
        clients.map((c) => ({ clientId: c.clientId, uri: c.backchannelLogoutUri! })),
        session.user.id,
        session.sessionId,
        session.user.email,
      );

      await this.audit.record({
        actorUserId: session.user.id,
        action: 'SSO_SINGLE_LOGOUT',
        ipAddress: this.auth.extractIp(req),
        userAgent: req.get('user-agent'),
        metadata: { sessionId: session.sessionId, backchannelNotified },
      });
    }

    this.auth.clearSessionCookie(res);

    let redirectTo = `${cfg.ssoWebUrl}/logout?done=1`;
    if (params.post_logout_redirect_uri) {
      const client = params.client_id
        ? await this.prisma.ssoClient.findUnique({ where: { clientId: params.client_id } })
        : null;
      if (client && client.postLogoutRedirectUris.includes(params.post_logout_redirect_uri)) {
        const target = new URL(params.post_logout_redirect_uri);
        if (params.state) target.searchParams.set('state', params.state);
        redirectTo = target.toString();
      } else if (!client) {
        throw new ForbiddenException({
          code: 'INVALID_POST_LOGOUT_URI',
          message: 'post_logout_redirect_uri chưa được đăng ký cho client.',
        });
      }
    }

    return { redirectTo, backchannelNotified };
  }

  async dispatchBackchannelLogouts(
    targets: Array<{ clientId: string; uri: string }>,
    userId: string,
    sessionId: string,
    userEmail?: string,
  ): Promise<number> {
    const cfg = getSsoConfig();
    const now = Math.floor(Date.now() / 1000);
    let delivered = 0;

    await Promise.all(
      targets.map(async (target) => {
        try {
          const logoutToken = await this.jwks.signJwt(
            {
              iss: cfg.issuer,
              sub: userId,
              sid: sessionId,
              ...(userEmail ? { email: userEmail } : {}),
              aud: target.clientId,
              iat: now,
              exp: now + 120,
              jti: generateOpaqueToken(16),
              events: {
                [BACKCHANNEL_LOGOUT_EVENT]: {},
              },
            },
            'logout+jwt',
          );
          const body = new URLSearchParams({ logout_token: logoutToken }).toString();
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3000);
          try {
            const resp = await fetch(target.uri, {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body,
              signal: controller.signal,
            });
            if (resp.ok) delivered += 1;
          } finally {
            clearTimeout(timer);
          }
        } catch {
          // Best-effort delivery; do not block user logout if a downstream RP is unreachable
        }
      }),
    );

    return delivered;
  }
}
