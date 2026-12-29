'use client';

import { QFINANCE_SEGMENTS, type QFinanceSegmentId } from '../../../domain/finance-ledger';
import { SegmentedControl, StatusBadge } from '../../../components/ui';

export interface QFinanceAppleToolbarProps {
  activeSegment: QFinanceSegmentId;
  onSegmentChange: (segment: QFinanceSegmentId) => void;
  overdueInvoices?: number;
}

export function QFinanceAppleToolbar({
  activeSegment,
  onSegmentChange,
  overdueInvoices = 0,
}: QFinanceAppleToolbarProps) {
  return (
    <div className="qts-apple-toolbar" data-testid="qfinance-apple-toolbar">
      <SegmentedControl
        ariaLabel="Phân mục tài chính"
        layoutId="qfinance-segment-pill"
        value={activeSegment}
        onChange={onSegmentChange}
        options={QFINANCE_SEGMENTS}
      />
      <div className="qts-apple-toolbar__meta">
        <StatusBadge tone={overdueInvoices > 0 ? 'danger' : 'success'}>
          {overdueInvoices > 0 ? `${overdueInvoices} hóa đơn quá hạn` : 'Công nợ đúng hạn'}
        </StatusBadge>
      </div>
    </div>
  );
}
