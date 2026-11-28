import { apiFetch, type ApiFetchInit } from './client';
import {
  matchesQueryKeyPrefix,
  queryKeys,
  serializeQueryKey,
  type QueryKey,
} from '../../shared/api/query-keys';

export { queryKeys, serializeQueryKey, type QueryKey };

export interface CacheOptions {
  /** Time in ms during which cached data is considered fresh. Default: 60,000 (1 min). */
  staleTime?: number;
  /** Time in ms after which an unused entry is eligible for GC. Default: 300,000 (5 min). */
  gcTime?: number;
  /** If true, ignores cached data and forces a fresh network fetch. */
  forceRefresh?: boolean;
  /** Optional structured query key; defaults to the request URL path. */
  queryKey?: QueryKey;
}

interface CacheEntry<T> {
  data: T;
  timestamp: number;
  gcTime: number;
  lastAccessedAt: number;
  rawKey: string;
}

interface InFlightEntry<T> {
  promise: Promise<T>;
  controller: AbortController;
  epoch: number;
  rawKey: string;
}

export interface OptimisticHandle<T> {
  previousData: T | undefined;
  rollback: () => void;
}

const DEFAULT_STALE_TIME_MS = 60_000;
const DEFAULT_GC_TIME_MS = 300_000;
const MAX_CACHE_ENTRIES = 250;

let activeSessionKey = 'anonymous';
let sessionEpoch = 0;

const cacheStore = new Map<string, CacheEntry<unknown>>();
const inFlightRequests = new Map<string, InFlightEntry<unknown>>();

function scopedStorageKey(rawKey: string, sessionKey = activeSessionKey): string {
  return `${sessionKey}::${rawKey}`;
}

function safeClone<T>(value: T): T {
  if (value === undefined || value === null || typeof value !== 'object') {
    return value;
  }
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(value);
    } catch {
      // Fallback for non-cloneable values
    }
  }
  return value;
}

function combineSignals(
  controllerSignal: AbortSignal,
  callerSignal?: AbortSignal | null,
): AbortSignal {
  if (!callerSignal) return controllerSignal;
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
    return AbortSignal.any([controllerSignal, callerSignal]);
  }
  if (callerSignal.aborted) {
    return callerSignal;
  }
  return controllerSignal;
}

/**
 * Binds the in-memory query cache to the authenticated user's session.
 * Changing sessions increments `sessionEpoch`, aborts all in-flight requests
 * from the previous session, and wipes cached data so stale responses from
 * a logged-out user can never pollute the next session.
 */
export function setCacheSessionScope(userId: string | null | undefined): void {
  const nextScope = userId && userId.trim() ? `user:${userId.trim()}` : 'anonymous';
  if (nextScope === activeSessionKey) return;
  abortAllInFlight('SESSION_CHANGED');
  sessionEpoch += 1;
  activeSessionKey = nextScope;
  cacheStore.clear();
  inFlightRequests.clear();
}

export function getCacheSessionScope(): { sessionKey: string; epoch: number } {
  return { sessionKey: activeSessionKey, epoch: sessionEpoch };
}

function abortAllInFlight(reason: string): void {
  for (const entry of inFlightRequests.values()) {
    try {
      entry.controller.abort(new DOMException(reason, 'AbortError'));
    } catch {
      entry.controller.abort();
    }
  }
}

/**
 * Sweeps expired entries (`now - timestamp > gcTime`) and enforces the LRU cap.
 */
export function runCacheGc(now = Date.now()): number {
  let removed = 0;
  for (const [key, entry] of cacheStore.entries()) {
    if (now - entry.timestamp > entry.gcTime) {
      cacheStore.delete(key);
      removed += 1;
    }
  }

  if (cacheStore.size > MAX_CACHE_ENTRIES) {
    const sorted = Array.from(cacheStore.entries()).sort(
      (a, b) => a[1].lastAccessedAt - b[1].lastAccessedAt,
    );
    const excess = cacheStore.size - MAX_CACHE_ENTRIES;
    for (let i = 0; i < excess; i += 1) {
      cacheStore.delete(sorted[i][0]);
      removed += 1;
    }
  }
  return removed;
}

