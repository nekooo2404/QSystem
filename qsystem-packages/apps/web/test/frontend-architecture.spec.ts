import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cachedApiFetch,
  cancelApiQueries,
  clearApiCache,
  getCachedEntry,
  invalidateApiCache,
  optimisticUpdateRecord,
  queryKeys,
  runCacheGc,
  serializeQueryKey,
  setCacheSessionScope,
  setCachedEntry,
} from '../src/lib/api/cache';
import {
  buildCrmQueryString,
  listCrmContactsPage,
  listCrmCustomersPage,
  listCrmOpportunitiesPage,
  normalizePaginatedResponse,
} from '../src/lib/adapters/crm.adapter';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Section 6 Frontend Architecture: Session-scoped Query Cache & CRM Cursor Pagination', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearApiCache();
    setCacheSessionScope('user-a');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearApiCache();
    setCacheSessionScope(null);
    vi.restoreAllMocks();
  });

  describe('6.2 Session-scoped, race-safe Query Cache', () => {
    it('isolates cached entries between user sessions and discards late in-flight responses after logout', async () => {
      let resolveOldRequest!: (value: Response) => void;
      let capturedSignal: AbortSignal | undefined;

      globalThis.fetch = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
        capturedSignal = init?.signal ?? undefined;
        return new Promise<Response>((resolve) => {
          resolveOldRequest = resolve;
        });
      }) as typeof fetch;

      // User A starts a request
      const pendingA = cachedApiFetch<{ secret: string }>('/api/org/crm/customers');
      expect(capturedSignal?.aborted).toBe(false);

      // User A logs out and User B logs in BEFORE User A's request finishes
      clearApiCache();
      setCacheSessionScope('user-b');
      expect(capturedSignal?.aborted).toBe(true);

      // Even if User A's stale response resolves after session switch, it MUST NOT pollute User B's cache
      resolveOldRequest(jsonResponse({ secret: 'user-a-private-data' }));
      await pendingA;

      expect(getCachedEntry('/api/org/crm/customers')).toBeUndefined();
    });

    it('serializes structured query keys deterministically and supports prefix invalidation', () => {
      const k1 = queryKeys.crm.customers({ q: 'acme', limit: 50, stage: 'LEAD' });
      const k2 = queryKeys.crm.customers({ stage: 'LEAD', limit: 50, q: 'acme' });
      expect(serializeQueryKey(k1)).toBe(serializeQueryKey(k2));

      setCachedEntry(k1, { items: [{ id: 'c1' }] });
      setCachedEntry(queryKeys.crm.opportunities({ limit: 50 }), { items: [{ id: 'o1' }] });
      setCachedEntry(queryKeys.tasks.list({ page: 1 }), { items: [{ id: 't1' }] });

      expect(getCachedEntry(k2)).toEqual({ items: [{ id: 'c1' }] });

      invalidateApiCache(['crm']);
      expect(getCachedEntry(k1)).toBeUndefined();
      expect(getCachedEntry(queryKeys.crm.opportunities({ limit: 50 }))).toBeUndefined();
      // Unrelated task cache remains intact
      expect(getCachedEntry(queryKeys.tasks.list({ page: 1 }))).toEqual({ items: [{ id: 't1' }] });
    });

    it('aborts matching in-flight requests on cancelApiQueries', () => {
      const signals: Array<AbortSignal | undefined> = [];
      globalThis.fetch = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
        signals.push(init?.signal ?? undefined);
        return new Promise<Response>(() => {
          /* intentionally pending */
        });
      }) as typeof fetch;

      void cachedApiFetch('/api/org/crm/customers', undefined, {
        queryKey: queryKeys.crm.customers({ limit: 50 }),
      });
      void cachedApiFetch('/api/org/tasks', undefined, {
        queryKey: queryKeys.tasks.list({ page: 1 }),
      });

      expect(signals).toHaveLength(2);
      cancelApiQueries(['crm']);

      expect(signals[0]?.aborted).toBe(true);
      expect(signals[1]?.aborted).toBe(false);
    });

    it('sweeps expired entries via runCacheGc', () => {
      setCachedEntry('/api/org/crm/customers', { items: [] }, 1_000);
      expect(getCachedEntry('/api/org/crm/customers')).toEqual({ items: [] });

      const removed = runCacheGc(Date.now() + 2_000);
      expect(removed).toBe(1);
      expect(getCachedEntry('/api/org/crm/customers')).toBeUndefined();
    });

    it('supports per-record optimistic update and rollback without clobbering concurrent edits to other records', () => {
      const key = queryKeys.crm.customers({ limit: 50 });
      setCachedEntry(key, {
        items: [
          { id: 'c1', name: 'Alpha', stage: 'LEAD' },
          { id: 'c2', name: 'Beta', stage: 'LEAD' },
        ],
        pageInfo: { hasNextPage: false, nextCursor: null, limit: 50 },
      });

      const op1 = optimisticUpdateRecord<{ id: string; name: string; stage: string }>(
        key,
        'c1',
        (rec) => ({ ...rec, stage: 'WON' }),
      );
      // Concurrent edit to c2 succeeds
      optimisticUpdateRecord<{ id: string; name: string; stage: string }>(
        key,
        'c2',
        (rec) => ({ ...rec, stage: 'QUALIFIED' }),
      );

      // Mutation for c1 fails -> rollback ONLY c1
      op1.rollback();

      const after = getCachedEntry<{ items: Array<{ id: string; stage: string }> }>(key);
      expect(after?.items.find((i) => i.id === 'c1')?.stage).toBe('LEAD');
      expect(after?.items.find((i) => i.id === 'c2')?.stage).toBe('QUALIFIED');
    });
  });

  describe('6.1 CRM Cursor Pagination Adapter', () => {
    it('builds clean query strings and preserves cursor pageInfo across customers, opportunities, and contacts', async () => {
      expect(buildCrmQueryString({ q: '  FPT ', cursor: 'cur-50', limit: 50 })).toBe(
        'q=FPT&cursor=cur-50&limit=50',
      );

      const requestedUrls: string[] = [];
      globalThis.fetch = vi.fn((url: RequestInfo | URL) => {
        requestedUrls.push(String(url));
        return Promise.resolve(
          jsonResponse({
            items: [{ id: 'row-1' }, { id: 'row-2' }],
            total: 120,
            pageInfo: { hasNextPage: true, nextCursor: 'row-2', limit: 50 },
          }),
        );
      }) as typeof fetch;

      const custPage = await listCrmCustomersPage({ cursor: 'cur-1', limit: 50 });
      expect(custPage.items).toHaveLength(2);
      expect(custPage.pageInfo).toEqual({
        hasNextPage: true,
        nextCursor: 'row-2',
        limit: 50,
        total: 120,
      });

      const oppPage = await listCrmOpportunitiesPage({ stage: 'Đàm phán', limit: 25 });
      expect(oppPage.pageInfo.hasNextPage).toBe(true);
      expect(oppPage.pageInfo.nextCursor).toBe('row-2');

      const contactPage = await listCrmContactsPage({ cursor: 'ct-10', limit: 30 });
      expect(contactPage.pageInfo.nextCursor).toBe('row-2');

      expect(requestedUrls[0]).toContain('/api/org/crm/customers?cursor=cur-1&limit=50');
      expect(requestedUrls[1]).toContain('/api/org/crm/opportunities?');
      expect(requestedUrls[2]).toContain('/api/org/crm/contacts?cursor=ct-10&limit=30');
    });

    it('gracefully normalizes legacy array responses without pageInfo', () => {
      const normalized = normalizePaginatedResponse([{ id: 'a' }, { id: 'b' }], 50);
      expect(normalized.items).toHaveLength(2);
      expect(normalized.pageInfo).toEqual({
        hasNextPage: false,
        nextCursor: null,
        limit: 50,
        total: 2,
      });
    });
  });
});
