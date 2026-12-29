export type QSocialSegmentId = 'feed' | 'groups' | 'events' | 'messages';

export interface QSocialSegment {
  id: QSocialSegmentId;
  label: string;
}

export const QSOCIAL_SEGMENTS: readonly QSocialSegment[] = [
  { id: 'feed', label: 'Bảng tin' },
  { id: 'groups', label: 'Nhóm' },
  { id: 'events', label: 'Sự kiện' },
  { id: 'messages', label: 'Tin nhắn' },
] as const;
