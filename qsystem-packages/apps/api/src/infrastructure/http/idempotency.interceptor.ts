import { createHash } from 'node:crypto';
import {
  CallHandler,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { catchError, from, mergeMap, of, throwError, type Observable } from 'rxjs';
import { PrismaService } from '../../prisma/prisma.service';
import { IDEMPOTENT_METADATA_KEY } from './idempotent.decorator';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

const EXCLUDED_AUTH_PREFIXES = ['/auth', '/api/auth', '/api/v1/auth'];
const SENSITIVE_RESPONSE_KEYS = new Set([
  'accesstoken',
  'refreshtoken',
  'password',
  'passwordhash',
  'secret',
  'clientsecret',
  'idtoken',
]);

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

export function hashIdempotentPayload(body: unknown): string {
  return createHash('sha256')
    .update(canonicalJson(body ?? {}))
    .digest('hex');
}

export function isExcludedAuthPath(path: string): boolean {
  const normalized = path.toLowerCase();
  return EXCLUDED_AUTH_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  );
}

export function containsSensitiveResponseData(value: unknown, depth = 0): boolean {
  if (depth > 8 || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => containsSensitiveResponseData(item, depth + 1));
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_RESPONSE_KEYS.has(k.toLowerCase())) return true;
    if (containsSensitiveResponseData(v, depth + 1)) return true;
  }
  return false;
}

/**
 * Opt-in, auth-safe HTTP Idempotency interceptor backed by PostgreSQL `idempotency_keys`.
 *
 * Security & consistency guarantees (Section 4.2):
 * - Opt-in ONLY via `@Idempotent()` decorator on eligible business mutation handlers.
 * - All auth/public paths (`/auth/*`, `/api/v1/auth/*`) are unconditionally excluded.
 * - Requires an authenticated `req.user.id` — never falls back to `'anonymous'`.
 * - Refuses to persist any response payload containing sensitive token/secret fields.
 * - First request acquires `(actorId, method, path, key)` lock; retries with identical
 *   payload replay with `X-Idempotency-Replayed: true`; mismatched payload -> 409 CONFLICT.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(Reflector) private readonly reflector?: Reflector,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    if (context.getType() !== 'http') return next.handle();

    // 1. Opt-in gate: only execute on endpoints explicitly marked with @Idempotent()
    const isOptIn = this.reflector
      ? Boolean(
          this.reflector.getAllAndOverride<boolean>(IDEMPOTENT_METADATA_KEY, [
            context.getHandler(),
            context.getClass(),
          ]),
        )
      : false;
    if (!isOptIn) {
      return next.handle();
    }

    const http = context.switchToHttp();
    const req = http.getRequest<Request & { user?: { id?: string } }>();
    const res = http.getResponse<Response>();

    if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
      return next.handle();
    }

    const path = (req.originalUrl || req.url || '/').split('?')[0].replace(/\/+$/, '') || '/';

    // 2. Defense-in-depth: never apply to auth endpoints or unauthenticated requests
    if (isExcludedAuthPath(path)) {
      return next.handle();
    }
    const actorId = req.user?.id?.trim();
    if (!actorId) {
      return next.handle();
    }

    const rawHeader = req.headers['idempotency-key'];
    const key = (Array.isArray(rawHeader) ? rawHeader[0] : rawHeader)?.trim();
    if (!key) {
      return next.handle();
    }

    if (!IDEMPOTENCY_KEY_RE.test(key)) {
      throw new HttpException(
        { code: 'INVALID_IDEMPOTENCY_KEY', message: 'Invalid Idempotency-Key header format' },
        HttpStatus.BAD_REQUEST,
      );
    }

    const method = req.method.toUpperCase();
    const requestHash = hashIdempotentPayload(req.body);
    const now = new Date();
    const ttlMs = Math.max(60_000, Number(process.env.IDEMPOTENCY_TTL_MS ?? DEFAULT_TTL_MS));
    const expiresAt = new Date(now.getTime() + ttlMs);

    const uniqueWhere = {
      actorId_method_path_key: { actorId, method, path, key },
    };

    let acquiredId: string | null = null;
    try {
      const created = await this.prisma.idempotencyKey.create({
        data: {
          actorId,
          method,
          path,
          key,
          requestHash,
          state: 'IN_PROGRESS',
          expiresAt,
        },
        select: { id: true },
      });
      acquiredId = created.id;
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) {
        throw err;
      }
      const existing = await this.prisma.idempotencyKey.findUnique({ where: uniqueWhere });
      if (existing) {
        if (existing.expiresAt <= now) {
          const refreshed = await this.prisma.idempotencyKey.update({
            where: { id: existing.id },
            data: {
              requestHash,
              state: 'IN_PROGRESS',
              statusCode: null,
              responseBody: Prisma.DbNull,
              expiresAt,
            },
            select: { id: true },
          });
          acquiredId = refreshed.id;
        } else if (existing.requestHash !== requestHash) {
          throw new HttpException(
            {
              code: 'IDEMPOTENCY_CONFLICT',
              message: 'Idempotency-Key was already used with a different request payload',
            },
            HttpStatus.CONFLICT,
          );
        } else if (existing.state === 'IN_PROGRESS') {
          throw new HttpException(
            {
              code: 'IDEMPOTENCY_IN_PROGRESS',
              message: 'A request with this Idempotency-Key is currently being processed',
            },
            HttpStatus.CONFLICT,
          );
        } else {
          res.setHeader('X-Idempotency-Replayed', 'true');
          if (existing.statusCode) {
            res.status(existing.statusCode);
          }
          return of(existing.responseBody);
        }
      }
    }

    if (!acquiredId) {
      return next.handle();
    }

    const recordId = acquiredId;
    return next.handle().pipe(
      mergeMap((data) => {
        // Never persist responses containing access/refresh tokens or secrets
        if (containsSensitiveResponseData(data)) {
          return from(
            this.prisma.idempotencyKey
              .delete({ where: { id: recordId } })
              .catch(() => undefined)
              .then(() => data),
          );
        }
        return from(
          this.prisma.idempotencyKey
            .update({
              where: { id: recordId },
              data: {
                state: 'COMPLETED',
                statusCode: res.statusCode || HttpStatus.OK,
                responseBody: (data === undefined ? null : data) as Prisma.InputJsonValue,
              },
            })
            .then(() => data),
        );
      }),
      catchError((err) =>
        from(
          this.prisma.idempotencyKey
            .delete({ where: { id: recordId } })
            .catch(() => undefined),
        ).pipe(mergeMap(() => throwError(() => err))),
      ),
    );
  }
}
