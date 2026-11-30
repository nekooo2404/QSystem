import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomUUID } from 'node:crypto';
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
import { catchError, defer, from, mergeMap, of, throwError, type Observable } from 'rxjs';
import { PrismaService } from '../../prisma/prisma.service';
import { IDEMPOTENT_METADATA_KEY } from './idempotent.decorator';

export interface IdempotencyTxScope {
  readonly recordId: string;
  readonly claimToken: string;
  committed: boolean;
}

const idempotencyTxStore = new AsyncLocalStorage<IdempotencyTxScope>();

export function currentIdempotencyScope(): IdempotencyTxScope | undefined {
  return idempotencyTxStore.getStore();
}

/**
 * Commit idempotency completion INSIDE the same PostgreSQL transaction as the
 * business mutation (Section 5.1). If the fencing token was lost, throws 409
 * so the surrounding Prisma transaction rolls back the business write too.
 */
export async function completeIdempotencyInTx(
  tx: { idempotencyKey?: { updateMany(args: unknown): Promise<{ count: number }> } },
  responseBody: unknown,
  statusCode = HttpStatus.OK,
): Promise<boolean> {
  const scope = idempotencyTxStore.getStore();
  if (!scope || scope.committed || !tx.idempotencyKey) {
    return false;
  }
  if (containsSensitiveResponseData(responseBody)) {
    return false;
  }
  const result = await tx.idempotencyKey.updateMany({
    where: {
      id: scope.recordId,
      state: 'IN_PROGRESS',
      claimToken: scope.claimToken,
    },
    data: {
      state: 'COMPLETED',
      statusCode,
      responseBody: (responseBody === undefined ? null : responseBody) as Prisma.InputJsonValue,
      claimUntil: null,
    },
  });
  if (result.count !== 1) {
    throw new HttpException(
      {
        code: 'IDEMPOTENCY_FENCE_LOST',
        message: 'Idempotency claim was lost before transactional commit',
      },
      HttpStatus.CONFLICT,
    );
  }
  scope.committed = true;
  return true;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_CLAIM_LEASE_MS = 2 * 60 * 1000;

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

/** Minimal store contract kept explicit so the claim protocol is unit-testable. */
export interface IdempotencyClaimStore {
  idempotencyKey: {
    create(args: unknown): Promise<{ id: string }>;
    findUnique(args: unknown): Promise<{
      id: string;
      requestHash: string;
      state: string;
      statusCode?: number | null;
      responseBody?: unknown;
      expiresAt: Date;
      claimUntil?: Date | null;
      claimToken?: string | null;
    } | null>;
    updateMany(args: unknown): Promise<{ count: number }>;
    update(args: unknown): Promise<unknown>;
    delete(args: unknown): Promise<unknown>;
  };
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
    @Inject(PrismaService) private readonly prisma: PrismaService & IdempotencyClaimStore,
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
    const claimLeaseMs = Math.max(
      10_000,
      Number(process.env.IDEMPOTENCY_CLAIM_LEASE_MS ?? DEFAULT_CLAIM_LEASE_MS),
    );

    const uniqueWhere = {
      actorId_method_path_key: { actorId, method, path, key },
    };

    let acquiredId: string | null = null;
    let claimToken: string | null = null;
    try {
      claimToken = randomUUID();
      const created = await this.prisma.idempotencyKey.create({
        data: {
          actorId,
          method,
          path,
          key,
          requestHash,
          state: 'IN_PROGRESS',
          expiresAt,
          claimToken,
          claimUntil: new Date(now.getTime() + claimLeaseMs),
          attempts: 1,
        },
        select: { id: true },
      });
      acquiredId = created.id;
    } catch (err) {
      const errorCode = err instanceof Prisma.PrismaClientKnownRequestError
        ? err.code
        : (err && typeof err === 'object' && 'code' in err ? (err as { code?: unknown }).code : undefined);
      if (errorCode !== 'P2002') {
        throw err;
      }
      const existing = await this.prisma.idempotencyKey.findUnique({ where: uniqueWhere });
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new HttpException(
            {
              code: 'IDEMPOTENCY_CONFLICT',
              message: 'Idempotency-Key was already used with a different request payload',
            },
            HttpStatus.CONFLICT,
          );
        } else if (existing.state === 'COMPLETED' && existing.expiresAt > now) {
          res.setHeader('X-Idempotency-Replayed', 'true');
          if (existing.statusCode) {
            res.status(existing.statusCode);
          }
          return of(existing.responseBody);
        }

        const leaseExpired = !existing.claimUntil || existing.claimUntil <= now;
        const keyExpired = existing.expiresAt <= now;
        const canReclaim =
          existing.state === 'FAILED' ||
          (existing.state === 'COMPLETED' && keyExpired) ||
          (existing.state === 'IN_PROGRESS' && leaseExpired);
        if (canReclaim) {
          claimToken = randomUUID();
          const claimed = await this.prisma.idempotencyKey.updateMany({
            where: {
              id: existing.id,
              requestHash,
              OR: [
                { state: 'FAILED' },
                { state: 'COMPLETED', expiresAt: { lte: now } },
                {
                  state: 'IN_PROGRESS',
                  OR: [{ claimUntil: null }, { claimUntil: { lte: now } }],
                },
              ],
            },
            data: {
              state: 'IN_PROGRESS',
              statusCode: null,
              responseBody: Prisma.DbNull,
              expiresAt,
              claimToken,
              claimUntil: new Date(now.getTime() + claimLeaseMs),
              attempts: { increment: 1 },
            },
          });
          if (claimed.count === 1) {
            acquiredId = existing.id;
          } else {
            throw new HttpException(
              {
                code: 'IDEMPOTENCY_IN_PROGRESS',
                message: 'A request with this Idempotency-Key is currently being processed',
              },
              HttpStatus.CONFLICT,
            );
          }
        } else if (existing.state === 'IN_PROGRESS') {
          throw new HttpException(
            {
              code: 'IDEMPOTENCY_IN_PROGRESS',
              message: 'A request with this Idempotency-Key is currently being processed',
            },
            HttpStatus.CONFLICT,
          );
        } else {
          throw new HttpException(
            { code: 'IDEMPOTENCY_IN_PROGRESS', message: 'Idempotency record is not replayable yet' },
            HttpStatus.CONFLICT,
          );
        }
      }
    }

    if (!acquiredId || !claimToken) {
      return next.handle();
    }

    const recordId = acquiredId;
    const recordClaimToken = claimToken;
    const txScope: IdempotencyTxScope = {
      recordId,
      claimToken: recordClaimToken,
      committed: false,
    };

    return defer(() => idempotencyTxStore.run(txScope, () => next.handle())).pipe(
      mergeMap((data) => {
        if (txScope.committed) {
          return of(data);
        }
        // Never persist responses containing access/refresh tokens or secrets
        if (containsSensitiveResponseData(data)) {
          return from(
            this.prisma.idempotencyKey
              .delete({ where: { id: recordId } })
              .catch(() => undefined)
              .then(() => data),
          );
        }
        const finalize = typeof this.prisma.idempotencyKey.updateMany === 'function'
          ? this.prisma.idempotencyKey.updateMany({
              where: { id: recordId, state: 'IN_PROGRESS', claimToken: recordClaimToken },
              data: {
                state: 'COMPLETED',
                statusCode: res.statusCode || HttpStatus.OK,
                responseBody: (data === undefined ? null : data) as Prisma.InputJsonValue,
                claimUntil: null,
              },
            })
          : this.prisma.idempotencyKey
              .update({
                where: { id: recordId },
                data: {
                  state: 'COMPLETED',
                  statusCode: res.statusCode || HttpStatus.OK,
                  responseBody: (data === undefined ? null : data) as Prisma.InputJsonValue,
                },
              })
              .then(() => ({ count: 1 }));
        return from(finalize.then((result) => {
              if (result.count !== 1) {
                throw new HttpException(
                  { code: 'IDEMPOTENCY_FENCE_LOST', message: 'Idempotency claim was lost before finalization' },
                  HttpStatus.CONFLICT,
                );
              }
              return data;
            }));
      }),
      catchError((err) => {
        if (txScope.committed) {
          return throwError(() => err);
        }
        return from(
          (typeof this.prisma.idempotencyKey.updateMany === 'function'
            ? this.prisma.idempotencyKey.updateMany({
                where: { id: recordId, state: 'IN_PROGRESS', claimToken: recordClaimToken },
                data: { state: 'FAILED', claimUntil: null },
              })
            : this.prisma.idempotencyKey.delete({ where: { id: recordId } }))
            .catch(() => undefined),
        ).pipe(mergeMap(() => throwError(() => err)));
      }),
    );
  }
}
