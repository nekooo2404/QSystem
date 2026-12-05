import { HttpException, HttpStatus } from '@nestjs/common';
import * as crypto from 'node:crypto';
import type { Request as ExpressRequest } from 'express';
import { isProductionLike } from '../config/env.config';

export const CSRF_COOKIE = 'qsystem_csrf';
export const CSRF_HEADER = 'x-csrf-token';
export const REQUESTED_WITH_HEADER = 'x-requested-with';
export const REQUESTED_WITH_VALUE = 'QSystem';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function readSingleHeader(raw: string | string[] | undefined): string | undefined {
  const val = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = typeof val === 'string' ? val.trim() : '';
  return trimmed.length > 0 ? trimmed : undefined;
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/** Parse a raw HTTP `Cookie` header into a key/value map (used by Socket.IO handshakes). */
export function parseCookieHeader(raw: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

/** Sanitize a request's User-Agent string into a bounded device descriptor for session listings. */
export function extractDeviceInfo(req?: {
  headers?: Record<string, string | string[] | undefined>;
}): string | null {
  const ua = readSingleHeader(req?.headers?.['user-agent']);
  if (!ua) return null;
  const cleaned = ua.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  return cleaned.length > 200 ? cleaned.slice(0, 200) : cleaned;
}

/**
 * Same-origin check for cookie-authenticated endpoints (refresh, logout, cookie writes).
 * Rejects invalid or cross-origin `Origin` / `Referer` headers with coded 403 `CSRF_FORBIDDEN`.
 */
export function assertSameOriginCsrf(req: ExpressRequest): void {
  const rawOrigin = readSingleHeader(req.headers.origin);
  const rawReferer = readSingleHeader(req.headers.referer);

  let requestOrigin: string | undefined;
  const source = rawOrigin || rawReferer;
  if (source) {
    try {
      requestOrigin = new URL(source).origin.toLowerCase();
    } catch {
      throw new HttpException(
        { code: 'CSRF_FORBIDDEN', message: 'Invalid request origin' },
        HttpStatus.FORBIDDEN,
      );
    }
  }

  if (!requestOrigin) {
    const requireOrigin =
      process.env.STRICT_CSRF_ORIGIN === 'true' ||
      (isProductionLike() && process.env.STRICT_CSRF_ORIGIN !== 'false');
    if (requireOrigin) {
      throw new HttpException(
        { code: 'CSRF_FORBIDDEN', message: 'Origin header is required for cookie auth requests' },
        HttpStatus.FORBIDDEN,
      );
    }
    return;
  }

  const allowed = new Set<string>();
  for (const raw of [process.env.CORS_ORIGINS ?? '', process.env.APP_ORIGIN ?? '']) {
    for (const entry of raw.split(',')) {
      const trimmed = entry.trim().toLowerCase();
      if (trimmed) allowed.add(trimmed);
    }
  }

  const trustProxy = process.env.TRUST_PROXY?.trim() === 'true';
  const getHeader = (name: string): string | undefined =>
    typeof req.get === 'function' ? req.get(name) : readSingleHeader(req.headers[name.toLowerCase()]);
  const protoRaw =
    (trustProxy ? getHeader('x-forwarded-proto')?.split(',')[0]?.trim() : undefined) ||
    req.protocol ||
    'http';
  const proto = protoRaw.toLowerCase();
  const host = getHeader('host')?.trim();
  if (host) {
    allowed.add(`${proto}://${host.toLowerCase()}`);
  }
  const forwardedHost = getHeader('x-forwarded-host')?.split(',')[0]?.trim();
  if (forwardedHost && (!isProductionLike() || trustProxy)) {
    allowed.add(`${proto}://${forwardedHost.toLowerCase()}`);
  }

  if (!allowed.has(requestOrigin)) {
    throw new HttpException(
      { code: 'CSRF_FORBIDDEN', message: 'Cross-origin cookie request rejected' },
      HttpStatus.FORBIDDEN,
    );
  }
}

/**
 * Double-guard CSRF enforcement for mutating HTTP requests authenticated via
 * `httpOnly` access cookie:
 * 1. Enforces same-origin `Origin`/`Referer` check (`assertSameOriginCsrf`).
 * 2. Requires either a timing-safe Double-Submit match (`X-CSRF-Token === qsystem_csrf`)
 *    when the CSRF cookie is present, or the non-simple custom header
 *    `X-Requested-With: QSystem` (blocks HTML forms and triggers CORS preflight).
 */
export function assertCookieWriteCsrf(req: ExpressRequest): void {
  const method = (req.method ?? 'GET').toUpperCase();
  if (!MUTATING_METHODS.has(method)) return;

  assertSameOriginCsrf(req);

  const cookies = (req.cookies as Record<string, string> | undefined) ?? {};
  const csrfCookie = typeof cookies[CSRF_COOKIE] === 'string' ? cookies[CSRF_COOKIE].trim() : '';
  const csrfHeader = readSingleHeader(req.headers[CSRF_HEADER]);
  const requestedWith = readSingleHeader(req.headers[REQUESTED_WITH_HEADER]);

  if (csrfCookie) {
    if (!csrfHeader || !timingSafeStringEqual(csrfCookie, csrfHeader)) {
      throw new HttpException(
        { code: 'CSRF_FORBIDDEN', message: 'Invalid or missing CSRF token' },
        HttpStatus.FORBIDDEN,
      );
    }
    return;
  }

  if (requestedWith !== REQUESTED_WITH_VALUE) {
    throw new HttpException(
      { code: 'CSRF_FORBIDDEN', message: 'Missing required CSRF protection header' },
      HttpStatus.FORBIDDEN,
    );
  }
}
