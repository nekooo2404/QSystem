import { randomUUID } from 'node:crypto';
import { ForbiddenException } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request as ExpressRequest, Response as ExpressResponse, NextFunction } from 'express';
import { getSsoConfig } from '../config/sso.config';

export function validateSsoRuntimeEnv(): void {
  if (process.env.NODE_ENV !== 'production' || process.env.SSO_SKIP_DB_CONNECT === 'true') {
    return;
  }
  const hasMasterKey = Boolean(
    process.env.SSO_MASTER_KEY?.trim() ||
      process.env.SSO_MASTER_KEY_FILE?.trim() ||
      process.env.SSO_KMS_PROVIDER?.trim() === 'vault',
  );
  if (!hasMasterKey) {
    throw new Error(
      'SECURITY ERROR (P0.2): SSO_MASTER_KEY(_FILE) or SSO_KMS_PROVIDER=vault is required in production.',
    );
  }
  const hasDb = Boolean(
    process.env.SSO_DATABASE_URL?.trim() ||
      process.env.SSO_DATABASE_URL_FILE?.trim() ||
      process.env.DATABASE_URL_FILE?.trim(),
  );
  if (!hasDb) {
    throw new Error('SECURITY ERROR: SSO_DATABASE_URL or SSO_DATABASE_URL_FILE is required.');
  }
}

export function applySsoHttpHardening(app: NestExpressApplication): void {
  const cfg = getSsoConfig();
  const expressApp = app.getHttpAdapter().getInstance();

  expressApp.disable('x-powered-by');
  if (process.env.TRUST_PROXY?.trim() !== 'false') {
    expressApp.set('trust proxy', 1);
  }

  // Body size limits matching main QSystem API
  const bodyLimit = process.env.SSO_BODY_LIMIT?.trim() || '512kb';
  app.useBodyParser('json', { limit: bodyLimit });
  app.useBodyParser('urlencoded', { extended: false, limit: bodyLimit });

  // Strict security headers + Correlation ID
  app.use((req: ExpressRequest, res: ExpressResponse, next: NextFunction) => {
    const correlationId = (req.headers['x-request-id'] as string | undefined)?.trim() || randomUUID();
    res.setHeader('X-Request-Id', correlationId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    if (process.env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.enableCors({
    origin: cfg.corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-SSO-CSRF', 'X-Request-Id'],
  });
}

/**
 * CSRF protection for cookie-authenticated mutating SSO endpoints (P0.6):
 * Verifies Origin/Referer against configured CORS allowlist OR host origin.
 */
export function assertSsoCsrf(req: ExpressRequest): void {
  if (!req || process.env.NODE_ENV === 'test') return;
  const method = (req.method ?? 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;

  const rawOrigin = Array.isArray(req.headers?.origin) ? req.headers.origin[0] : req.headers?.origin;
  const rawReferer = Array.isArray(req.headers?.referer) ? req.headers.referer[0] : req.headers?.referer;
  const source = rawOrigin?.trim() || rawReferer?.trim();

  if (!source) {
    if (process.env.NODE_ENV === 'production' && !req.headers?.['x-requested-with'] && !req.headers?.['x-sso-csrf']) {
      throw new ForbiddenException({
        code: 'CSRF_FORBIDDEN',
        message: 'Origin or X-Requested-With header is required for cookie-authenticated requests.',
      });
    }
    return;
  }

  let origin: string;
  try {
    origin = new URL(source).origin.toLowerCase();
  } catch {
    throw new ForbiddenException({ code: 'CSRF_FORBIDDEN', message: 'Invalid Origin header.' });
  }

  const cfg = getSsoConfig();
  const allowed = new Set(cfg.corsOrigins.map((o) => o.toLowerCase()));
  const host = req.get?.('host')?.trim().toLowerCase();
  const fwdHost = req.get?.('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase();
  const proto = (req.get?.('x-forwarded-proto')?.split(',')[0]?.trim() || req.protocol || 'http').toLowerCase();
  if (host) allowed.add(`${proto}://${host}`);
  if (fwdHost) allowed.add(`${proto}://${fwdHost}`);

  if (!allowed.has(origin)) {
    throw new ForbiddenException({
      code: 'CSRF_FORBIDDEN',
      message: `Cross-origin request from "${origin}" rejected.`,
    });
  }
}
