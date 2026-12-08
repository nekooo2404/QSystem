import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { verifyPkceS256, type OidcDiscoveryDocument } from '@qsystem/sso-client';
import { getSsoConfig } from '../config/sso.config';
import { SsoPrismaService } from '../prisma/sso-prisma.service';
import { JwksService } from '../crypto/jwks.service';
import { SsoAuthService, type AuthenticatedSsoSession } from '../auth/sso-auth.service';
import { SsoAuditService } from '../audit/sso-audit.service';
import { SsoMetricsService } from '../observability/sso-metrics.service';
import { generateOpaqueToken, sha256Hex, verifySecret } from '../crypto/hash';
import { assertSafeOutboundUrl, isValidRedirectUri } from '../security/url-guard';
import { validateActiveSession } from '../security/session-validator';

const BACKCHANNEL_LOGOUT_EVENT = 'http://schemas.openid.net/event/backchannel-logout';

@Injectable()
export class OidcService {
  // In-process per-token mutex to serialize concurrent refresh requests (SSO-023)
  private readonly refreshLocks = new Map<string, Promise<unknown>>();

  constructor(
    @Inject(SsoPrismaService) private readonly prisma: SsoPrismaService,
    @Inject(JwksService) private readonly jwks: JwksService,
    @Inject(SsoAuthService) private readonly auth: SsoAuthService,
    @Inject(SsoAuditService) private readonly audit: SsoAuditService,
    @Optional() @Inject(SsoMetricsService) private readonly metrics?: SsoMetricsService,
  ) {}

