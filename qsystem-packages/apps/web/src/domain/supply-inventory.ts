import type { StatusTone } from './task-filters';

export type QSupplySegmentId = 'inventory' | 'catalog' | 'movements' | 'suppliers';

export interface QSupplySegment {
  id: QSupplySegmentId;
  label: string;
}

export const QSUPPLY_SEGMENTS: readonly QSupplySegment[] = [
  { id: 'inventory', label: 'Tồn kho' },
  { id: 'catalog', label: 'Danh mục SKU' },
  { id: 'movements', label: 'Nhập / Xuất' },
  { id: 'suppliers', label: 'Nhà cung cấp' },
] as const;

export function getStockHealthTone(quantity: number, reorderPoint = 5): StatusTone {
  if (quantity <= 0) return 'danger';
  if (quantity <= reorderPoint) return 'warning';
  return 'success';
}

export function formatStockSummary(totalSkus: number, lowStockCount: number): string {
  const safeTotal = Math.max(0, totalSkus);
  const safeLow = Math.max(0, lowStockCount);
  if (safeLow === 0) return `${safeTotal} SKU · Tồn kho ổn định`;
  return `${safeTotal} SKU · ${safeLow} cần nhập bổ sung`;
}
