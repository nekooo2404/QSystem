import {
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import Redis from 'ioredis';
import { MetricsService } from '../observability/metrics.service';

export interface CacheOpOptions {
  /**
   * When true and Redis is configured (`REDIS_URL` active), Redis errors throw
   * HTTP 503 instead of silently falling back to the per-process in-memory map.
   * Required for security-critical SSO replay protection and revocation keys.
   */
  failClosed?: boolean;
}

interface MemoryEntry {
  value: string;
  expiresAt: number;
}

/**
 * Unified cache adapter: uses Redis when REDIS_URL is configured (outside test
 * unless CACHE_USE_REDIS=true), falling back cleanly to a bounded in-memory LRU map.
 * Reports hit/miss telemetry to MetricsService when available.
 */
@Injectable()
export class CacheService implements OnModuleInit, OnModuleDestroy {
  private static readonly MEMORY_MAX_ENTRIES = 2_000;
  private readonly memory = new Map<string, MemoryEntry>();
  private redis: Redis | null = null;

  constructor(
    @Optional() @Inject(MetricsService) private readonly metrics?: MetricsService,
  ) {
    const redisUrl = process.env.REDIS_URL?.trim();
    const allowRedis =
      Boolean(redisUrl) &&
      (process.env.NODE_ENV !== 'test' || process.env.CACHE_USE_REDIS === 'true');
    if (allowRedis && redisUrl) {
      try {
        this.redis = new Redis(redisUrl, {
          lazyConnect: true,
          maxRetriesPerRequest: 1,
          enableOfflineQueue: false,
        });
        this.redis.on('error', () => {
          // Graceful degradation to memory cache when Redis is momentarily unavailable.
        });
      } catch {
        this.redis = null;
      }
    }
  }

  async onModuleInit(): Promise<void> {
    if (this.redis && this.redis.status === 'wait') {
      await this.redis.connect().catch(() => undefined);
    }
  }

  private async ensureRedisConnected(): Promise<void> {
    if (this.redis && this.redis.status === 'wait') {
      await this.redis.connect();
    }
  }

  async get<T>(key: string, options?: CacheOpOptions): Promise<T | null> {
    if (this.redis) {
      try {
        await this.ensureRedisConnected();
        const raw = await this.redis.get(key);
        if (raw !== null) {
          this.metrics?.recordCacheHit();
          return JSON.parse(raw) as T;
        }
        if (options?.failClosed) {
          this.metrics?.recordCacheMiss();
          return null;
        }
      } catch {
        if (options?.failClosed) {
          throw new ServiceUnavailableException({
            code: 'SSO_SECURITY_CACHE_UNAVAILABLE',
            message: 'SSO security cache is unavailable',
          });
        }
        // Fallback to memory cache for non-security-critical keys
      }
    }
    const entry = this.memory.get(key);
    if (!entry) {
      this.metrics?.recordCacheMiss();
      return null;
    }
    if (entry.expiresAt <= Date.now()) {
      this.memory.delete(key);
      this.metrics?.recordCacheMiss();
      return null;
    }
    this.metrics?.recordCacheHit();
    return JSON.parse(entry.value) as T;
  }

  async set(key: string, value: unknown, ttlSeconds = 60, options?: CacheOpOptions): Promise<void> {
    const serialized = JSON.stringify(value);
    if (this.redis) {
      try {
        await this.ensureRedisConnected();
        await this.redis.set(key, serialized, 'EX', Math.max(1, Math.floor(ttlSeconds)));
      } catch {
        if (options?.failClosed) {
          throw new ServiceUnavailableException({
            code: 'SSO_SECURITY_CACHE_UNAVAILABLE',
            message: 'SSO security cache is unavailable',
          });
        }
        // Fallback to memory for non-security-critical keys
      }
    }
    if (this.memory.size >= CacheService.MEMORY_MAX_ENTRIES) {
      const oldest = this.memory.keys().next().value;
      if (oldest) this.memory.delete(oldest);
    }
    this.memory.set(key, { value: serialized, expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  /**
   * Atomic set-if-not-exists (Redis `SET key value EX ttl NX`, or synchronous
   * check-and-set in the in-memory fallback when Redis is not active).
   */
  async setIfNotExists(
    key: string,
    value: unknown,
    ttlSeconds = 60,
    options?: CacheOpOptions,
  ): Promise<boolean> {
    const serialized = JSON.stringify(value);
    const ttl = Math.max(1, Math.floor(ttlSeconds));
    if (this.redis) {
      try {
        await this.ensureRedisConnected();
        const res = await this.redis.set(key, serialized, 'EX', ttl, 'NX');
        if (res === 'OK') {
          if (this.memory.size >= CacheService.MEMORY_MAX_ENTRIES) {
            const oldest = this.memory.keys().next().value;
            if (oldest) this.memory.delete(oldest);
          }
          this.memory.set(key, { value: serialized, expiresAt: Date.now() + ttl * 1000 });
          return true;
        }
        return false;
      } catch {
        if (options?.failClosed) {
          throw new ServiceUnavailableException({
            code: 'SSO_SECURITY_CACHE_UNAVAILABLE',
            message: 'SSO security cache is unavailable',
          });
        }
        // Fallback to synchronous in-memory check-and-set
      }
    }
    const now = Date.now();
    const existing = this.memory.get(key);
    if (existing && existing.expiresAt > now) {
      return false;
    }
    if (this.memory.size >= CacheService.MEMORY_MAX_ENTRIES) {
      const oldest = this.memory.keys().next().value;
      if (oldest) this.memory.delete(oldest);
    }
    this.memory.set(key, { value: serialized, expiresAt: now + ttl * 1000 });
    return true;
  }

  async del(key: string): Promise<void> {
    this.memory.delete(key);
    if (this.redis) {
      try {
        await this.redis.del(key);
      } catch {
        // Ignore Redis error on invalidation
      }
    }
  }

  async delByPrefix(prefix: string): Promise<void> {
    for (const key of Array.from(this.memory.keys())) {
      if (key.startsWith(prefix)) this.memory.delete(key);
    }
    if (this.redis) {
      try {
        let cursor = '0';
        do {
          const [nextCursor, keys] = await this.redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 100);
          cursor = nextCursor;
          if (keys.length > 0) await this.redis.del(...keys);
        } while (cursor !== '0');
      } catch {
        // Ignore Redis error on prefix invalidation
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.redis) {
      await this.redis.quit().catch(() => this.redis?.disconnect());
      this.redis = null;
    }
  }
}
