import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

interface MemEntry {
  value: string;
  expiresAt: number;
}

/**
 * Distributed ephemeral state store for SSO (P1.1 & P1.2):
 * - Uses Redis (`REDIS_URL`) in production & integration tests for multi-replica
 *   rate limiting, MFA challenges, WebAuthn challenges, and upstream IdP state.
 * - Falls back cleanly to in-memory Map when REDIS_URL is unset (unit tests / local dev).
 */
@Injectable()
export class SsoRedisService implements OnModuleDestroy {
  private client: Redis | null = null;
  private readonly mem = new Map<string, MemEntry>();

  constructor() {
    const url = process.env.REDIS_URL?.trim();
    if (url && process.env.SSO_SKIP_DB_CONNECT !== 'true') {
      this.client = new Redis(url, {
        maxRetriesPerRequest: 2,
        enableReadyCheck: true,
        lazyConnect: false,
      });
      this.client.on('error', () => {
        // Logged by health/ready; prevent unhandled error crash
      });
    }
  }

  isRedisBacked(): boolean {
    return this.client !== null;
  }

  async ping(): Promise<boolean> {
    if (!this.client) return true;
    try {
      return (await this.client.ping()) === 'PONG';
    } catch {
      return false;
    }
  }

  async setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    const raw = JSON.stringify(value);
    if (this.client) {
      await this.client.set(`sso:${key}`, raw, 'EX', Math.max(1, Math.ceil(ttlSeconds)));
      return;
    }
    this.mem.set(key, { value: raw, expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  async getJson<T>(key: string): Promise<T | null> {
    if (this.client) {
      const raw = await this.client.get(`sso:${key}`);
      if (!raw) return null;
      return JSON.parse(raw) as T;
    }
    const entry = this.mem.get(key);
    if (!entry || entry.expiresAt <= Date.now()) {
      this.mem.delete(key);
      return null;
    }
    return JSON.parse(entry.value) as T;
  }

  /** Atomic get-and-delete for single-use challenges & federation states. */
  async consumeJson<T>(key: string): Promise<T | null> {
    if (this.client) {
      const raw = await this.client.getdel(`sso:${key}`);
      if (!raw) return null;
      return JSON.parse(raw) as T;
    }
    const entry = this.mem.get(key);
    this.mem.delete(key);
    if (!entry || entry.expiresAt <= Date.now()) return null;
    return JSON.parse(entry.value) as T;
  }

  async del(key: string): Promise<void> {
    if (this.client) {
      await this.client.del(`sso:${key}`);
      return;
    }
    this.mem.delete(key);
  }

  /** Atomic distributed rate-limit counter. Returns current count within window. */
  async incrementRateLimit(key: string, windowSeconds: number): Promise<number> {
    if (this.client) {
      const fullKey = `sso:rl:${key}`;
      const count = await this.client.incr(fullKey);
      if (count === 1) {
        await this.client.expire(fullKey, Math.max(1, Math.ceil(windowSeconds)));
      }
      return count;
    }
    const now = Date.now();
    const entry = this.mem.get(`rl:${key}`);
    if (!entry || entry.expiresAt <= now) {
      this.mem.set(`rl:${key}`, { value: '1', expiresAt: now + windowSeconds * 1000 });
      return 1;
    }
    const next = Number(entry.value) + 1;
    entry.value = String(next);
    return next;
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) {
      await this.client.quit().catch(() => undefined);
    }
  }
}
