'use client';

import { ShieldCheck } from 'lucide-react';
import {
  ACCOUNT_SEGMENTS,
  NOTIFICATION_FILTERS,
  SETTING_SEGMENTS,
  type AccountSegmentId,
  type NotificationFilterId,
  type SettingSegmentId,
} from '../../domain/system-preferences';
import { ScopeBanner } from './ScopeBanner';
import { SegmentedControl } from './SegmentedControl';
import { StatusBadge } from './StatusBadge';

export interface AccountAppleHeaderProps {
  activeSegment: AccountSegmentId;
  onSegmentChange: (segment: AccountSegmentId) => void;
  email?: string | null;
  ssoManaged?: boolean;
}

export function AccountAppleHeader({
  activeSegment,
  onSegmentChange,
  email,
  ssoManaged = true,
}: AccountAppleHeaderProps) {
  return (
    <div className="qts-hrm-scope-header" data-testid="account-apple-header">
      <ScopeBanner
        icon={<ShieldCheck size={15} />}
        label={email ? `Tài khoản · ${email}` : 'Tài khoản cá nhân'}
        action={
          <StatusBadge tone={ssoManaged ? 'info' : 'neutral'}>
            {ssoManaged ? 'Bảo vệ bởi QTS SSO' : 'Tài khoản cục bộ'}
          </StatusBadge>
        }
      />
      <SegmentedControl
        ariaLabel="Phân mục tài khoản"
        layoutId="account-segment-pill"
        value={activeSegment}
        onChange={onSegmentChange}
        options={ACCOUNT_SEGMENTS}
      />
    </div>
  );
}

export interface SettingAppleHeaderProps {
  activeSegment: SettingSegmentId;
  onSegmentChange: (segment: SettingSegmentId) => void;
}

export function SettingAppleHeader({
  activeSegment,
  onSegmentChange,
}: SettingAppleHeaderProps) {
  return (
    <div className="qts-apple-toolbar" data-testid="setting-apple-header">
      <SegmentedControl
        ariaLabel="Phân mục cài đặt"
        layoutId="setting-segment-pill"
        value={activeSegment}
        onChange={onSegmentChange}
        options={SETTING_SEGMENTS}
      />
    </div>
  );
}

export interface NotificationsAppleFilterProps {
  activeFilter: NotificationFilterId;
  onFilterChange: (filter: NotificationFilterId) => void;
  unreadCount: number;
}

export function NotificationsAppleFilter({
  activeFilter,
  onFilterChange,
  unreadCount,
}: NotificationsAppleFilterProps) {
  return (
    <div className="qts-apple-toolbar" data-testid="notifications-apple-filter">
      <SegmentedControl
        ariaLabel="Lọc thông báo"
        layoutId="notifications-filter-pill"
        value={activeFilter}
        onChange={onFilterChange}
        options={NOTIFICATION_FILTERS.map((opt) => ({
          ...opt,
          count: opt.id === 'unread' ? unreadCount : undefined,
        }))}
      />
      <div className="qts-apple-toolbar__meta">
        <StatusBadge tone={unreadCount > 0 ? 'info' : 'neutral'}>
          {unreadCount > 0 ? `${unreadCount} chưa đọc` : 'Không có thông báo mới'}
        </StatusBadge>
      </div>
    </div>
  );
}
