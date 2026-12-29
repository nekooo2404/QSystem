import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MotionProvider } from '../src/components/ui';
import { QCrmAppleToolbar } from '../src/features/crm/components/QCrmAppleToolbar';
import { QSocialAppleToolbar } from '../src/features/social/components/QSocialAppleToolbar';
import { QFlowAppleToolbar } from '../src/features/flow/components/QFlowAppleToolbar';

describe('Wave 2 QCRM, QSocial & QFlow Apple HIG Toolbars', () => {
  it('renders QCrmAppleToolbar and switches segments', () => {
    const onChange = vi.fn();
    render(
      <MotionProvider>
        <QCrmAppleToolbar activeSegment="overview" onSegmentChange={onChange} openDealsCount={9} />
      </MotionProvider>,
    );
    expect(screen.getByText('9 cơ hội đang mở')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Cơ hội' }));
    expect(onChange).toHaveBeenCalledWith('deals');
  });

  it('renders QSocialAppleToolbar with unread badge', () => {
    const onChange = vi.fn();
    render(
      <MotionProvider>
        <QSocialAppleToolbar activeSegment="feed" onSegmentChange={onChange} unreadMessages={4} />
      </MotionProvider>,
    );
    expect(screen.getByText('4 tin chưa đọc')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Nhóm' }));
    expect(onChange).toHaveBeenCalledWith('groups');
  });

  it('renders QFlowAppleToolbar with pending approval badge', () => {
    const onChange = vi.fn();
    render(
      <MotionProvider>
        <QFlowAppleToolbar activeSegment="pending" onSegmentChange={onChange} pendingCount={5} />
      </MotionProvider>,
    );
    expect(screen.getByText('5 chờ duyệt')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Hoàn tất' }));
    expect(onChange).toHaveBeenCalledWith('completed');
  });
});
