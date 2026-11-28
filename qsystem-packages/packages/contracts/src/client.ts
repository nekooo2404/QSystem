import type { ApiError } from './auth';
import type {
  AddCrmContactInteractionInput,
  CreateCrmContactInput,
  CreateCrmCustomerInput,
  CreateCrmDealInput,
  CrmContactQueryInput,
  CrmCustomerQueryInput,
  CrmDealQueryInput,
  UpdateCrmContactInput,
  UpdateCrmCustomerInput,
  UpdateCrmDealInput,
} from './crm';
import type { BackgroundJobDto, CreateBackgroundJobInput, QueueMetricsDto } from './jobs';
import type { CreateTaskInput, TaskQueryInput, UpdateTaskInput } from './org';
import type { CursorPageMeta } from './pagination';

export class QSystemApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
    public readonly requestId?: string | null,
  ) {
    super(message);
    this.name = 'QSystemApiError';
  }
}

export interface RequestOptions {
  idempotencyKey?: string;
  requestId?: string;
  traceparent?: string;
  signal?: AbortSignal;
}

export interface QSystemClientConfig {
  baseUrl: string;
  getToken?: () => string | undefined | Promise<string | undefined>;
  fetchImpl?: typeof fetch;
  defaultHeaders?: Record<string, string>;
}

