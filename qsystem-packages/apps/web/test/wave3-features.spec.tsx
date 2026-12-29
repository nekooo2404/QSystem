import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  AccountAppleHeader,
  MotionProvider,
  NotificationsAppleFilter,
  SettingAppleHeader,
} from '../src/components/ui';
import { QSupplyAppleToolbar } from '../src/features/supply';
import { QAssetAppleToolbar } from '../src/features/asset';
import { QFinanceAppleToolbar } from '../src/features/finance';

describe('Wave 3 Operations & System Apple HIG Headers', () => {
  it('renders QSupplyAppleToolbar with stock banner and switches segments', () => {
    const onChange = vi.fn();
    render(
      <MotionProvider>
        <QSupplyAppleToolbar
          activeSegment="inventory"
          onSegmentChange={onChange}
          totalSkus={85}
          lowStockCount={2}
        />
      </MotionProvider>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('85 SKU · 2 cần nhập bổ sung');
    fireEvent.click(screen.getByRole('tab', { name: 'Nhập / Xuất' }));
    expect(onChange).toHaveBeenCalledWith('movements');
  });

  it('renders QAssetAppleToolbar with maintenance badge', () => {
    const onChange = vi.fn();
    render(
      <MotionProvider>
        <QAssetAppleToolbar
          activeSegment="registry"
          onSegmentChange={onChange}
          totalAssets={42}
          maintenanceCount={3}
        />
      </MotionProvider>,
    );
    expect(screen.getByText('42 tài sản')).toBeInTheDocument();
    expect(screen.getByText('3 đang bảo trì')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Bảo trì' }));
    expect(onChange).toHaveBeenCalledWith('maintenance');
  });

  it('renders QFinanceAppleToolbar with overdue indicator', () => {
    const onChange = vi.fn();
    render(
      <MotionProvider>
        <QFinanceAppleToolbar
          activeSegment="overview"
          onSegmentChange={onChange}
          overdueInvoices={4}
        />
      </MotionProvider>,
    );
    expect(screen.getByText('4 hóa đơn quá hạn')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Hóa đơn' }));
    expect(onChange).toHaveBeenCalledWith('invoices');
  });

  it('renders Account, Setting, and Notifications Apple HIG headers cleanly', () => {
    const onAcc = vi.fn();
    const onSet = vi.fn();
    const onNotif = vi.fn();

    render(
      <MotionProvider>
        <AccountAppleHeader
          activeSegment="profile"
          onSegmentChange={onAcc}
          email="superadmin@qtsgroup.vn"
        />
        <SettingAppleHeader activeSegment="appearance" onSegmentChange={onSet} />
        <NotificationsAppleFilter
          activeFilter="all"
          onFilterChange={onNotif}
          unreadCount={6}
        />
      </MotionProvider>,
    );

    expect(screen.getByRole('status')).toHaveTextContent('superadmin@qtsgroup.vn');
    expect(screen.getByText('Bảo vệ bởi QTS SSO')).toBeInTheDocument();
    expect(screen.getByText('6 chưa đọc')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Bảo mật & SSO' }));
    expect(onAcc).toHaveBeenCalledWith('security');

    fireEvent.click(screen.getByRole('tab', { name: 'Thông báo' }));
    expect(onSet).toHaveBeenCalledWith('notifications');

    fireEvent.click(screen.getByRole('tab', { name: /Chưa đọc/i }));
    expect(onNotif).toHaveBeenCalledWith('unread');
  });
});