/**
 * Synchronously retrieves a cached entry for the active session if present and not expired.
 */
export function getCachedEntry<T>(key: QueryKey): T | undefined {
  const rawKey = serializeQueryKey(key);
  const fullKey = scopedStorageKey(rawKey);
  const entry = cacheStore.get(fullKey);
  if (!entry) return undefined;
  const now = Date.now();
  if (now - entry.timestamp > entry.gcTime) {
    cacheStore.delete(fullKey);
    return undefined;
  }
  entry.lastAccessedAt = now;
  return entry.data as T;
}

/**
 * Directly writes a value into the active session's cache.
 */
export function setCachedEntry<T>(
  key: QueryKey,
  data: T,
  gcTime = DEFAULT_GC_TIME_MS,
): void {
  const now = Date.now();
  const rawKey = serializeQueryKey(key);
  cacheStore.set(scopedStorageKey(rawKey), {
    data,
    timestamp: now,
    gcTime,
    lastAccessedAt: now,
    rawKey,
  });
  runCacheGc(now);
}

/**
 * Applies an optimistic cache update for a query key and returns a `rollback()`
 * handle that safely restores the pre-mutation snapshot (guarded by session epoch).
 */
export function optimisticUpdateCache<T>(
  key: QueryKey,
  updater: (current: T | undefined) => T,
): OptimisticHandle<T> {
  const capturedEpoch = sessionEpoch;
  const capturedScope = activeSessionKey;
  const rawKey = serializeQueryKey(key);
  const fullKey = scopedStorageKey(rawKey, capturedScope);
  const existing = cacheStore.get(fullKey) as CacheEntry<T> | undefined;
  const previousData = existing ? safeClone(existing.data) : undefined;
  const nextData = updater(existing ? safeClone(existing.data) : undefined);

  const now = Date.now();
  cacheStore.set(fullKey, {
    data: nextData,
    timestamp: now,
    gcTime: existing?.gcTime ?? DEFAULT_GC_TIME_MS,
    lastAccessedAt: now,
    rawKey,
  });

  return {
    previousData,
    rollback: () => {
      if (sessionEpoch !== capturedEpoch || activeSessionKey !== capturedScope) return;
      if (previousData === undefined) {
        cacheStore.delete(fullKey);
      } else {
        const currentNow = Date.now();
        cacheStore.set(fullKey, {
          data: previousData,
          timestamp: existing?.timestamp ?? currentNow,
          gcTime: existing?.gcTime ?? DEFAULT_GC_TIME_MS,
          lastAccessedAt: currentNow,
          rawKey,
        });
      }
    },
  };
}

type RecordCollection<T> = T[] | { items: T[]; [k: string]: unknown };

/**
 * Per-record optimistic update for cached arrays or `{ items, pageInfo }` payloads,
 * with automatic per-record rollback that preserves concurrent edits to other records.
 */
