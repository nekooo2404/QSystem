import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch, getAccessToken, setAccessToken } from '../src/lib/api/client';
import { humanizeApiError } from '../src/lib/errors/humanize';

type Call = { url: string; init: RequestInit };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function headerOf(init: RequestInit | undefined, name: string): string | undefined {
  return new Headers(init?.headers).get(name) ?? undefined;
}

describe('apiFetch zero-JS-token httpOnly cookie transport & single-flight refresh', () => {
  let calls: Call[];
  let cookieAuthed: boolean;

  beforeEach(() => {
    calls = [];
    cookieAuthed = false;
    document.cookie = 'qsystem_csrf=; path=/; max-age=0';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, init: init ?? {} });
        if (url === '/api/auth/refresh') {
          cookieAuthed = true;
          document.cookie = 'qsystem_csrf=csrf-token-rotated; path=/';
          return json(201, { authenticated: true });
        }
        if (cookieAuthed) {
          return json(200, { url });
        }
        return json(401, { code: 'UNAUTHORIZED', message: 'expired' });
      }),
    );
  });

  afterEach(() => {
    document.cookie = 'qsystem_csrf=; path=/; max-age=0';
  });

  it('refreshes once for three concurrent 401s via httpOnly cookie without storing any token in JS memory', async () => {
    const paths = ['/api/me', '/api/org/departments', '/api/notifications'];
    const results = await Promise.all(paths.map((p) => apiFetch<{ url: string }>(p)));

    const refreshCalls = calls.filter((c) => c.url === '/api/auth/refresh');
    expect(refreshCalls).toHaveLength(1);
    expect(refreshCalls[0].init.method).toBe('POST');
    expect(refreshCalls[0].init.credentials).toBe('include');
    expect(headerOf(refreshCalls[0].init, 'x-auth-transport')).toBe('cookie');
    expect(headerOf(refreshCalls[0].init, 'x-requested-with')).toBe('QSystem');

    // No Authorization header or JS token ever leaves/enters browser JS memory.
    for (const call of calls) {
      expect(headerOf(call.init, 'authorization')).toBeUndefined();
    }
    expect(getAccessToken()).toBeNull();
    setAccessToken('should-never-be-stored');
    expect(getAccessToken()).toBeNull();

    expect(results.map((r) => r.url).toSorted()).toEqual(paths.toSorted());
  });

  it('attaches X-CSRF-Token from qsystem_csrf cookie and X-Requested-With on mutating requests', async () => {
    cookieAuthed = true;
    document.cookie = 'qsystem_csrf=csrf-abc-123; path=/';

    await apiFetch('/api/org/tasks', { method: 'POST', body: JSON.stringify({ title: 'Test' }) });
    const postCall = calls.find((c) => c.url === '/api/org/tasks');
    expect(postCall).toBeDefined();
    expect(headerOf(postCall?.init, 'x-csrf-token')).toBe('csrf-abc-123');
    expect(headerOf(postCall?.init, 'x-requested-with')).toBe('QSystem');
    expect(postCall?.init.credentials).toBe('include');
  });

  it('never stores any token in localStorage or JS memory', async () => {
    await apiFetch('/api/me');
    expect(getAccessToken()).toBeNull();
    expect(window.localStorage.getItem('accessToken')).toBeNull();
    expect(JSON.stringify({ ...window.localStorage })).not.toContain('access_token');
  });

  it('a non-401 failure surfaces a typed ApiError carrying the raw code, not a rendered message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(429, { code: 'RATE_LIMITED', message: 'Too many login attempts' })),
    );
    const err = await apiFetch('/api/auth/login', { method: 'POST' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe('RATE_LIMITED');
    expect((err as ApiError).status).toBe(429);
  });

  it('applies the optional schema to a successful body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { id: 'u1' })));
    const out = await apiFetch<{ id: string }>('/api/me', {
      schema: { parse: (d: unknown) => d as { id: string } },
    });
    expect(out.id).toBe('u1');
  });
});

describe('humanizeApiError', () => {
  it('never leaks the raw backend code', () => {
    const msg = humanizeApiError('RATE_LIMITED', 429);
    expect(msg).not.toContain('RATE_LIMITED');
    expect(msg.length).toBeGreaterThan(0);
  });

  it('maps the common auth and network failures into Vietnamese sentences', () => {
    for (const [code, status] of [
      ['INVALID_CREDENTIALS', 401],
      ['UNAUTHORIZED', 401],
      ['SESSION_REVOKED', 401],
      ['FORBIDDEN', 403],
      [undefined, undefined],
    ] as const) {
      const msg = humanizeApiError(code, status);
      expect(msg).not.toContain(code ?? 'ZZZ');
      expect(msg).toMatch(/[àáảãạăâđêôơư]/i);
    }
  });
});
