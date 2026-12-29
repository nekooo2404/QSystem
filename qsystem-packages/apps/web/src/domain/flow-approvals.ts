import type { StatusTone } from './task-filters';

export type QFlowSegmentId = 'pending' | 'submitted' | 'completed' | 'templates';

export interface QFlowSegment {
  id: QFlowSegmentId;
  label: string;
}

export const QFLOW_SEGMENTS: readonly QFlowSegment[] = [
  { id: 'pending', label: 'Chờ duyệt' },
  { id: 'submitted', label: 'Tôi đã gửi' },
  { id: 'completed', label: 'Hoàn tất' },
  { id: 'templates', label: 'Biểu mẫu' },
] as const;

export function getApprovalStatusTone(status?: string | null): StatusTone {
  const normalized = (status ?? '').toUpperCase();
  if (normalized === 'APPROVED' || normalized === 'COMPLETED') return 'success';
  if (normalized === 'REJECTED' || normalized === 'CANCELLED') return 'danger';
  if (normalized === 'PENDING' || normalized === 'IN_REVIEW') return 'warning';
  return 'neutral';
}
