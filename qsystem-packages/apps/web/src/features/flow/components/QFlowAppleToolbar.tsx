'use client';

import { QFLOW_SEGMENTS, type QFlowSegmentId } from '../../../domain/flow-approvals';
import { SegmentedControl, StatusBadge } from '../../../components/ui';

export interface QFlowAppleToolbarProps {
  activeSegment: QFlowSegmentId;
  onSegmentChange: (segment: QFlowSegmentId) => void;
  pendingCount?: number;
}

export function QFlowAppleToolbar({
  activeSegment,
  onSegmentChange,
  pendingCount = 0,
}: QFlowAppleToolbarProps) {
  return (
    <div className="qts-apple-toolbar" data-testid="qflow-apple-toolbar">
      <SegmentedControl
        ariaLabel="Phân mục phê duyệt"
        layoutId="qflow-segment-pill"
        value={activeSegment}
        onChange={onSegmentChange}
        options={QFLOW_SEGMENTS}
      />
      <div className="qts-apple-toolbar__meta">
        <StatusBadge tone={pendingCount > 0 ? 'warning' : 'success'}>
          {pendingCount > 0 ? `${pendingCount} chờ duyệt` : 'Đã xử lý hết'}
        </StatusBadge>
      </div>
    </div>
  );
}
