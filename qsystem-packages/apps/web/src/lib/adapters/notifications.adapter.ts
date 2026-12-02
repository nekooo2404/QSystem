import type { NotifyChannel, NotifyStatus, Role } from '@qsystem/contracts';
import { apiFetch, getAccessToken } from '../api/client';

export interface NotificationItem {
  id: string;
  channel: NotifyChannel;
  recipient: string;
  recipientId: string | null;
  payload: Record<string, unknown> | null;
  status: NotifyStatus;
  attempts: number;
  readAt?: string | null;
  createdAt: string;
}

const ROLE_LABELS: Record<Role, string> = {
  DIRECTOR: 'Giám đốc',
  MANAGER: 'Quản lý',
  EMPLOYEE: 'Nhân viên',
  HR: 'Nhân sự (HR)',
  ACCOUNTANT: 'Kế toán',
  WAREHOUSE: 'Thủ kho',
  BUYER: 'Mua hàng',
  ASSET_MANAGER: 'Quản lý tài sản',
  MARKETER: 'Marketing',
};

export function formatRole(role: string): string {
  return ROLE_LABELS[role as Role] ?? role;
}

const STATUS_LABELS: Record<NotifyStatus, string> = {
  PENDING: 'Chờ gửi',
  SENT: 'Đã gửi',
  FAILED: 'Gửi lỗi',
  DEAD: 'Gửi lỗi',
};

export function formatNotifyStatus(status: NotifyStatus): string {
  return STATUS_LABELS[status] ?? status;
}

