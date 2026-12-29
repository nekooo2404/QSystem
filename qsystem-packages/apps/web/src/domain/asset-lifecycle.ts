import type { StatusTone } from './task-filters';

export type QAssetSegmentId = 'registry' | 'assignments' | 'maintenance' | 'depreciation';

export interface QAssetSegment {
  id: QAssetSegmentId;
  label: string;
}

export const QASSET_SEGMENTS: readonly QAssetSegment[] = [
  { id: 'registry', label: 'Tài sản' },
  { id: 'assignments', label: 'Bàn giao' },
  { id: 'maintenance', label: 'Bảo trì' },
  { id: 'depreciation', label: 'Khấu hao' },
] as const;

export function getAssetConditionTone(status?: string | null): StatusTone {
  const normalized = (status ?? '').toUpperCase();
  if (normalized === 'ACTIVE' || normalized === 'IN_USE' || normalized === 'AVAILABLE') return 'success';
  if (normalized === 'MAINTENANCE' || normalized === 'REPAIR') return 'warning';
  if (normalized === 'RETIRED' || normalized === 'LOST' || normalized === 'BROKEN') return 'danger';
  return 'neutral';
}