function buildQuery(params?: Record<string, unknown>): string {
  if (!params) return '';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length > 0) search.set(key, value.join(','));
    } else {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export function createQSystemClient(config: QSystemClientConfig) {
  const baseUrl = config.baseUrl.replace(/\/+$/, '');
  const fetchFn = config.fetchImpl ?? globalThis.fetch;

  async function request<T>(
    method: string,
    path: string,
    body?: unknown,
    options?: RequestOptions,
  ): Promise<T> {
    const headers: Record<string, string> = {
      ...(config.defaultHeaders ?? {}),
    };
    const token = await config.getToken?.();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (options?.idempotencyKey) {
      headers['Idempotency-Key'] = options.idempotencyKey;
    }
    if (options?.requestId) {
      headers['X-Request-Id'] = options.requestId;
    }
    if (options?.traceparent) {
      headers.traceparent = options.traceparent;
    }

    const response = await fetchFn(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: options?.signal,
    });

    const requestId = response.headers.get('x-request-id');
    const text = await response.text();
    const parsed = text ? (JSON.parse(text) as unknown) : undefined;

    if (!response.ok) {
      const errBody = (parsed && typeof parsed === 'object' ? parsed : {}) as Partial<ApiError>;
      throw new QSystemApiError(
        response.status,
        errBody.code ?? 'HTTP_ERROR',
        errBody.message ?? `HTTP ${response.status}`,
        errBody.details,
        requestId,
      );
    }

    return parsed as T;
  }

  return {
    request,
    openApi: {
      getSpec: (options?: RequestOptions) =>
        request<Record<string, unknown>>('GET', '/api/v1/openapi.json', undefined, options),
    },
    tasks: {
      list: (query?: Partial<TaskQueryInput> & { cursor?: string; limit?: number }, options?: RequestOptions) =>
        request<{ items: Record<string, unknown>[]; total: number; page: number; pageSize: number; pageInfo?: CursorPageMeta }>(
          'GET',
          `/api/v1/tasks${buildQuery(query)}`,
          undefined,
          options,
        ),
      create: (input: CreateTaskInput, options?: RequestOptions) =>
        request<{ ok: true; task: Record<string, unknown> }>('POST', '/api/v1/tasks', input, options),
      update: (id: string, input: UpdateTaskInput, options?: RequestOptions) =>
        request<{ ok: true; task: Record<string, unknown>; spawnedNextTask?: Record<string, unknown> | null }>(
          'PATCH',
          `/api/v1/tasks/${encodeURIComponent(id)}`,
          input,
          options,
        ),
    },
    crm: {
      listCustomers: (query?: CrmCustomerQueryInput, options?: RequestOptions) =>
        request<{ items: Record<string, unknown>[]; total: number; pageInfo?: CursorPageMeta }>(
          'GET',
          `/api/v1/crm/customers${buildQuery(query)}`,
          undefined,
          options,
        ),
      createCustomer: (input: CreateCrmCustomerInput, options?: RequestOptions) =>
        request<{ ok: true; customer: Record<string, unknown> }>('POST', '/api/v1/crm/customers', input, options),
      updateCustomer: (id: string, input: UpdateCrmCustomerInput, options?: RequestOptions) =>
        request<{ ok: true; customer: Record<string, unknown> }>(
          'PATCH',
          `/api/v1/crm/customers/${encodeURIComponent(id)}`,
          input,
          options,
        ),
      listDeals: (query?: CrmDealQueryInput, options?: RequestOptions) =>
        request<{ items: Record<string, unknown>[]; total: number; pageInfo?: CursorPageMeta }>(
          'GET',
          `/api/v1/crm/deals${buildQuery(query)}`,
          undefined,
          options,
        ),
      createDeal: (input: CreateCrmDealInput, options?: RequestOptions) =>
        request<{ ok: true; deal: Record<string, unknown>; opportunity: Record<string, unknown> }>(
          'POST',
          '/api/v1/crm/deals',
          input,
          options,
        ),
      updateDeal: (id: string, input: UpdateCrmDealInput, options?: RequestOptions) =>
        request<{ ok: true; deal: Record<string, unknown>; opportunity: Record<string, unknown> }>(
          'PATCH',
          `/api/v1/crm/deals/${encodeURIComponent(id)}`,
          input,
          options,
        ),
      listContacts: (query?: CrmContactQueryInput, options?: RequestOptions) =>
        request<{ items: Record<string, unknown>[]; total: number; pageInfo?: CursorPageMeta }>(
          'GET',
          `/api/v1/crm/contacts${buildQuery(query)}`,
          undefined,
          options,
        ),
      createContact: (input: CreateCrmContactInput, options?: RequestOptions) =>
        request<{ ok: true; contact: Record<string, unknown> }>('POST', '/api/v1/crm/contacts', input, options),
      updateContact: (id: string, input: UpdateCrmContactInput, options?: RequestOptions) =>
        request<{ ok: true; contact: Record<string, unknown> }>(
          'PATCH',
          `/api/v1/crm/contacts/${encodeURIComponent(id)}`,
          input,
          options,
        ),
      addContactInteraction: (
        id: string,
        input: AddCrmContactInteractionInput,
        options?: RequestOptions,
      ) =>
        request<{ ok: true; contact: Record<string, unknown> }>(
          'POST',
          `/api/v1/crm/contacts/${encodeURIComponent(id)}/interactions`,
          input,
          options,
        ),
    },
    reports: {
      taskOverview: (options?: RequestOptions) =>
        request<Record<string, unknown>>('GET', '/api/v1/reports/tasks/overview', undefined, options),
      crmSummary: (options?: RequestOptions) =>
        request<Record<string, unknown>>('GET', '/api/v1/reports/crm/summary', undefined, options),
      hrmOverview: (options?: RequestOptions) =>
        request<Record<string, unknown>>('GET', '/api/v1/reports/hrm/overview', undefined, options),
    },
    jobs: {
      enqueue: (input: CreateBackgroundJobInput, options?: RequestOptions) =>
        request<{ ok: true; job: BackgroundJobDto }>('POST', '/api/v1/jobs', input, options),
      get: (id: string, options?: RequestOptions) =>
        request<BackgroundJobDto>('GET', `/api/v1/jobs/${encodeURIComponent(id)}`, undefined, options),
      list: (query?: { cursor?: string; limit?: number; status?: string }, options?: RequestOptions) =>
        request<{ items: BackgroundJobDto[]; total: number; pageInfo: CursorPageMeta }>(
          'GET',
          `/api/v1/jobs${buildQuery(query)}`,
          undefined,
          options,
        ),
      queueMetrics: (options?: RequestOptions) =>
        request<QueueMetricsDto>('GET', '/api/v1/jobs/queue/metrics', undefined, options),
    },
  };
}

export type QSystemClient = ReturnType<typeof createQSystemClient>;
