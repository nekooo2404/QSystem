import type { StatusTone } from './task-filters';

export type QCrmSegmentId = 'overview' | 'leads' | 'deals' | 'customers' | 'activities';

export interface QCrmSegment {
  id: QCrmSegmentId;
  label: string;
}

export const QCRM_SEGMENTS: readonly QCrmSegment[] = [
  { id: 'overview', label: 'Tổng quan' },
  { id: 'leads', label: 'Tiềm năng' },
  { id: 'deals', label: 'Cơ hội' },
  { id: 'customers', label: 'Khách hàng' },
  { id: 'activities', label: 'Hoạt động' },
] as const;

export function getDealStageTone(stage?: string | null): StatusTone {
  const normalized = (stage ?? '').toUpperCase();
  if (normalized === 'WON' || normalized === 'CLOSED_WON') return 'success';
  if (normalized === 'LOST' || normalized === 'CLOSED_LOST') return 'danger';
  if (normalized === 'NEGOTIATION' || normalized === 'PROPOSAL') return 'warning';
  if (normalized === 'QUALIFIED' || normalized === 'DEMO') return 'info';
  return 'neutral';
}
