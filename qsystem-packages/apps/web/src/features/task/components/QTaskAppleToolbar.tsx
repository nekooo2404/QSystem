'use client';

import { QTASK_VIEW_TABS, type QTaskViewTabId } from '../../../domain/task-filters';
import { SegmentedControl, StatusBadge } from '../../../components/ui';

export interface QTaskAppleToolbarProps {
  activeTab: QTaskViewTabId;
  onTabChange: (tab: QTaskViewTabId) => void;
  totalCount: number;
  overdueCount?: number;
}

export function QTaskAppleToolbar({
  activeTab,
  onTabChange,
  totalCount,
  overdueCount = 0,
}: QTaskAppleToolbarProps) {
  return (
    <div className="qts-apple-toolbar" data-testid="qtask-apple-toolbar">
      <SegmentedControl
        ariaLabel="Chế độ xem công việc"
        layoutId="qtask-view-segmented-pill"
        value={activeTab}
        onChange={onTabChange}
        options={QTASK_VIEW_TABS.map((tab) => ({
          id: tab.id,
          label: tab.label,
          count: tab.id === 'all' ? totalCount : undefined,
        }))}
      />
      <div className="qts-apple-toolbar__meta">
        <StatusBadge tone="neutral">{totalCount} công việc</StatusBadge>
        {overdueCount > 0 ? (
          <StatusBadge tone="danger">{overdueCount} quá hạn</StatusBadge>
        ) : null}
      </div>
    </div>
  );
}
