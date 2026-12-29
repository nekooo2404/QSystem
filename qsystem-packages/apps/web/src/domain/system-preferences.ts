import type { StatusTone } from './task-filters';

export type AccountSegmentId = 'profile' | 'security' | 'sessions';
export type SettingSegmentId = 'appearance' | 'notifications' | 'workspace';
export type NotificationFilterId = 'all' | 'unread' | 'mentions';

export const ACCOUNT_SEGMENTS = [
  { id: 'profile', label: 'Hồ sơ' },
  { id: 'security', label: 'Bảo mật & SSO' },
  { id: 'sessions', label: 'Phiên đăng nhập' },
] as const;

export const SETTING_SEGMENTS = [
  { id: 'appearance', label: 'Giao diện' },
  { id: 'notifications', label: 'Thông báo' },
  { id: 'workspace', label: 'Không gian làm việc' },
] as const;

export const NOTIFICATION_FILTERS = [
  { id: 'all', label: 'Tất cả' },
  { id: 'unread', label: 'Chưa đọc' },
  { id: 'mentions', label: 'Nhắc đến tôi' },
] as const;

export function getNotificationPriorityTone(
  unread: boolean,
  category?: string | null,
): StatusTone {
  const normalized = (category ?? '').toUpperCase();
  if (normalized === 'SECURITY' || normalized === 'ALERT') return 'danger';
  if (normalized === 'APPROVAL' || normalized === 'DEADLINE') return 'warning';
  return unread ? 'info' : 'neutral';
}
