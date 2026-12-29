'use client';

import { QSOCIAL_SEGMENTS, type QSocialSegmentId } from '../../../domain/social-feed';
import { SegmentedControl, StatusBadge } from '../../../components/ui';

export interface QSocialAppleToolbarProps {
  activeSegment: QSocialSegmentId;
  onSegmentChange: (segment: QSocialSegmentId) => void;
  unreadMessages?: number;
}

export function QSocialAppleToolbar({
  activeSegment,
  onSegmentChange,
  unreadMessages = 0,
}: QSocialAppleToolbarProps) {
  return (
    <div className="qts-apple-toolbar" data-testid="qsocial-apple-toolbar">
      <SegmentedControl
        ariaLabel="Phân mục truyền thông nội bộ"
        layoutId="qsocial-segment-pill"
        value={activeSegment}
        onChange={onSegmentChange}
        options={QSOCIAL_SEGMENTS}
      />
      {unreadMessages > 0 ? (
        <div className="qts-apple-toolbar__meta">
          <StatusBadge tone="info">{unreadMessages} tin chưa đọc</StatusBadge>
        </div>
      ) : null}
    </div>
  );
}
