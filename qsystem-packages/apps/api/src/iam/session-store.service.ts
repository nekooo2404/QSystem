import { Inject, Injectable, Optional } from '@nestjs/common';
import { CacheService } from '../infrastructure/cache/cache.service';

export interface ActiveSessionRecord {
  sid: string;
  userId: string;
  role: string;
  authenticatedAt: string;
  expiresAt: string;
}

const SESSION_PREFIX = 'iam:sess:';
const SESSION_REVOKED_PREFIX = 'iam:sess-revoked:';
const USER_REVOKED_BEFORE_PREFIX = 'iam:user-revoked-before:';

const ACCESS_TTL_SECONDS = 15 * 60;
const REVOCATION_TTL_SECONDS = 16 * 60;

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

  private async getKey<T>(key: string): Promise<T | null> {
    if (this.cache) {
      return this.cache.get<T>(key);
    }
    const entry = this.fallback.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.fallback.delete(key);
      return null;
    }
    return entry.value as T;
  }

  private async setKey(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    if (this.cache) {
      await this.cache.set(key, value, ttlSeconds);
      return;
    }
    this.fallback.set(key, {
      value,
      expiresAt: Date.now() + ttlSeconds * 1000,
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
    await this.setKey(`${SESSION_REVOKED_PREFIX}${sid}`, 1, REVOCATION_TTL_SECONDS);
  }

  async revokeUserSessionsBefore(userId: string, timestampMs = Date.now()): Promise<void> {
    if (!userId) return;
    await this.setKey(`${USER_REVOKED_BEFORE_PREFIX}${userId}`, timestampMs, REVOCATION_TTL_SECONDS);
  }

  async isSessionRevoked(
    sid: string | undefined,
    userId: string,
    issuedAtMs?: number,
  ): Promise<boolean> {
    if (sid) {
      const revoked = await this.getKey<number>(`${SESSION_REVOKED_PREFIX}${sid}`);
      if (revoked) return true;
    }
    const revokedBefore = await this.getKey<number>(`${USER_REVOKED_BEFORE_PREFIX}${userId}`);
    if (typeof revokedBefore === 'number') {
      if (issuedAtMs === undefined || issuedAtMs <= revokedBefore) {
        return true;
      }
    }
    return false;
  }
}