export function optimisticUpdateRecord<T extends { id: string }>(
  key: QueryKey,
  recordId: string,
  updater: (record: T) => T,
): { rollback: () => void; previousRecord: T | undefined } {
  const capturedEpoch = sessionEpoch;
  const capturedScope = activeSessionKey;
  const rawKey = serializeQueryKey(key);
  const fullKey = scopedStorageKey(rawKey, capturedScope);
  const existing = cacheStore.get(fullKey) as CacheEntry<RecordCollection<T>> | undefined;

  if (!existing) {
    return { previousRecord: undefined, rollback: () => {} };
  }

  let previousRecord: T | undefined;
  const apply = (
    collection: RecordCollection<T>,
    transform: (item: T) => T,
  ): RecordCollection<T> => {
    if (Array.isArray(collection)) {
      return collection.map((item) => (item.id === recordId ? transform(item) : item));
    }
    return {
      ...collection,
      items: collection.items.map((item) => (item.id === recordId ? transform(item) : item)),
    };
  };

  const currentItems = Array.isArray(existing.data) ? existing.data : existing.data.items;
  const found = currentItems.find((item) => item.id === recordId);
  if (!found) {
    return { previousRecord: undefined, rollback: () => {} };
  }
  previousRecord = safeClone(found);

  const now = Date.now();
  cacheStore.set(fullKey, {
    ...existing,
    data: apply(existing.data, (item) => updater(safeClone(item))),
    lastAccessedAt: now,
  });

  return {
    previousRecord,
    rollback: () => {
      if (sessionEpoch !== capturedEpoch || activeSessionKey !== capturedScope) return;
      const latest = cacheStore.get(fullKey) as CacheEntry<RecordCollection<T>> | undefined;
      if (!latest || !previousRecord) return;
      const snap = previousRecord;
      cacheStore.set(fullKey, {
        ...latest,
        data: apply(latest.data, () => snap),
        lastAccessedAt: Date.now(),
      });
    },
  };
}

/**
 * Aborts any in-flight cached GET requests matching `prefixOrKey` (or all if omitted).
 */
export function cancelApiQueries(prefixOrKey?: QueryKey): void {
  for (const [fullKey, entry] of inFlightRequests.entries()) {
    if (!prefixOrKey || matchesQueryKeyPrefix(entry.rawKey, prefixOrKey)) {
      try {
        entry.controller.abort(new DOMException('QUERY_CANCELLED', 'AbortError'));
      } catch {
        entry.controller.abort();
      }
      inFlightRequests.delete(fullKey);
    }
  }
}

function autoInvalidateForMutation(path: string): void {
  if (path.startsWith('/api/org/users') || path.startsWith('/api/v1/users')) {
    invalidateApiCache('/api/org/users');
    invalidateApiCache('/api/v1/users');
  }
  if (path.startsWith('/api/org/departments') || path.startsWith('/api/v1/departments')) {
    invalidateApiCache('/api/org/departments');
    invalidateApiCache('/api/v1/departments');
  }
  if (path.startsWith('/api/org/crm') || path.startsWith('/api/v1/crm')) {
    invalidateApiCache('/api/org/crm');
    invalidateApiCache('/api/v1/crm');
    invalidateApiCache(['crm']);
  }
  if (path.startsWith('/api/social') || path.startsWith('/api/v1/social')) {
    invalidateApiCache('/api/social');
    invalidateApiCache(['social']);
  }
  if (
    path.startsWith('/api/org/tasks') ||
    path.startsWith('/api/tasks') ||
    path.startsWith('/api/v1/tasks')
  ) {
    invalidateApiCache('/api/org/tasks');
    invalidateApiCache('/api/tasks');
    invalidateApiCache('/api/v1/tasks');
    invalidateApiCache(['tasks']);
  }
  if (path.startsWith('/api/notifications') || path.startsWith('/api/v1/notifications')) {
    invalidateApiCache('/api/notifications');
  }
}

/**
 * Session-scoped in-memory cache with stale-while-revalidate, in-flight request
 * deduplication, AbortController cancellation, epoch race protection, and GC.
 */
