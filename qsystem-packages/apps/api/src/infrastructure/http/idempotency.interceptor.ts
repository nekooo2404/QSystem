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
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { catchError, from, mergeMap, of, throwError, type Observable } from 'rxjs';
import { PrismaService } from '../../prisma/prisma.service';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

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

/**
 * HTTP Idempotency interceptor backed by PostgreSQL `idempotency_keys`.
 *
 * When a client sends `Idempotency-Key` on a mutating request (POST/PUT/PATCH/DELETE):
 * - First request acquires the `(actorId, method, path, key)` lock and stores the
 *   resulting statusCode + JSON response body.
 * - Retried request with the same key and payload replays the stored response with
 *   `X-Idempotency-Replayed: true` without re-executing the business logic.
 * - Retried request with the same key but different payload fails with 409
 *   `IDEMPOTENCY_CONFLICT`.
 * - Concurrent in-flight duplicate fails fast with 409 `IDEMPOTENCY_IN_PROGRESS`.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    if (context.getType() !== 'http') return next.handle();
    const http = context.switchToHttp();
    const req = http.getRequest<
      Request & { user?: { id?: string } }
    >();
    const res = http.getResponse<Response>();

    if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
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

    const actorId = req.user?.id ?? 'anonymous';
    const method = req.method.toUpperCase();
    const path = (req.originalUrl || req.url || '/').split('?')[0].replace(/\/+$/, '') || '/';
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
      mergeMap((data) =>
        from(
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
        ),
      ),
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