  getDiscoveryDocument(): OidcDiscoveryDocument & { introspection_endpoint: string } {
    const { issuer } = getSsoConfig();
    return {
      issuer,
      authorization_endpoint: `${issuer}/oauth/authorize`,
      token_endpoint: `${issuer}/oauth/token`,
      userinfo_endpoint: `${issuer}/oauth/userinfo`,
      jwks_uri: `${issuer}/.well-known/jwks.json`,
      revocation_endpoint: `${issuer}/oauth/revoke`,
      introspection_endpoint: `${issuer}/oauth/introspect`,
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
    if (!query.client_id || !query.redirect_uri || !isValidRedirectUri(query.redirect_uri)) {
      throw new BadRequestException({
        error: 'invalid_request',
        error_description: 'Valid client_id and redirect_uri are required',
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
    // Exact redirect_uri matching (anti-Open Redirect — SSO-008)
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

    // Tenant isolation check (SSO-016)
    const allowedTenants = client.allowedTenants ?? [];
    if (allowedTenants.length > 0 && !allowedTenants.includes(session.tenantId)) {
      throw new ForbiddenException({
        error: 'access_denied',
        error_description: 'User tenant is not permitted to access this client',
      });
    }

    // Client-level MFA enforcement (SSO-014, SSO-030: strictly server-side session.amr)
    if (client.mfaPolicy === 'REQUIRED' && !session.amr.includes('mfa') && !session.amr.includes('webauthn')) {
      throw new ForbiddenException({
        error: 'mfa_required',
        error_description: 'This application requires multi-factor authentication (MFA).',
      });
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
    // P1.3: Strict consent invariants — must be in CONSENT_REQUIRED and bound to the same authenticated user
    if (interaction.status !== 'CONSENT_REQUIRED') {
      throw new ForbiddenException({
        code: 'INVALID_INTERACTION_STATE',
        message: 'Phiên cấp quyền không ở trạng thái chờ xác nhận hoặc đã được xử lý.',
      });
    }
    if (interaction.userId && interaction.userId !== session.user.id) {
      throw new ForbiddenException({
        code: 'INTERACTION_USER_MISMATCH',
        message: 'Phiên cấp quyền không thuộc về tài khoản đang đăng nhập.',
      });
    }

    const client = await this.prisma.ssoClient.findUnique({ where: { clientId: interaction.clientId } });
    if (!client || !client.active) {
      throw new ForbiddenException({
        code: 'UNAUTHORIZED_CLIENT',
        message: 'Ứng dụng không tồn tại hoặc đã bị vô hiệu hóa.',
      });
    }
    const allowedTenants = client.allowedTenants ?? [];
    if (allowedTenants.length > 0 && !allowedTenants.includes(session.tenantId)) {
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'Tổ chức của bạn không được phép truy cập ứng dụng này.',
      });
    }
    if (client.mfaPolicy === 'REQUIRED' && !session.amr.includes('mfa') && !session.amr.includes('webauthn')) {
      throw new ForbiddenException({
        code: 'MFA_REQUIRED',
        message: 'Ứng dụng này yêu cầu xác thực đa yếu tố (MFA).',
      });
    }

    // Atomic single-use transition out of CONSENT_REQUIRED (prevents replay / race)
    const nextStatus = decision === 'approve' ? 'APPROVED' : 'DENIED';
    if (typeof this.prisma.ssoInteraction.updateMany === 'function') {
      const claimed = await this.prisma.ssoInteraction.updateMany({
        where: { id: interaction.id, status: 'CONSENT_REQUIRED' },
        data: { status: nextStatus, userId: session.user.id },
      });
      if (claimed.count === 0) {
        throw new ForbiddenException({
          code: 'INTERACTION_ALREADY_PROCESSED',
          message: 'Phiên cấp quyền đã được xử lý trước đó.',
        });
      }
    } else {
      await this.prisma.ssoInteraction.update({
        where: { id: interaction.id },
        data: { status: nextStatus, userId: session.user.id },
      });
    }

    if (decision === 'deny') {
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
    // SSO-021: Disabled client rejected
    if (!client || !client.active) {
      throw new UnauthorizedException({ error: 'invalid_client', error_description: 'Client not found or disabled' });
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
    const allowedGrants = client.allowedGrantTypes?.length
      ? client.allowedGrantTypes
      : ['authorization_code', 'refresh_token'];

    if (!body.grant_type || !allowedGrants.includes(body.grant_type)) {
      throw new BadRequestException({
        error: 'unauthorized_client',
        error_description: `grant_type "${body.grant_type ?? ''}" is not allowed for this client`,
      });
    }

    if (body.grant_type === 'authorization_code') {
      return this.handleAuthorizationCodeGrant(client, body);
    }
    if (body.grant_type === 'refresh_token') {
      return this.handleRefreshTokenGrantSerialized(client, body.refresh_token);
    }
    throw new BadRequestException({
      error: 'unsupported_grant_type',
      error_description: 'Supported grant_types: authorization_code, refresh_token',
    });
  }

  private async handleAuthorizationCodeGrant(
    client: {
      clientId: string;
      allowedAudiences?: string[];
      accessTokenTtlSeconds?: number | null;
      idTokenTtlSeconds?: number | null;
      refreshTokenTtlSeconds?: number | null;
    },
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

    const now = new Date();
    if (
      !record ||
      record.usedAt ||
      record.expiresAt <= now ||
      record.clientId !== client.clientId ||
      record.redirectUri !== body.redirect_uri
    ) {
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'Authorization code is invalid, expired, or already used',
      });
    }

    // P0.4: Authoritative session + user validation (revoked, absolute/idle timeout, user status, stamp)
    const sessionCheck = validateActiveSession(record.session, record.user, now);
    if (!sessionCheck.valid) {
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'User or session is no longer active',
      });
    }

    if (!verifyPkceS256(body.code_verifier, record.codeChallenge)) {
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'PKCE code_verifier verification failed',
      });
    }

    // Atomic single-use claim (SSO-007)
    if (typeof this.prisma.ssoAuthorizationCode.updateMany === 'function') {
      const claimed = await this.prisma.ssoAuthorizationCode.updateMany({
        where: { id: record.id, usedAt: null },
        data: { usedAt: now },
      });
      if (claimed.count === 0) {
        throw new BadRequestException({
          error: 'invalid_grant',
          error_description: 'Authorization code has already been used',
        });
      }
    } else {
      await this.prisma.ssoAuthorizationCode.update({
        where: { id: record.id },
        data: { usedAt: now },
      });
    }

