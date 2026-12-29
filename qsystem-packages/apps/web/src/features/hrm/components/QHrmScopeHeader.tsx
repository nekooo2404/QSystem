'use client';

import { Building2 } from 'lucide-react';
import {
  QHRM_SEGMENTS,
  formatUnitScopeSummary,
  type QHrmSegmentId,
} from '../../../domain/hrm-directory';
import { ScopeBanner, SegmentedControl, StatusBadge } from '../../../components/ui';

export interface QHrmScopeHeaderProps {
  activeSegment: QHrmSegmentId;
  onSegmentChange: (segment: QHrmSegmentId) => void;
  unitName?: string | null;
  memberCount: number;
  ssoSyncedCount?: number;
}

export function QHrmScopeHeader({
  activeSegment,
  onSegmentChange,
  unitName,
  memberCount,
  ssoSyncedCount = 0,
}: QHrmScopeHeaderProps) {
  return (
    <div className="qts-hrm-scope-header" data-testid="qhrm-scope-header">
      <ScopeBanner
        icon={<Building2 size={15} />}
        label={formatUnitScopeSummary(unitName, memberCount)}
        action={
          ssoSyncedCount > 0 ? (
            <StatusBadge tone="info">Đồng bộ từ SSO · {ssoSyncedCount}</StatusBadge>
          ) : (
            <StatusBadge tone="neutral">QHRM</StatusBadge>
          )
        }
      />
      <SegmentedControl
        ariaLabel="Phân mục nhân sự"
        layoutId="qhrm-segment-pill"
        value={activeSegment}
        onChange={onSegmentChange}
        options={QHRM_SEGMENTS}
      />
    </div>
  );
}
