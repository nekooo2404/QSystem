import { Inject, Injectable } from '@nestjs/common';
import { SsoPrismaService } from '../prisma/sso-prisma.service';
import { sha256Hex } from '../crypto/hash';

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
    result: string;
    ipAddress: string | null;
    createdAtIso: string;
  },
): string {
  return sha256Hex(`${prevHash ?? 'GENESIS'}|${JSON.stringify(canonical)}`);
}

@Injectable()
export class SsoAuditService {
  private lastHash: string | null = null;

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
  }): Promise<void> {
    try {
      const severity: AuditSeverity =
        entry.severity ?? AUDIT_EVENT_SEVERITY[entry.action] ?? 'INFO';
      const result = entry.result ?? 'SUCCESS';
      const now = new Date();
      const sanitizedMetadata = redactAuditMetadata(entry.metadata);

      if (this.lastHash === null && typeof this.prisma.ssoAuditLog?.findFirst === 'function') {
        const latest = await this.prisma.ssoAuditLog.findFirst({
          orderBy: { createdAt: 'desc' },
          select: { entryHash: true },
        });
        this.lastHash = latest?.entryHash ?? null;
      }

      const prevHash = this.lastHash;
      const entryHash = computeAuditEntryHash(prevHash, {
        action: entry.action,
        severity,
        actorUserId: entry.actorUserId ?? null,
        targetUserId: entry.targetUserId ?? null,
        tenantId: entry.tenantId ?? null,
        clientId: entry.clientId ?? null,
        result,
        ipAddress: entry.ipAddress ?? null,
        createdAtIso: now.toISOString(),
      });

      await this.prisma.ssoAuditLog.create({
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
          metadata: sanitizedMetadata as object | undefined,
          createdAt: now,
        },
      });
      this.lastHash = entryHash;
    } catch {
      // Never fail primary auth flow on audit write error
    }
  }

  /** Verify integrity of the audit hash chain to detect tampering. */
  async verifyIntegrity(limit = 500): Promise<{ valid: boolean; checked: number; brokenAtId?: string }> {
    const logs = await this.prisma.ssoAuditLog.findMany({
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    let expectedPrev: string | null = null;
    let checked = 0;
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
        result: row.result,
        ipAddress: row.ipAddress,
        createdAtIso: row.createdAt.toISOString(),
      });
      if (recomputed !== row.entryHash) {
        return { valid: false, checked, brokenAtId: row.id };
      }
      expectedPrev = row.entryHash;
    }
    return { valid: true, checked };
  }
}
