'use client';

import { QCRM_SEGMENTS, type QCrmSegmentId } from '../../../domain/crm-pipeline';
import { SegmentedControl, StatusBadge } from '../../../components/ui';

export interface QCrmAppleToolbarProps {
  activeSegment: QCrmSegmentId;
  onSegmentChange: (segment: QCrmSegmentId) => void;
  openDealsCount?: number;
}

export function QCrmAppleToolbar({
  activeSegment,
  onSegmentChange,
  openDealsCount = 0,
}: QCrmAppleToolbarProps) {
  return (
    <div className="qts-apple-toolbar" data-testid="qcrm-apple-toolbar">
      <SegmentedControl
        ariaLabel="Phân mục CRM"
        layoutId="qcrm-segment-pill"
        value={activeSegment}
        onChange={onSegmentChange}
        options={QCRM_SEGMENTS}
      />
      <div className="qts-apple-toolbar__meta">
        <StatusBadge tone="info">{openDealsCount} cơ hội đang mở</StatusBadge>
      </div>
    </div>
  );
}
