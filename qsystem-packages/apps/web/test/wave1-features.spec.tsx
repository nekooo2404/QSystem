import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MotionProvider } from '../src/components/ui';
import { QTaskAppleToolbar } from '../src/features/task';
import { QHrmScopeHeader } from '../src/features/hrm';

describe('Wave 1 QTask & QHRM Apple HIG Views', () => {
  it('renders QTaskAppleToolbar tabs and overdue count badge', () => {
    const onTabChange = vi.fn();
    render(
      <MotionProvider>
        <QTaskAppleToolbar
          activeTab="all"
          onTabChange={onTabChange}
          totalCount={18}
          overdueCount={3}
        />
      </MotionProvider>,
    );

    expect(screen.getByText('18 công việc')).toBeInTheDocument();
    expect(screen.getByText('3 quá hạn')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Của tôi' }));
    expect(onTabChange).toHaveBeenCalledWith('mine');
  });

  it('renders QHrmScopeHeader with unit ScopeBanner, SSO badge, and 6 segments', () => {
    const onSegmentChange = vi.fn();
    render(
      <MotionProvider>
        <QHrmScopeHeader
          activeSegment="directory"
          onSegmentChange={onSegmentChange}
          unitName="Khối Kỹ thuật"
          memberCount={14}
          ssoSyncedCount={12}
        />
      </MotionProvider>,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Khối Kỹ thuật · 14 nhân sự');
    expect(screen.getByText('Đồng bộ từ SSO · 12')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Chấm công' }));
    expect(onSegmentChange).toHaveBeenCalledWith('attendance');
  });
});
