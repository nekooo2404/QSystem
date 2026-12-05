export interface ValueSchema<T> {
  parse(data: unknown): T;
}

const CSRF_COOKIE = 'qsystem_csrf';
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const COOKIE_TRANSPORT_PATHS = new Set(['/api/auth/login', '/api/auth/refresh']);

/**
 * Zero-JS-Token transport: neither the access token nor the refresh token ever
 * lives in JavaScript memory or Web Storage. Both are `httpOnly` cookies
 * managed exclusively by the browser and backend, paired with CSRF double-guard
 * headers (`X-CSRF-Token` + `X-Requested-With`).
 *
 * `setAccessToken` / `getAccessToken` remain as no-op shims for legacy test
 * imports and always keep zero token state in memory.
 */
export function setAccessToken(_token: string | null): void {
  // Intentionally a no-op: access tokens are never stored in JS memory.
}

export function getAccessToken(): string | null {
  return null;
}

function readCsrfCookie(): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  for (const part of document.cookie.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    if (key !== CSRF_COOKIE) continue;
    const val = part.slice(eq + 1).trim();
    if (!val) return null;
    try {
      return decodeURIComponent(val);
    } catch {
      return val;
    }
  }
  return null;
}

/**
 * Builds CSRF protection headers for mutating browser requests authenticated
 * via `httpOnly` cookies.
 */
export function buildCsrfHeaders(method?: string): Record<string, string> {
  const upper = (method ?? 'GET').toUpperCase();
  if (!MUTATING_METHODS.has(upper)) return {};
  const headers: Record<string, string> = {
    'X-Requested-With': 'QSystem',
  };
  const csrfToken = readCsrfCookie();
  if (csrfToken) {
    headers['X-CSRF-Token'] = csrfToken;
  }
  return headers;
}

export class ApiError extends Error {
  constructor(
    readonly code: string | undefined,
    readonly status: number,
    readonly details?: unknown,
    cause?: unknown,
  ) {
    // `message` carries the human sentence, never the raw code or a stack.
    super(code ?? 'REQUEST_FAILED', cause !== undefined ? { cause } : undefined);
    this.name = 'ApiError';
  }
}

/** Single-flight: concurrent 401s share one POST /api/auth/refresh. */
let refreshPromise: Promise<boolean> | null = null;

function refreshOnce(): Promise<boolean> {
  if (!refreshPromise) {
    const headers = new Headers(buildCsrfHeaders('POST'));
    headers.set('X-Auth-Transport', 'cookie');
    refreshPromise = fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'include',
      headers,
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

/**
 * Exchanges the `httpOnly` refresh cookie for a fresh `httpOnly` access cookie.
 * Returns `null` because tokens never enter JavaScript memory.
 */
export async function ensureAccessToken(): Promise<string | null> {
  await refreshOnce();
  return null;
}

export interface RawApiFetchInit<T> extends RequestInit {
  /** Any Zod schema (or anything with `parse`); the return type is its output. */
  schema?: ValueSchema<T>;
  /** Optional request deadline in milliseconds combined via AbortSignal.any. */
  timeoutMs?: number;
}

function buildSignal(signal?: AbortSignal | null, timeoutMs?: number): AbortSignal | undefined {
  if (!timeoutMs) return signal ?? undefined;
  if (typeof AbortSignal === 'undefined' || typeof AbortSignal.timeout !== 'function') {
    return signal ?? undefined;
  }
  const deadline = AbortSignal.timeout(timeoutMs);
  return signal && typeof AbortSignal.any === 'function'
    ? AbortSignal.any([signal, deadline])
    : (signal ?? deadline);
}

async function send(path: string, init: RequestInit, timeoutMs?: number): Promise<Response> {
  const headers = new Headers(init.headers);
  const csrfHeaders = buildCsrfHeaders(init.method);
  for (const [key, value] of Object.entries(csrfHeaders)) {
    if (!headers.has(key)) headers.set(key, value);
  }
  if (COOKIE_TRANSPORT_PATHS.has(path) && !headers.has('X-Auth-Transport')) {
    headers.set('X-Auth-Transport', 'cookie');
  }
  const signal = buildSignal(init.signal, timeoutMs);
  return fetch(path, { ...init, ...(signal ? { signal } : {}), credentials: 'include', headers });
}

const SKIP_REFRESH_PATHS = new Set(['/api/auth/refresh', '/api/auth/login', '/api/auth/logout']);

export async function rawApiFetch<T = unknown>(
  path: string,
  init: RawApiFetchInit<T> = {},
): Promise<T> {
  const { schema, timeoutMs, ...requestInit } = init;
  let res = await send(path, requestInit, timeoutMs);

  if (res.status === 401 && !SKIP_REFRESH_PATHS.has(path)) {
    const refreshed = await refreshOnce();
    if (refreshed) res = await send(path, requestInit, timeoutMs);
  }

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(
      body && typeof body.code === 'string' ? body.code : undefined,
      res.status,
      body && typeof body === 'object' && 'details' in body ? body.details : undefined,
      body ?? undefined,
    );
  }

  if (res.status === 204) return undefined as T;
  const data = (await res.json()) as unknown;
  return schema ? schema.parse(data) : (data as T);
}