    const bundle = await this.mintTokenBundle({
      client,
      user: record.user,
      sessionId: record.sessionId,
      amr: record.session.amr,
      scope: record.scope,
      nonce: record.nonce ?? undefined,
    });
    this.metrics?.inc('token_issued');
    const { refreshTokenId: _omit, ...response } = bundle;
    return response;
  }

  /** Serializes concurrent refresh attempts for the same tokenHash (SSO-023). */
  private async handleRefreshTokenGrantSerialized(
    client: {
      clientId: string;
      allowedAudiences?: string[];
      accessTokenTtlSeconds?: number | null;
      idTokenTtlSeconds?: number | null;
      refreshTokenTtlSeconds?: number | null;
    },
    rawRefreshToken: string | undefined,
  ) {
    if (!rawRefreshToken) {
      throw new BadRequestException({
        error: 'invalid_request',
        error_description: 'refresh_token is required',
      });
    }
    const lockKey = sha256Hex(rawRefreshToken);
    const prev = this.refreshLocks.get(lockKey) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const nextLock = prev.then(() => gate);
    this.refreshLocks.set(lockKey, nextLock);

    try {
      await prev;
      return await this.handleRefreshTokenGrant(client, rawRefreshToken);
    } finally {
      release();
      if (this.refreshLocks.get(lockKey) === nextLock) {
        this.refreshLocks.delete(lockKey);
      }
    }
  }

  private async handleRefreshTokenGrant(
    client: {
      clientId: string;
      allowedAudiences?: string[];
      accessTokenTtlSeconds?: number | null;
      idTokenTtlSeconds?: number | null;
      refreshTokenTtlSeconds?: number | null;
    },
    rawRefreshToken: string,
  ) {
    const tokenHash = sha256Hex(rawRefreshToken);
    const existing = await this.prisma.ssoRefreshToken.findUnique({
      where: { tokenHash },
      include: { user: true, session: true },
    });

    if (!existing || existing.clientId !== client.clientId) {
      throw new BadRequestException({ error: 'invalid_grant', error_description: 'Invalid refresh_token' });
    }

    const now = new Date();
    // Reuse detection: if a revoked token is presented again, revoke the entire token family (SSO-011)
    if (existing.revokedAt) {
      await this.prisma.ssoRefreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: now },
      });
      this.metrics?.inc('refresh_token_reuse');
      await this.audit.record({
        actorUserId: existing.userId,
        targetUserId: existing.userId,
        tenantId: existing.user.tenantId,
        clientId: client.clientId,
        action: 'REFRESH_TOKEN_REUSE',
        result: 'FAILURE',
        metadata: { familyId: existing.familyId },
      });
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'Refresh token reuse detected; token family revoked',
      });
    }

    // P0.4 + SSO-017 & SSO-018: Refresh token CANNOT outlive session absolute/idle timeout or disabled user
    const sessionCheck = validateActiveSession(existing.session, existing.user, now);
    if (existing.expiresAt <= now || !sessionCheck.valid) {
      if (sessionCheck.reason === 'session_idle_expired') {
        await this.prisma.ssoSession
          .update({
            where: { id: existing.sessionId },
            data: { revokedAt: now },
          })
          .catch(() => undefined);
      }
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'Refresh token, user, or SSO session is no longer valid',
      });
    }

    // Atomic single-use rotation claim
    const claimed = await this.prisma.ssoRefreshToken.updateMany({
      where: { id: existing.id, revokedAt: null },
      data: { revokedAt: now },
    });
    if (claimed && typeof claimed.count === 'number' && claimed.count === 0) {
      await this.prisma.ssoRefreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: now },
      });
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'Concurrent refresh token reuse detected',
      });
    }

    const bundle = await this.mintTokenBundle({
      client,
      user: existing.user,
      sessionId: existing.sessionId,
      amr: existing.session.amr,
      scope: existing.scope,
      familyId: existing.familyId,
    });

    await this.prisma.ssoRefreshToken.update({
      where: { id: existing.id },
      data: { replacedById: bundle.refreshTokenId ?? null },
    });

    this.metrics?.inc('token_refreshed');
    const { refreshTokenId: _omit, ...response } = bundle;
    return response;
  }

  private async mintTokenBundle(params: {
    client: {
      clientId: string;
      allowedAudiences?: string[];
      accessTokenTtlSeconds?: number | null;
      idTokenTtlSeconds?: number | null;
      refreshTokenTtlSeconds?: number | null;
    };
    user: {
      id: string;
      tenantId?: string;
      email: string;
      emailVerified: boolean;
      name: string;
      avatarUrl: string | null;
      groups: string[];
      securityStamp?: string;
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
    const accessTtl = params.client.accessTokenTtlSeconds ?? cfg.accessTokenTtlSeconds;
    const idTtl = params.client.idTokenTtlSeconds ?? cfg.idTokenTtlSeconds;
    const refreshTtl = params.client.refreshTokenTtlSeconds ?? cfg.refreshTokenTtlSeconds;
    const tenantId = params.user.tenantId || 'default';
    const acr = params.amr.includes('mfa') || params.amr.includes('webauthn') ? 'urn:qsystem:aal2' : 'urn:qsystem:aal1';

    const audiences = Array.from(
      new Set([
        params.client.clientId,
        `${cfg.issuer}/oauth/userinfo`,
        ...(params.client.allowedAudiences ?? []),
      ]),
    );

    // RFC 9068 Access Token: typ = "at+jwt" & token_use = "access"
    const accessToken = await this.jwks.signJwt(
      {
        iss: cfg.issuer,
        sub: params.user.id,
        aud: audiences,
        client_id: params.client.clientId,
        tenant_id: tenantId,
        sid: params.sessionId,
        sstamp: params.user.securityStamp ?? '',
        token_use: 'access',
        amr: params.amr,
        acr,
        scope: params.scope,
        email: scopes.includes('email') ? params.user.email : undefined,
        name: scopes.includes('profile') ? params.user.name : undefined,
        groups: scopes.includes('groups') ? params.user.groups : undefined,
        iat: now,
        exp: now + accessTtl,
        jti: generateOpaqueToken(12),
      },
      'at+jwt',
    );

    // OIDC ID Token: typ = "JWT" & token_use = "id"
    const idTokenPayload: Record<string, unknown> = {
      iss: cfg.issuer,
      sub: params.user.id,
      aud: params.client.clientId,
      tenant_id: tenantId,
      sid: params.sessionId,
      token_use: 'id',
      iat: now,
      exp: now + idTtl,
      amr: params.amr,
      acr,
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
    const idToken = await this.jwks.signJwt(idTokenPayload, 'JWT');

    let rawRefreshToken: string | undefined;
    let refreshTokenId: string | undefined;
    if (scopes.includes('offline_access')) {
      rawRefreshToken = generateOpaqueToken(32);
      const created = await this.prisma.ssoRefreshToken.create({
        data: {
          tokenHash: sha256Hex(rawRefreshToken),
          familyId: params.familyId ?? generateOpaqueToken(16),
          clientId: params.client.clientId,
          userId: params.user.id,
          sessionId: params.sessionId,
          scope: params.scope,
          expiresAt: new Date(Date.now() + refreshTtl * 1000),
        },
      });
      refreshTokenId = created.id;
    }

    return {
      access_token: accessToken,
      token_type: 'Bearer' as const,
      expires_in: accessTtl,
      id_token: idToken,
      refresh_token: rawRefreshToken,
      scope: params.scope,
      refreshTokenId,
    };
  }

  /**
   * OIDC UserInfo — strictly requires an Access Token (typ="at+jwt", token_use="access").
   * Rejects ID tokens (SSO-006), revoked tokens, disabled users, or stale securityStamp.
   */
  async getUserInfo(authHeader: string | undefined) {
    if (!authHeader?.startsWith('Bearer ')) {
      throw new UnauthorizedException({ error: 'invalid_token', error_description: 'Missing Bearer token' });
    }
    const cfg = getSsoConfig();
    const token = authHeader.slice(7).trim();
    const claims = await this.jwks.verifyToken<{
      sub: string;
      jti?: string;
      sid?: string;
      sstamp?: string;
      token_use?: string;
      scope?: string;
    }>(token, {
      expectedIssuer: cfg.issuer,
      expectedAudience: `${cfg.issuer}/oauth/userinfo`,
      expectedTyp: 'at+jwt',
    });
    if (!claims?.sub || claims.token_use !== 'access') {
      throw new UnauthorizedException({
        error: 'invalid_token',
        error_description: 'Invalid access token (ID tokens cannot be used for API calls)',
      });
    }

    if (claims.jti && typeof this.prisma.ssoRevokedToken?.findUnique === 'function') {
      const revoked = await this.prisma.ssoRevokedToken.findUnique({ where: { jti: claims.jti } });
      if (revoked) {
        throw new UnauthorizedException({ error: 'invalid_token', error_description: 'Token has been revoked' });
      }
    }

    const user = await this.prisma.ssoUser.findUnique({ where: { id: claims.sub } });
    const now = new Date();
    if (!user || user.status !== 'ACTIVE' || (user.expiresAt && user.expiresAt <= now)) {
      throw new UnauthorizedException({ error: 'invalid_token', error_description: 'User inactive' });
    }
    if (claims.sstamp && user.securityStamp && claims.sstamp !== user.securityStamp) {
      throw new UnauthorizedException({ error: 'invalid_token', error_description: 'Token invalidated by security event' });
    }
    // P0.4: Ensure underlying SSO session is still active (absolute & idle timeout)
    if (claims.sid && typeof this.prisma.ssoSession?.findUnique === 'function') {
      const session = await this.prisma.ssoSession.findUnique({ where: { id: claims.sid } });
      if (session && !validateActiveSession(session, user, now).valid) {
        throw new UnauthorizedException({ error: 'invalid_token', error_description: 'Session expired or revoked' });
      }
    }

    const scopes = (claims.scope ?? 'openid profile email').split(/\s+/);
    const out: Record<string, unknown> = {
      sub: user.id,
      tenant_id: user.tenantId || 'default',
    };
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

  /** RFC 7662 Token Introspection — returns { active: true, ... } or { active: false }. */
  async introspectToken(
    body: { token?: string; client_id?: string; client_secret?: string },
    authHeader?: string,
  ): Promise<Record<string, unknown>> {
    await this.authenticateClient(body.client_id, body.client_secret, authHeader);
    if (!body.token) return { active: false };

    const cfg = getSsoConfig();
    const claims = await this.jwks.verifyToken<{
      sub: string;
      jti?: string;
      sid?: string;
      sstamp?: string;
      client_id?: string;
      tenant_id?: string;
      token_use?: string;
      scope?: string;
      exp?: number;
      iat?: number;
      amr?: string[];
      groups?: string[];
    }>(body.token, {
      expectedIssuer: cfg.issuer,
      expectedTyp: 'at+jwt',
    });

    if (!claims?.sub || claims.token_use !== 'access') {
      return { active: false };
    }
    if (claims.jti && typeof this.prisma.ssoRevokedToken?.findUnique === 'function') {
      const revoked = await this.prisma.ssoRevokedToken.findUnique({ where: { jti: claims.jti } });
      if (revoked) return { active: false };
    }
    const user = await this.prisma.ssoUser.findUnique({ where: { id: claims.sub } });
    if (!user || user.status !== 'ACTIVE' || (user.expiresAt && user.expiresAt <= new Date())) {
      return { active: false };
    }
    if (claims.sstamp && user.securityStamp && claims.sstamp !== user.securityStamp) {
      return { active: false };
    }
    if (claims.sid) {
      const session = await this.prisma.ssoSession.findUnique({ where: { id: claims.sid } });
      if (!validateActiveSession(session, user, new Date()).valid) {
        return { active: false };
      }
    }

    return {
      active: true,
      sub: claims.sub,
      sid: claims.sid,
      client_id: claims.client_id,
      tenant_id: claims.tenant_id ?? user.tenantId ?? 'default',
      scope: claims.scope,
      exp: claims.exp,
      iat: claims.iat,
      amr: claims.amr,
      groups: user.groups,
    };
  }

  /** RFC 7009 Token Revocation — supports both Refresh Tokens and JWT Access Token jti denylist. */
  async revokeToken(body: { token?: string; client_id?: string; client_secret?: string }, authHeader?: string) {
    const client = await this.authenticateClient(body.client_id, body.client_secret, authHeader);
    if (!body.token) return;

    // 1. Revoke if opaque refresh token
    await this.prisma.ssoRefreshToken.updateMany({
      where: { tokenHash: sha256Hex(body.token), revokedAt: null },
      data: { revokedAt: new Date() },
    });

    // 2. Denylist if JWT access token
    const claims = await this.jwks.verifyToken<{ sub?: string; jti?: string; exp?: number }>(body.token);
    if (claims?.jti && typeof this.prisma.ssoRevokedToken?.upsert === 'function') {
      await this.prisma.ssoRevokedToken.upsert({
        where: { jti: claims.jti },
        update: {},
        create: {
          jti: claims.jti,
          userId: claims.sub ?? null,
          reason: 'oauth_revoke',
          expiresAt: new Date((claims.exp ?? Math.floor(Date.now() / 1000) + 900) * 1000),
        },
      });
    }

    await this.audit.record({
      actorUserId: claims?.sub ?? null,
      clientId: client.clientId,
      action: 'TOKEN_REVOKED',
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
        tenantId: session.tenantId,
        action: 'TOKEN_REVOKED',
        ipAddress: this.auth.extractIp(req),
        userAgent: req?.get?.('user-agent'),
        metadata: { type: 'single_logout', sessionId: session.sessionId, backchannelNotified },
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
      } else {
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
          // P1.5: DNS-resolving SSRF guard + disallow redirects
          await assertSafeOutboundUrl(target.uri, true);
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
              redirect: 'error',
              signal: controller.signal,
            });
            if (resp.ok) delivered += 1;
          } finally {
            clearTimeout(timer);
          }
        } catch {
          // Best-effort delivery; blocked SSRF targets or unreachable RPs never stall user logout
        }
      }),
    );

    return delivered;
  }
}
