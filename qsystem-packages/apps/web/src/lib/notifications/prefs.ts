export const NOTIFICATION_CHANNEL_PREFS = [
  'QTask · Công việc',
  'QHRM · Nhân sự',
  'QCRM · Khách hàng',
  'QSocial · Bảng tin',
] as const;

const NOTIFICATION_PREFS_STORAGE_KEY = 'qsystem:notifications:prefs:v1';

export function defaultNotificationChannelPrefs(): boolean[] {
  return NOTIFICATION_CHANNEL_PREFS.map(() => true);
}

export function readNotificationChannelPrefs(): boolean[] {
  const fallback = defaultNotificationChannelPrefs();
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(NOTIFICATION_PREFS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length !== NOTIFICATION_CHANNEL_PREFS.length) {
      return fallback;
    }
    return parsed.map((value) => (typeof value === 'boolean' ? value : true));
  } catch {
    return fallback;
  }
}

export function writeNotificationChannelPrefs(prefs: boolean[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(NOTIFICATION_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors in restricted environments.
  }
}