export function notificationTitle(item: NotificationItem): string {
  const payload = item.payload ?? {};
  for (const key of ['title', 'subject', 'message', 'text', 'body'] as const) {
    const value = payload[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return 'Thông báo hệ thống';
}

export function notificationBody(item: NotificationItem): string {
  const payload = item.payload ?? {};
  const title = notificationTitle(item);
  const body = payload.body;
  return typeof body === 'string' && body.trim() && body.trim() !== title ? body.trim() : '';
}

export function formatNotificationRelativeTime(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const min = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (min < 60) return `${min} phút trước`;
  if (min < 1440) return `${Math.round(min / 60)} giờ trước`;
  return min < 2880 ? 'Hôm qua' : `${Math.round(min / 1440)} ngày trước`;
}

export function countUnread(items: NotificationItem[]): number {
  return items.filter((item) => item.readAt === null || item.readAt === undefined).length;
}

export function list(init?: { priority?: RequestPriority }): Promise<NotificationItem[]> {
  return apiFetch<NotificationItem[]>('/api/notifications', init?.priority ? { priority: init.priority } : undefined);
}

export function markRead(id: string): Promise<NotificationItem> {
  return apiFetch<NotificationItem>(`/api/notifications/${encodeURIComponent(id)}/read`, {
    method: 'PATCH',
  }).then((updated) => {
    const readAt = updated?.readAt ?? new Date().toISOString();
    if (sharedItems) {
      sharedItems = sharedItems.map((item) => (item.id === id ? { ...item, readAt } : item));
      for (const sub of Array.from(subscribers)) {
        try {
          sub.onUpdate(sharedItems);
        } catch {
          // ignore subscriber errors
        }
      }
    }
    return updated;
  });
}

export function markAllRead(): Promise<{ ok: true; count: number; readAt: string }> {
  return apiFetch<{ ok: true; count: number; readAt: string }>('/api/notifications/read-all', {
    method: 'POST',
  }).then((result) => {
    const readAt = result?.readAt ?? new Date().toISOString();
    if (sharedItems) {
      sharedItems = sharedItems.map((item) => (item.readAt ? item : { ...item, readAt }));
      for (const sub of Array.from(subscribers)) {
        try {
          sub.onUpdate(sharedItems);
        } catch {
          // ignore subscriber errors
        }
      }
    }
    return result;
  });
}

interface PollingSubscriber {
  onUpdate: (items: NotificationItem[]) => void;
  intervalMs: number;
  onError?: (err: unknown) => void;
}

const subscribers = new Set<PollingSubscriber>();
let sharedTimer: ReturnType<typeof setTimeout> | null = null;
let sharedStreamController: AbortController | null = null;
let sharedStopStreamTimer: ReturnType<typeof setTimeout> | null = null;
let sharedInFlight = false;
let sharedItems: NotificationItem[] | null = null;
let isListeningVisibility = false;

async function singletonPull() {
  if (subscribers.size === 0 || (typeof document !== 'undefined' && document.hidden) || sharedInFlight) return;
  sharedInFlight = true;
  try {
    const items = await list({ priority: 'low' });
    sharedItems = items;
    for (const sub of Array.from(subscribers)) {
      try {
        sub.onUpdate(items);
      } catch {
        // ignore subscriber errors
      }
    }
  } catch (err) {
    for (const sub of Array.from(subscribers)) {
      try {
        sub.onError?.(err);
      } catch {
        // ignore subscriber errors
      }
    }
  } finally {
    sharedInFlight = false;
  }
}

function getMinInterval(): number {
  if (subscribers.size === 0) return 30_000;
  let min = 30_000;
  for (const sub of subscribers) {
    if (sub.intervalMs < min) min = sub.intervalMs;
  }
  return min;
}

function scheduleSingleton() {
  if (sharedTimer) clearTimeout(sharedTimer);
  if (subscribers.size === 0) return;
  const interval = getMinInterval();
  sharedTimer = setTimeout(() => {
    void singletonPull().then(scheduleSingleton);
  }, interval);
}

function startSingletonStream() {
  if (sharedStopStreamTimer) {
    clearTimeout(sharedStopStreamTimer);
    sharedStopStreamTimer = null;
  }
  if (sharedStreamController || typeof AbortController === 'undefined') return;
  const token = getAccessToken();
  if (!token) return;
  const ctrl = new AbortController();
  sharedStreamController = ctrl;
  void fetch('/api/notifications/stream', {
    headers: { Authorization: `Bearer ${token}` },
    credentials: 'include',
    priority: 'low',
    signal: ctrl.signal,
  } as RequestInit)
    .then(async (res) => {
      const reader = res.body?.getReader?.();
      if (!res.ok || !reader) return;
      const decoder = new TextDecoder();
      while (subscribers.size > 0 && !ctrl.signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        if (chunk.includes('event: notification')) {
          void singletonPull();
        }
      }
    })
    .catch(() => {
      // Fallback polling timer remains active.
    })
    .finally(() => {
      if (sharedStreamController === ctrl) {
        sharedStreamController = null;
      }
    });
}

function stopSingletonStream(immediate = false) {
  if (sharedStopStreamTimer) {
    clearTimeout(sharedStopStreamTimer);
    sharedStopStreamTimer = null;
  }
  const abortNow = () => {
    if (sharedStreamController) {
      sharedStreamController.abort();
      sharedStreamController = null;
    }
  };
  if (immediate) {
    abortNow();
    return;
  }
  // Grace period avoids ERR_ABORTED during React StrictMode double-mount cleanup
  sharedStopStreamTimer = setTimeout(() => {
    sharedStopStreamTimer = null;
    if (subscribers.size === 0) {
      abortNow();
    }
  }, 150);
}

function onVisibilityChange() {
  if (typeof document !== 'undefined' && document.hidden) {
    if (sharedTimer) {
      clearTimeout(sharedTimer);
      sharedTimer = null;
    }
    stopSingletonStream(true);
    return;
  }
  void singletonPull().then(scheduleSingleton);
  startSingletonStream();
}

export function startPolling(
  onUpdate: (items: NotificationItem[]) => void,
  intervalMs = 30_000,
  onError?: (err: unknown) => void,
): () => void {
  const subscriber: PollingSubscriber = { onUpdate, intervalMs, onError };
  subscribers.add(subscriber);

  if (subscribers.size === 1) {
    if (sharedStopStreamTimer) {
      clearTimeout(sharedStopStreamTimer);
      sharedStopStreamTimer = null;
    }
    if (!isListeningVisibility && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
      isListeningVisibility = true;
    }
    void singletonPull().then(() => {
      scheduleSingleton();
      if (typeof document !== 'undefined' && !document.hidden) {
        startSingletonStream();
      }
    });
  } else {
    // Shared singleton: immediately deliver existing snapshot to new subscriber if present
    if (sharedItems) {
      onUpdate(sharedItems);
    }
    scheduleSingleton();
  }

  return () => {
    subscribers.delete(subscriber);
    if (subscribers.size === 0) {
      if (sharedTimer) {
        clearTimeout(sharedTimer);
        sharedTimer = null;
      }
      stopSingletonStream();
      if (isListeningVisibility && typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
        isListeningVisibility = false;
      }
      sharedItems = null;
    } else {
      scheduleSingleton();
    }
  };
}
