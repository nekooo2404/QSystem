export const SSO_BASE_PATH = (process.env.NEXT_PUBLIC_SSO_BASE_PATH ?? '')
  .trim()
  .replace(/\/+$/, '');

export function ssoPath(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${SSO_BASE_PATH}${normalized}`;
}

export class SsoApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function ssoFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: {
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new SsoApiError(
      res.status,
      String(data.code ?? data.error ?? 'REQUEST_FAILED'),
      String(data.message ?? data.error_description ?? 'Yêu cầu thất bại. Vui lòng thử lại.'),
    );
  }
  return data as T;
}

export interface SsoUserProfile {
  id: string;
  email: string;
  emailVerified: boolean;
  name: string;
  avatarUrl: string | null;
  groups: string[];
  isAdmin: boolean;
  status: string;
  mfaEnabled: boolean;
  mustChangePassword?: boolean;
}
