import { Inject, Injectable } from '@nestjs/common';
import { SsoPrismaService } from '../prisma/sso-prisma.service';
import { sha256Hex } from '../crypto/hash';
import { assertSafeOutboundUrl } from '../security/url-guard';

export type AuditSeverity = 'INFO' | 'WARNING' | 'HIGH' | 'CRITICAL';

export const AUDIT_EVENT_SEVERITY: Record<string, AuditSeverity> = {
  LOGIN_SUCCESS: 'INFO',
  LOGIN_FAILED: 'WARNING',
  ACCOUNT_LOCKED: 'WARNING',
  MFA_FAILED: 'WARNING',
  MFA_RESET: 'HIGH',
  PASSWORD_CHANGED: 'INFO',
  PASSWORD_RESET: 'WARNING',
  REFRESH_TOKEN_REUSE: 'HIGH',
  TOKEN_REVOKED: 'INFO',
  ROLE_CHANGED: 'HIGH',
  ADMIN_PRIVILEGE_GRANTED: 'CRITICAL',
  CLIENT_CONFIG_CHANGED: 'HIGH',
  REDIRECT_URI_CHANGED: 'HIGH',
  SIGNING_KEY_ROTATED: 'HIGH',
  USER_DISABLED: 'HIGH',
  SUSPICIOUS_LOGIN: 'HIGH',
  AUDIT_LOG_TAMPERING: 'CRITICAL',
};

const SENSITIVE_KEY_RE =
  /(password|passwd|secret|token|authorization|cookie|otp|totp|private_?key|recovery_?code|mfa_?secret)/i;