export async function cachedApiFetch<T>(
  path: string,
  init?: ApiFetchInit<T>,
  options?: CacheOptions,
): Promise<T> {
  const method = (init?.method ?? 'GET').toUpperCase();

  // Non-GET requests mutate data; execute directly and invalidate matching caches
  if (method !== 'GET') {
    const res = await apiFetch<T>(path, { ...init, useCache: false });
    autoInvalidateForMutation(path);
    return res;
  }

  const rawKey = serializeQueryKey(options?.queryKey ?? path);
  const requestScope = activeSessionKey;
  const requestEpoch = sessionEpoch;
  const fullKey = scopedStorageKey(rawKey, requestScope);
  const staleTime = options?.staleTime ?? DEFAULT_STALE_TIME_MS;
  const gcTime = options?.gcTime ?? DEFAULT_GC_TIME_MS;
  const forceRefresh = options?.forceRefresh ?? false;
  const now = Date.now();

  const cached = cacheStore.get(fullKey) as CacheEntry<T> | undefined;
  const isExpired = cached ? now - cached.timestamp > cached.gcTime : false;
  if (cached && isExpired) {
    cacheStore.delete(fullKey);
  }
  const validCached = cached && !isExpired ? cached : undefined;

  // 1. Fresh cache hit: return immediately (0ms)
  if (!forceRefresh && validCached && now - validCached.timestamp < staleTime) {
    validCached.lastAccessedAt = now;
    return validCached.data;
  }

  // 2. In-flight request deduplication within the same session epoch
  const existingInFlight = inFlightRequests.get(fullKey) as InFlightEntry<T> | undefined;
  if (existingInFlight && existingInFlight.epoch === requestEpoch) {
    return existingInFlight.promise;
  }

  const controller = new AbortController();
  const signal = combineSignals(controller.signal, init?.signal);

  const commitIfCurrentSession = (data: T) => {
    // Race guard: discard late responses if the user logged out or switched sessions
    if (sessionEpoch !== requestEpoch || activeSessionKey !== requestScope) {
      return;
    }
    const ts = Date.now();
    cacheStore.set(fullKey, {
      data,
      timestamp: ts,
      gcTime,
      lastAccessedAt: ts,
      rawKey,
    });
    runCacheGc(ts);
  };

  // 3. Stale cache hit: return stale data immediately and revalidate in background
  if (!forceRefresh && validCached) {
    validCached.lastAccessedAt = now;
    const revalidatePromise = apiFetch<T>(path, {
      ...init,
      signal,
      priority: 'low',
      useCache: false,
    })
      .then((data) => {
        commitIfCurrentSession(data);
        return data;
      })
      .catch(() => validCached.data)
      .finally(() => {
        const current = inFlightRequests.get(fullKey);
        if (current?.controller === controller) {
          inFlightRequests.delete(fullKey);
        }
      });

    inFlightRequests.set(fullKey, {
      promise: revalidatePromise,
      controller,
      epoch: requestEpoch,
      rawKey,
    });
    return validCached.data;
  }

  // 4. Cold miss: perform network fetch and deduplicate concurrent callers
  const fetchPromise = apiFetch<T>(path, { ...init, signal, useCache: false })
    .then((data) => {
      commitIfCurrentSession(data);
      return data;
    })
    .finally(() => {
      const current = inFlightRequests.get(fullKey);
      if (current?.controller === controller) {
        inFlightRequests.delete(fullKey);
      }
    });

  inFlightRequests.set(fullKey, {
    promise: fetchPromise,
    controller,
    epoch: requestEpoch,
    rawKey,
  });
  return fetchPromise;
}

/**
 * Invalidates all cache entries in the active session matching the specified
 * path prefix or structured query key prefix, or clears all entries if omitted.
 */
export function invalidateApiCache(prefixOrKey?: QueryKey): void {
  if (!prefixOrKey) {
    cacheStore.clear();
    return;
  }
  const scopePrefix = `${activeSessionKey}::`;
  for (const [fullKey, entry] of Array.from(cacheStore.entries())) {
    if (!fullKey.startsWith(scopePrefix)) continue;
    if (matchesQueryKeyPrefix(entry.rawKey, prefixOrKey)) {
      cacheStore.delete(fullKey);
    }
  }
}

/**
 * Resets the entire in-memory cache, increments the session epoch, and aborts
 * all in-flight requests so late responses from the previous session cannot
 * repopulate the cache.
 */
export function clearApiCache(): void {
  abortAllInFlight('CACHE_CLEARED');
  sessionEpoch += 1;
  cacheStore.clear();
  inFlightRequests.clear();
}
