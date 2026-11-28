import { apiFetch, cachedApiFetch, queryKeys } from '../api/client';
import type {
  ContactChannel,
  ContactRoleType,
  ContactRow,
  CustomerRow,
  OpportunityRow,
  OpportunityStage,
} from '../../components/qcrm/crm.storage';

export interface CrmPageInfo {
  hasNextPage: boolean;
  nextCursor: string | null;
  limit: number;
  total?: number;
}

export interface CrmPaginatedResult<T> {
  items: T[];
  pageInfo: CrmPageInfo;
}

export interface CrmListParams {
  q?: string;
  cursor?: string | null;
  limit?: number;
  stage?: string;
  segment?: string;
  customerId?: string;
  ownerId?: string;
  contactRole?: string;
  channel?: string;
}

export interface CrmQueryOptions {
  useCache?: boolean;
  forceRefresh?: boolean;
  signal?: AbortSignal;
}

interface RawCollectionResponse<T> {
  items?: T[];
  total?: number;
  pageInfo?: {
    hasNextPage?: boolean;
    nextCursor?: string | null;
    limit?: number;
  };
}

const DEFAULT_PAGE_LIMIT = 50;

export function buildCrmQueryString(params?: CrmListParams | string): string {
  if (!params) return '';
  if (typeof params === 'string') {
    return params.startsWith('?') ? params.slice(1) : params;
  }
  const search = new URLSearchParams();
  if (params.q && params.q.trim()) search.set('q', params.q.trim());
  if (params.cursor) search.set('cursor', params.cursor);
  if (params.limit && Number.isFinite(params.limit) && params.limit > 0) {
    search.set('limit', String(Math.floor(params.limit)));
  }
  if (params.stage) search.set('stage', params.stage);
  if (params.segment) search.set('segment', params.segment);
  if (params.customerId) search.set('customerId', params.customerId);
  if (params.ownerId) search.set('ownerId', params.ownerId);
  if (params.contactRole) search.set('contactRole', params.contactRole);
  if (params.channel) search.set('channel', params.channel);
  return search.toString();
}

export function normalizePaginatedResponse<T>(
  response: RawCollectionResponse<T> | T[],
  fallbackLimit = DEFAULT_PAGE_LIMIT,
): CrmPaginatedResult<T> {
  if (Array.isArray(response)) {
    return {
      items: response,
      pageInfo: {
        hasNextPage: false,
        nextCursor: null,
        limit: fallbackLimit,
        total: response.length,
      },
    };
  }
  const items = Array.isArray(response.items) ? response.items : [];
  const rawPage = response.pageInfo;
  const limit = rawPage?.limit ?? fallbackLimit;
  const hasNextPage = Boolean(rawPage?.hasNextPage && rawPage?.nextCursor);
  return {
    items,
    pageInfo: {
      hasNextPage,
      nextCursor: hasNextPage ? (rawPage?.nextCursor ?? null) : null,
      limit,
      total: typeof response.total === 'number' ? response.total : undefined,
    },
  };
}

export async function listCrmCustomersPage(
  params?: CrmListParams,
  options?: CrmQueryOptions,
): Promise<CrmPaginatedResult<CustomerRow>> {
  const qs = buildCrmQueryString(params);
  const path = qs ? `/api/org/crm/customers?${qs}` : '/api/org/crm/customers';
  const fetcher = options?.useCache
    ? cachedApiFetch<RawCollectionResponse<CustomerRow> | CustomerRow[]>(
        path,
        { signal: options.signal },
        {
          forceRefresh: options.forceRefresh,
          queryKey: params ? queryKeys.crm.customers(params) : queryKeys.crm.customers(),
        },
      )
    : apiFetch<RawCollectionResponse<CustomerRow> | CustomerRow[]>(path, {
        signal: options?.signal,
      });
  return normalizePaginatedResponse(await fetcher, params?.limit ?? DEFAULT_PAGE_LIMIT);
}

export async function listCrmOpportunitiesPage(
  params?: CrmListParams,
  options?: CrmQueryOptions,
): Promise<CrmPaginatedResult<OpportunityRow>> {
  const qs = buildCrmQueryString(params);
  const path = qs ? `/api/org/crm/opportunities?${qs}` : '/api/org/crm/opportunities';
  const fetcher = options?.useCache
    ? cachedApiFetch<RawCollectionResponse<OpportunityRow> | OpportunityRow[]>(
        path,
        { signal: options.signal },
        {
          forceRefresh: options.forceRefresh,
          queryKey: params ? queryKeys.crm.opportunities(params) : queryKeys.crm.opportunities(),
        },
      )
    : apiFetch<RawCollectionResponse<OpportunityRow> | OpportunityRow[]>(path, {
        signal: options?.signal,
      });
  return normalizePaginatedResponse(await fetcher, params?.limit ?? DEFAULT_PAGE_LIMIT);
}