export function redactAuditMetadata(
  input: unknown,
  depth = 0,
): Record<string, unknown> | undefined {
  if (!input || typeof input !== 'object' || depth > 5) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (SENSITIVE_KEY_RE.test(k)) {
      out[k] = '[REDACTED]';
      continue;
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = redactAuditMetadata(v, depth + 1);
    } else if (typeof v === 'string' && v.startsWith('Bearer ')) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function computeAuditEntryHash(
  prevHash: string | null,
  canonical: {
    action: string;
    severity: string;
    actorUserId: string | null;
    targetUserId: string | null;
    tenantId: string | null;
    clientId: string | null;
    targetType?: string | null;
    targetId?: string | null;
    result: string;
    ipAddress: string | null;
    userAgent?: string | null;
    correlationId?: string | null;
    metadata?: Record<string, unknown> | null;
    createdAtIso: string;
  },
): string {
  const normalized = {
    action: canonical.action,
    severity: canonical.severity,
    actorUserId: canonical.actorUserId ?? null,
    targetUserId: canonical.targetUserId ?? null,
    tenantId: canonical.tenantId ?? null,
    clientId: canonical.clientId ?? null,
    targetType: canonical.targetType ?? null,
    targetId: canonical.targetId ?? null,
    result: canonical.result,
    ipAddress: canonical.ipAddress ?? null,
    userAgent: canonical.userAgent ?? null,
    correlationId: canonical.correlationId ?? null,
    metadata: canonical.metadata ?? null,
    createdAtIso: canonical.createdAtIso,
  };
  return sha256Hex(`${prevHash ?? 'GENESIS'}|${JSON.stringify(normalized)}`);
}

const AUDIT_ADVISORY_LOCK_KEY = 98421077;

/**
 * Distributed Tamper-Evident Audit Log Service (P1.6):
 * - Uses PostgreSQL transaction + pg_advisory_xact_lock when backed by real PG so multi-replica
 *   writes serialize cleanly with zero forked hash chains.
 * - Hashes FULL canonical payload (including targetType, targetId, userAgent, correlationId, metadata).
 * - Cursor-based full-log verification (not capped at 500 rows).
 * - Optional SIEM webhook forwarding (`SSO_SIEM_WEBHOOK_URL`) + loud stderr alert on write failure.
 */
@Injectable()
export class SsoAuditService {
  constructor(@Inject(SsoPrismaService) private readonly prisma: SsoPrismaService) {}

  async record(entry: {
    actorUserId?: string | null;
    targetUserId?: string | null;
    tenantId?: string | null;
    clientId?: string | null;
    action: string;
    severity?: AuditSeverity;
    result?: 'SUCCESS' | 'FAILURE';
    targetType?: string;
    targetId?: string;
    ipAddress?: string;
    userAgent?: string;
    correlationId?: string;
    metadata?: Record<string, unknown>;
    failClosed?: boolean;
  }): Promise<void> {
    const severity: AuditSeverity = entry.severity ?? AUDIT_EVENT_SEVERITY[entry.action] ?? 'INFO';
    const result = entry.result ?? 'SUCCESS';
    const sanitizedMetadata = redactAuditMetadata(entry.metadata) ?? null;
    let recordedAt = new Date();

    const writeInside = async (tx: SsoPrismaService) => {
      if (typeof tx.$executeRawUnsafe === 'function') {
        await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(${AUDIT_ADVISORY_LOCK_KEY})`);
      }
      const latest =
        typeof tx.ssoAuditLog?.findFirst === 'function'
          ? await tx.ssoAuditLog.findFirst({
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              select: { entryHash: true, createdAt: true },
            })
          : null;
      const prevHash = latest?.entryHash ?? null;
      // Guarantee strictly monotonic createdAt under pg_advisory_xact_lock so concurrent
      // same-millisecond writes always preserve deterministic hash-chain ordering.
      const minNextMs =
        latest?.createdAt instanceof Date ? latest.createdAt.getTime() + 1 : Date.now();
      const now = new Date(Math.max(Date.now(), minNextMs));
      recordedAt = now;

      const entryHash = computeAuditEntryHash(prevHash, {
        action: entry.action,
        severity,
        actorUserId: entry.actorUserId ?? null,
        targetUserId: entry.targetUserId ?? null,
        tenantId: entry.tenantId ?? null,
        clientId: entry.clientId ?? null,
        targetType: entry.targetType ?? null,
        targetId: entry.targetId ?? null,
        result,
        ipAddress: entry.ipAddress ?? null,
        userAgent: entry.userAgent ?? null,
        correlationId: entry.correlationId ?? null,
        metadata: sanitizedMetadata,
        createdAtIso: now.toISOString(),
      });

      return tx.ssoAuditLog.create({
        data: {
          actorUserId: entry.actorUserId ?? null,
          targetUserId: entry.targetUserId ?? null,
          tenantId: entry.tenantId ?? null,
          clientId: entry.clientId ?? null,
          action: entry.action,
          severity,
          result,
          targetType: entry.targetType ?? null,
          targetId: entry.targetId ?? null,
          ipAddress: entry.ipAddress ?? null,
          userAgent: entry.userAgent ?? null,
          correlationId: entry.correlationId ?? null,
          prevHash,
          entryHash,
          metadata: (sanitizedMetadata ?? undefined) as object | undefined,
          createdAt: now,
        },
      });
    };

    try {
      const created =
        typeof this.prisma.$transaction === 'function'
          ? await this.prisma.$transaction((tx) => writeInside(tx as unknown as SsoPrismaService))
          : await writeInside(this.prisma);

      void this.forwardToSiem({
        eventType: entry.action,
        severity,
        timestamp: recordedAt.toISOString(),
        actorId: entry.actorUserId ?? null,
        targetUserId: entry.targetUserId ?? null,
        tenantId: entry.tenantId ?? null,
        clientId: entry.clientId ?? null,
        sourceIp: entry.ipAddress ?? null,
        result,
        correlationId: entry.correlationId ?? null,
        entryHash: (created as { entryHash?: string } | undefined)?.entryHash ?? null,
      });
    } catch (err) {
      console.error(
        JSON.stringify({
          level: 'error',
          severity: 'CRITICAL',
          event: 'SSO_AUDIT_WRITE_FAILED',
          action: entry.action,
          message: err instanceof Error ? err.message : String(err),
        }),
      );
      if (entry.failClosed) {
        throw err;
      }
    }
  }

  private async forwardToSiem(payload: Record<string, unknown>): Promise<void> {
    const siemUrl = process.env.SSO_SIEM_WEBHOOK_URL?.trim();
    if (!siemUrl) return;
    try {
      await assertSafeOutboundUrl(siemUrl, false);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      try {
        await fetch(siemUrl, {
          method: 'POST',
          redirect: 'error',
          headers: {
            'Content-Type': 'application/json',
            ...(process.env.SSO_SIEM_BEARER_TOKEN
              ? { Authorization: `Bearer ${process.env.SSO_SIEM_BEARER_TOKEN}` }
              : {}),
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // SIEM forwarding is asynchronous best-effort; DB audit remains source of truth
    }
  }

  /** Full-chain cursor verification across all audit entries (no 500-row cap). */
  async verifyIntegrity(batchSize = 500): Promise<{ valid: boolean; checked: number; brokenAtId?: string }> {
    let expectedPrev: string | null = null;
    let checked = 0;
    let cursorId: string | undefined;

    while (true) {
      const logs = await this.prisma.ssoAuditLog.findMany({
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: batchSize,
        ...(cursorId ? { skip: 1, cursor: { id: cursorId } } : {}),
      });
      if (logs.length === 0) break;

      for (const row of logs) {
        if (!row.entryHash) continue;
        checked += 1;
        if (checked > 1 && row.prevHash !== expectedPrev) {
          return { valid: false, checked, brokenAtId: row.id };
        }
        const recomputed = computeAuditEntryHash(row.prevHash, {
          action: row.action,
          severity: row.severity,
          actorUserId: row.actorUserId,
          targetUserId: row.targetUserId,
          tenantId: row.tenantId,
          clientId: row.clientId,
          targetType: row.targetType ?? null,
          targetId: row.targetId ?? null,
          result: row.result,
          ipAddress: row.ipAddress,
          userAgent: row.userAgent ?? null,
          correlationId: row.correlationId ?? null,
          metadata: (row.metadata as Record<string, unknown> | null) ?? null,
          createdAtIso: row.createdAt.toISOString(),
        });
        if (recomputed !== row.entryHash) {
          return { valid: false, checked, brokenAtId: row.id };
        }
        expectedPrev = row.entryHash;
      }

      if (logs.length < batchSize) break;
      cursorId = logs[logs.length - 1].id;
    }

    return { valid: true, checked };
  }
}
