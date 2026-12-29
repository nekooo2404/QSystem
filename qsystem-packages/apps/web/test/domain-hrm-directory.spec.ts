import { describe, expect, it } from 'vitest';
import {
  QHRM_SEGMENTS,
  formatUnitScopeSummary,
  getEmployeeSourceBadge,
} from '../src/domain/hrm-directory';

describe('domain/hrm-directory', () => {
  it('defines the 6 structured QHRM Apple HIG segments', () => {
    expect(QHRM_SEGMENTS.map((s) => s.id)).toEqual([
      'directory',
      'orgchart',
      'attendance',
      'leave',
      'contracts',
      'payroll',
    ]);
  });

  it('resolves neutral source badge for SSO-synced vs local QHRM employees', () => {
    expect(getEmployeeSourceBadge('SSO')).toEqual({
      label: 'Đồng bộ từ SSO',
      tone: 'info',
    });
    expect(getEmployeeSourceBadge('LOCAL')).toEqual({
      label: 'Tạo tại QHRM',
      tone: 'neutral',
    });
    expect(getEmployeeSourceBadge(undefined)).toEqual({
      label: 'Tạo tại QHRM',
      tone: 'neutral',
    });
  });

  it('formats unit scope summary cleanly for ScopeBanner', () => {
    expect(formatUnitScopeSummary(null, 42)).toBe('Toàn doanh nghiệp · 42 nhân sự');
    expect(formatUnitScopeSummary('Khối Kỹ thuật', 14)).toBe('Khối Kỹ thuật · 14 nhân sự');
  });
});
