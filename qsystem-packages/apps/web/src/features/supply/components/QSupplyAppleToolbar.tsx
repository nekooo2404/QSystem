'use client';

import { Package } from 'lucide-react';
import {
  QSUPPLY_SEGMENTS,
  formatStockSummary,
  type QSupplySegmentId,
} from '../../../domain/supply-inventory';
import { ScopeBanner, SegmentedControl, StatusBadge } from '../../../components/ui';

export interface QSupplyAppleToolbarProps {
  activeSegment: QSupplySegmentId;
  onSegmentChange: (segment: QSupplySegmentId) => void;
  totalSkus?: number;
  lowStockCount?: number;
}

export function QSupplyAppleToolbar({
  activeSegment,
  onSegmentChange,
  totalSkus = 0,
  lowStockCount = 0,
}: QSupplyAppleToolbarProps) {
  return (
    <div className="qts-hrm-scope-header" data-testid="qsupply-apple-toolbar">
      <ScopeBanner
        icon={<Package size={15} />}
        label={formatStockSummary(totalSkus, lowStockCount)}
        action={
          <StatusBadge tone={lowStockCount > 0 ? 'warning' : 'success'}>
            {lowStockCount > 0 ? `${lowStockCount} cảnh báo tồn` : 'Ổn định'}
          </StatusBadge>
        }
      />
      <SegmentedControl
        ariaLabel="Phân mục kho vận"
        layoutId="qsupply-segment-pill"
        value={activeSegment}
        onChange={onSegmentChange}
        options={QSUPPLY_SEGMENTS}
      />
    </div>
  );
}
