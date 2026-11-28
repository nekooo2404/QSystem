/**
 * Unified Query Key factory for QSystem frontend.
 *
 * Keys are structured tuples or URL paths that serialize deterministically so
 * cache hits, prefix invalidation, request cancellation, and per-record
 * optimistic rollbacks stay consistent across modules.
 */

export type QueryKey = string | readonly unknown[];

function normalizeValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(normalizeValue);
  const record = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(record).sort()) {
    const v = record[key];
    if (v !== undefined) {
      sorted[key] = normalizeValue(v);
    }
  }
  return sorted;
}

/**
 * Deterministically serializes a string path or tuple query key.
 */
export function serializeQueryKey(key: QueryKey): string {
  if (typeof key === 'string') return key;
  return JSON.stringify(key.map(normalizeValue));
}

/**
 * Returns true if `fullKey` matches `prefix` (either exact string prefix for URL
 * keys or tuple-prefix match for structured keys).
 */
export function matchesQueryKeyPrefix(serializedFullKey: string, prefix: QueryKey): boolean {
  if (typeof prefix === 'string') {
    return serializedFullKey.startsWith(prefix);
  }
  const serializedPrefix = serializeQueryKey(prefix);
  // Strip trailing `]` from tuple JSON so `["crm","customers"]` matches
  // `["crm","customers",{"limit":50}]` as well as exact `["crm","customers"]`.
  const openPrefix = serializedPrefix.endsWith(']')
    ? serializedPrefix.slice(0, -1)
    : serializedPrefix;
  return (
    serializedFullKey === serializedPrefix ||
    serializedFullKey.startsWith(`${openPrefix},`)
  );
}

export const queryKeys = {
  me: () => '/api/me' as const,
  crm: {
    all: () => '/api/org/crm' as const,
    customers: (params?: { q?: string; segment?: string; stage?: string; cursor?: string | null; limit?: number }) =>
      params ? (['crm', 'customers', params] as const) : ('/api/org/crm/customers' as const),
    opportunities: (params?: { q?: string; stage?: string; customerId?: string; cursor?: string | null; limit?: number }) =>
      params ? (['crm', 'opportunities', params] as const) : ('/api/org/crm/opportunities' as const),
    contacts: (params?: { q?: string; customerId?: string; contactRole?: string; channel?: string; cursor?: string | null; limit?: number }) =>
      params ? (['crm', 'contacts', params] as const) : ('/api/org/crm/contacts' as const),
  },
  tasks: {
    all: () => '/api/org/tasks' as const,
    list: (params?: Record<string, unknown>) =>
      params ? (['tasks', 'list', params] as const) : ('/api/org/tasks' as const),
    projects: () => '/api/org/projects' as const,
  },
  hrm: {
    users: () => '/api/org/users' as const,
    departments: () => '/api/org/departments' as const,
    leaves: () => '/api/org/leaves' as const,
  },
  social: {
    all: () => '/api/social' as const,
    conversations: () => '/api/social/chat/conversations' as const,
    messages: (conversationId: string) => ['social', 'chat', 'messages', conversationId] as const,
  },
  notifications: {
    all: () => '/api/notifications' as const,
  },
} as const;
