import type { StatusTone } from './task-filters';

export type QFinanceSegmentId = 'overview' | 'vouchers' | 'invoices' | 'reports';

export interface QFinanceSegment {
  id: QFinanceSegmentId;
  label: string;
}

export const QFINANCE_SEGMENTS: readonly QFinanceSegment[] = [
  { id: 'overview', label: 'Tổng quan' },
  { id: 'vouchers', label: 'Thu / Chi' },
  { id: 'invoices', label: 'Hóa đơn' },
  { id: 'reports', label: 'Báo cáo' },
] as const;

export function getInvoicePaymentTone(status?: string | null): StatusTone {
  const normalized = (status ?? '').toUpperCase();
  if (normalized === 'PAID' || normalized === 'SETTLED') return 'success';
  if (normalized === 'OVERDUE' || normalized === 'VOID') return 'danger';
  if (normalized === 'PENDING' || normalized === 'PARTIAL') return 'warning';
  return 'neutral';
}