export async function listCrmContactsPage(
  params?: CrmListParams,
  options?: CrmQueryOptions,
): Promise<CrmPaginatedResult<ContactRow>> {
  const qs = buildCrmQueryString(params);
  const path = qs ? `/api/org/crm/contacts?${qs}` : '/api/org/crm/contacts';
  const fetcher = options?.useCache
    ? cachedApiFetch<RawCollectionResponse<ContactRow> | ContactRow[]>(
        path,
        { signal: options.signal },
        {
          forceRefresh: options.forceRefresh,
          queryKey: params ? queryKeys.crm.contacts(params) : queryKeys.crm.contacts(),
        },
      )
    : apiFetch<RawCollectionResponse<ContactRow> | ContactRow[]>(path, {
        signal: options?.signal,
      });
  return normalizePaginatedResponse(await fetcher, params?.limit ?? DEFAULT_PAGE_LIMIT);
}

/** Backward-compatible helper returning only the first page's items. */
export async function listCrmOpportunities(query?: string): Promise<OpportunityRow[]> {
  const qs = buildCrmQueryString(query);
  const suffix = qs ? `?${qs}` : '';
  const res = await apiFetch<RawCollectionResponse<OpportunityRow> | OpportunityRow[]>(
    `/api/org/crm/opportunities${suffix}`,
  );
  return normalizePaginatedResponse(res).items;
}

export async function createCrmOpportunity(
  opportunity: OpportunityRow,
): Promise<OpportunityRow> {
  const response = await apiFetch<{ opportunity: OpportunityRow }>('/api/org/crm/opportunities', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code: opportunity.code,
      name: opportunity.name,
      customerId: opportunity.customerId,
      amountVnd: opportunity.amountVnd,
      expectedCloseIso: opportunity.expectedCloseIso,
      stage: opportunity.stage,
      probability: opportunity.probability,
      notes: opportunity.notes,
    }),
  });
  return response.opportunity;
}

export async function updateCrmOpportunity(
  id: string,
  patch: Partial<OpportunityRow>,
): Promise<OpportunityRow> {
  const response = await apiFetch<{ opportunity: OpportunityRow }>(
    `/api/org/crm/opportunities/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    },
  );
  return response.opportunity;
}

export async function deleteCrmOpportunity(id: string): Promise<void> {
  await apiFetch(`/api/org/crm/opportunities/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** Backward-compatible helper returning only the first page's items. */
export async function listCrmContacts(query?: string): Promise<ContactRow[]> {
  const qs = buildCrmQueryString(query);
  const suffix = qs ? `?${qs}` : '';
  const res = await apiFetch<RawCollectionResponse<ContactRow> | ContactRow[]>(
    `/api/org/crm/contacts${suffix}`,
  );
  return normalizePaginatedResponse(res).items;
}

export async function createCrmContact(contact: ContactRow): Promise<ContactRow> {
  const firstInteraction = contact.interactions[contact.interactions.length - 1];
  const response = await apiFetch<{ contact: ContactRow }>('/api/org/crm/contacts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: contact.fullName,
      jobTitle: contact.jobTitle,
      customerId: contact.customerId,
      phone: contact.phone,
      email: contact.email,
      contactRole: contact.contactRole,
      channel: contact.channel,
      lastInteractionIso: contact.lastInteractionIso,
      initialNote: firstInteraction?.note ?? '',
    }),
  });
  return response.contact;
}

export async function updateCrmContact(
  id: string,
  patch: Partial<ContactRow>,
): Promise<ContactRow> {
  const response = await apiFetch<{ contact: ContactRow }>(
    `/api/org/crm/contacts/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    },
  );
  return response.contact;
}

export async function addCrmContactInteraction(
  id: string,
  payload: { dateIso: string; channel: ContactChannel; note: string },
): Promise<ContactRow> {
  const response = await apiFetch<{ contact: ContactRow }>(
    `/api/org/crm/contacts/${encodeURIComponent(id)}/interactions`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
  return response.contact;
}

export async function deleteCrmContact(id: string): Promise<void> {
  await apiFetch(`/api/org/crm/contacts/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export type { ContactChannel, ContactRoleType, CustomerRow, OpportunityStage };
