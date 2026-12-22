import { Inject, Injectable, Optional } from '@nestjs/common';
import { CacheService } from '../infrastructure/cache/cache.service';

export interface ActiveSessionRecord {
  sid: string;
  userId: string;
  role: string;
  authenticatedAt: string;
  expiresAt: string;
  ssoSid?: string;
}

const SESSION_PREFIX = 'iam:sess:';
const SESSION_REVOKED_PREFIX = 'iam:sess-revoked:';
const USER_REVOKED_BEFORE_PREFIX = 'iam:user-revoked-before:';
const LOGOUT_JTI_PREFIX = 'iam:sso-logout-jti:';
const SSO_SID_REVOKED_PREFIX = 'iam:sso-sid-revoked:';

const ACCESS_TTL_SECONDS = 15 * 60;
const REVOCATION_TTL_SECONDS = 16 * 60;
const DEFAULT_LOGOUT_JTI_TTL_SECONDS = 600;
const MAX_FALLBACK_ENTRIES = 5_000;

interface FallbackEntry {
  value: unknown;
  expiresAt: number;
}

/**
 * Redis-backed (via CacheService) session registry & instant revocation store.
 *
 * - Stores active session records (`iam:sess:<sid>`) with short access TTL.
 * - Tracks per-session tombstones (`iam:sess-revoked:<sid>`) and per-user
 *   revocation watermarks (`iam:user-revoked-before:<userId>`) so logout,
 *   remote session revoke, password change, or token reuse detection take
 *   effect immediately (0s delay) across all instances.
 */
@Injectable()
export class SessionStoreService {
  private readonly fallback = new Map<string, FallbackEntry>();

  constructor(
    @Optional() @Inject(CacheService) private readonly cache?: CacheService,
  ) {}

  private async getKey<T>(key: string, failClosed = false): Promise<T | null> {
    if (this.cache) {
      return failClosed ? this.cache.get<T>(key, { failClosed: true }) : this.cache.get<T>(key);
    }
    const entry = this.fallback.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.fallback.delete(key);
      return null;
    }
    return entry.value as T;
  }

  private async setKey(
    key: string,
    value: unknown,
    ttlSeconds: number,
    failClosed = false,
  ): Promise<void> {
    if (this.cache) {
      if (failClosed) {
        await this.cache.set(key, value, ttlSeconds, { failClosed: true });
      } else {
        await this.cache.set(key, value, ttlSeconds);
      }
      return;
    }
    const now = Date.now();
    if (this.fallback.size >= MAX_FALLBACK_ENTRIES) {
      for (const [k, entry] of this.fallback.entries()) {
        if (entry.expiresAt <= now) {
          this.fallback.delete(k);
        }
      }
      if (this.fallback.size >= MAX_FALLBACK_ENTRIES) {
        const oldest = this.fallback.keys().next().value;
        if (oldest) this.fallback.delete(oldest);
      }
    }
    this.fallback.set(key, {
      value,
      expiresAt: now + ttlSeconds * 1000,
    });
  }

  private async delKey(key: string): Promise<void> {
    if (this.cache) {
      await this.cache.del(key);
      return;
    }
    this.fallback.delete(key);
  }

  async registerSession(record: ActiveSessionRecord, ttlSeconds = ACCESS_TTL_SECONDS): Promise<void> {
    await this.setKey(`${SESSION_PREFIX}${record.sid}`, record, ttlSeconds);
  }

  async revokeSession(sid: string): Promise<void> {
    if (!sid) return;
    await this.delKey(`${SESSION_PREFIX}${sid}`);
    await this.setKey(`${SESSION_REVOKED_PREFIX}${sid}`, 1, REVOCATION_TTL_SECONDS, true);
  }

  async revokeUserSessionsBefore(userId: string, timestampMs = Date.now()): Promise<void> {
    if (!userId) return;
    await this.setKey(
      `${USER_REVOKED_BEFORE_PREFIX}${userId}`,
      timestampMs,
      REVOCATION_TTL_SECONDS,
      true,
    );
  }

  async isUserRevokedBefore(userId: string, issuedAtMs?: number): Promise<boolean> {
    if (!userId) return false;
    const revokedBefore = await this.getKey<number>(`${USER_REVOKED_BEFORE_PREFIX}${userId}`, true);
    if (typeof revokedBefore === 'number') {
      if (issuedAtMs === undefined || issuedAtMs <= revokedBefore) {
        return true;
      }
    }
    return false;
  }

  async isSessionRevoked(
    sid: string | undefined,
    userId: string,
    issuedAtMs?: number,
  ): Promise<boolean> {
    if (sid) {
      const revoked = await this.getKey<number>(`${SESSION_REVOKED_PREFIX}${sid}`, true);
      if (revoked) return true;
      const ssoRevoked = await this.getKey<number>(`${SSO_SID_REVOKED_PREFIX}${sid}`, true);
      if (ssoRevoked) return true;
    }
    return this.isUserRevokedBefore(userId, issuedAtMs);
  }

  /**
   * Atomic replay guard for OIDC Back-Channel Logout `jti` claims (RFC 8962).
   * Returns `true` the first time a `jti` is consumed, and `false` on replay.
   * Fails closed (503) when Redis is configured and unreachable.
   */
  async tryConsumeLogoutJti(
    jti: string,
    ttlSeconds = DEFAULT_LOGOUT_JTI_TTL_SECONDS,
  ): Promise<boolean> {
    const trimmed = jti?.trim();
    if (!trimmed) return false;
    const key = `${LOGOUT_JTI_PREFIX}${trimmed}`;
    if (this.cache) {
      return this.cache.setIfNotExists(key, 1, ttlSeconds, { failClosed: true });
    }
    // Synchronous check-and-set before any await to prevent concurrent replay races.
    const now = Date.now();
    const existing = this.fallback.get(key);
    if (existing && existing.expiresAt > now) {
      return false;
    }
    if (this.fallback.size >= MAX_FALLBACK_ENTRIES) {
      for (const [k, entry] of this.fallback.entries()) {
        if (entry.expiresAt <= now) {
          this.fallback.delete(k);
        }
      }
      if (this.fallback.size >= MAX_FALLBACK_ENTRIES) {
        const oldest = this.fallback.keys().next().value;
        if (oldest) this.fallback.delete(oldest);
      }
    }
    this.fallback.set(key, {
      value: 1,
      expiresAt: now + ttlSeconds * 1000,
    });
    return true;
  }

  async revokeSsoSid(sid: string, ttlSeconds = REVOCATION_TTL_SECONDS): Promise<void> {
    const trimmed = sid?.trim();
    if (!trimmed) return;
    await this.setKey(`${SSO_SID_REVOKED_PREFIX}${trimmed}`, 1, ttlSeconds, true);
  }

  async isSsoSidRevoked(sid: string | undefined): Promise<boolean> {
    const trimmed = sid?.trim();
    if (!trimmed) return false;
    const revoked = await this.getKey<number>(`${SSO_SID_REVOKED_PREFIX}${trimmed}`, true);
    return Boolean(revoked);
  }
}
