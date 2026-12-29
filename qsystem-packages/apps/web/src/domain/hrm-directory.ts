import type { StatusTone } from './task-filters';

export type QHrmSegmentId =
  | 'directory'
  | 'orgchart'
  | 'attendance'
  | 'leave'
  | 'contracts'
  | 'payroll';

export interface QHrmSegment {
  id: QHrmSegmentId;
  label: string;
}

export const QHRM_SEGMENTS: readonly QHrmSegment[] = [
  { id: 'directory', label: 'Danh bạ' },
  { id: 'orgchart', label: 'Sơ đồ tổ chức' },
  { id: 'attendance', label: 'Chấm công' },
  { id: 'leave', label: 'Nghỉ phép' },
  { id: 'contracts', label: 'Hợp đồng' },
  { id: 'payroll', label: 'Lương & Đánh giá' },
] as const;

export interface EmployeeSourceBadge {
  label: string;
  tone: StatusTone;
}

export function getEmployeeSourceBadge(source?: string | null): EmployeeSourceBadge {
  if ((source ?? '').toUpperCase() === 'SSO') {
    return { label: 'Đồng bộ từ SSO', tone: 'info' };
  }
  return { label: 'Tạo tại QHRM', tone: 'neutral' };
}

export function formatUnitScopeSummary(
  unitName: string | null | undefined,
  memberCount: number,
): string {
  const scope = unitName?.trim() ? unitName.trim() : 'Toàn doanh nghiệp';
  return `${scope} · ${Math.max(0, memberCount)} nhân sự`;
}
