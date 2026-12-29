'use client';

import { QASSET_SEGMENTS, type QAssetSegmentId } from '../../../domain/asset-lifecycle';
import { SegmentedControl, StatusBadge } from '../../../components/ui';

export interface QAssetAppleToolbarProps {
  activeSegment: QAssetSegmentId;
  onSegmentChange: (segment: QAssetSegmentId) => void;
  totalAssets?: number;
  maintenanceCount?: number;
}

export function QAssetAppleToolbar({
  activeSegment,
  onSegmentChange,
  totalAssets = 0,
  maintenanceCount = 0,
}: QAssetAppleToolbarProps) {
  return (
    <div className="qts-apple-toolbar" data-testid="qasset-apple-toolbar">
      <SegmentedControl
        ariaLabel="Phân mục tài sản"
        layoutId="qasset-segment-pill"
        value={activeSegment}
        onChange={onSegmentChange}
        options={QASSET_SEGMENTS}
      />
      <div className="qts-apple-toolbar__meta">
        <StatusBadge tone="neutral">{totalAssets} tài sản</StatusBadge>
        {maintenanceCount > 0 ? (
          <StatusBadge tone="warning">{maintenanceCount} đang bảo trì</StatusBadge>
        ) : null}
      </div>
    </div>
  );
}
