import * as React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../src/lib/theme';
import {
  ConfirmDialog,
  DetailDrawer,
  KpiCard,
  KpiGrid,
  PageHeader,
  PageState,
  ToastRegion,
  dismissToast,
  toast,
} from '../src/components/ui';

function renderWithTheme(ui: React.ReactElement) {
  return render(<ThemeProvider>{ui}</ThemeProvider>);
}

afterEach(() => {
  dismissToast();
  window.innerWidth = 1024;
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-astryx-theme');
});

describe('ToastRegion & imperative toast bridge', () => {
  it('displays an accessible toast notification and supports dismissToast and button dismissal', async () => {
    const user = userEvent.setup();
    renderWithTheme(<ToastRegion position="bottom-right" />);

    let id = 0;
    act(() => {
      id = toast.success('Đã lưu thay đổi');
    });

    const region = screen.getByRole('region', { name: 'Thông báo' });
    expect(within(region).getByRole('status', { name: 'Đã lưu thay đổi' })).toHaveTextContent(
      'Đã lưu thay đổi',
    );

    act(() => {
      dismissToast(id);
    });
    expect(within(region).queryByText('Đã lưu thay đổi')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Thông báo' })).toBeNull();

    act(() => {
      toast.error('Không thể kết nối máy chủ');
    });
    const activeRegion = screen.getByRole('region', { name: 'Thông báo' });
    const alert = within(activeRegion).getByRole('alert');
    expect(alert).toHaveTextContent('Không thể kết nối máy chủ');

    await user.click(within(alert).getByRole('button', { name: 'Bỏ qua thông báo' }));
    expect(within(activeRegion).queryByText('Không thể kết nối máy chủ')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Thông báo' })).toBeNull();
  });

  it('promotes toasts into open ConfirmDialog and mobile DetailDrawer modal outlets without becoming inert', async () => {
    const user = userEvent.setup();
    window.innerWidth = 900;

    const { unmount } = renderWithTheme(
      <>
        <ConfirmDialog
          open={true}
          onOpenChange={vi.fn()}
          title="Xác nhận xóa?"
          description="Thao tác sẽ xóa mục đã chọn."
          confirmLabel="Xóa"
          onConfirm={vi.fn()}
        />
        <ToastRegion position="bottom-right" />
      </>,
    );

    const dialog = screen.getByRole('alertdialog');
    act(() => {
      toast.error('Lỗi máy chủ khi xóa');
    });

    const region = within(dialog).getByRole('region', { name: 'Thông báo' });
    expect(dialog.contains(region)).toBe(true);
    const alert = within(region).getByRole('alert');
    expect(alert).toHaveTextContent('Lỗi máy chủ khi xóa');

    await user.click(within(alert).getByRole('button', { name: 'Bỏ qua thông báo' }));
    expect(within(dialog).queryByText('Lỗi máy chủ khi xóa')).toBeNull();
    expect(within(dialog).queryByRole('region', { name: 'Thông báo' })).toBeNull();
    unmount();

    // Also verify when mobile DetailDrawer (< 1280px) is the open modal dialog.
    renderWithTheme(
      <>
        <DetailDrawer open={true} onOpenChange={vi.fn()} title="Chi tiết trên di động">
          <p>Nội dung di động</p>
        </DetailDrawer>
        <ToastRegion position="bottom-right" />
      </>,
    );
    const mobileDrawer = screen.getByRole('dialog', { name: 'Chi tiết trên di động' });
    let toastId = 0;
    act(() => {
      toastId = toast.success('Đã cập nhật trên di động');
    });
    const drawerRegion = within(mobileDrawer).getByRole('region', { name: 'Thông báo' });
    expect(mobileDrawer.contains(drawerRegion)).toBe(true);
    expect(
      within(drawerRegion).getByRole('status', { name: 'Đã cập nhật trên di động' }),
    ).toBeInTheDocument();

    act(() => {
      dismissToast(toastId);
    });
    expect(within(mobileDrawer).queryByText('Đã cập nhật trên di động')).toBeNull();
    expect(within(mobileDrawer).queryByRole('region', { name: 'Thông báo' })).toBeNull();
  });
});

describe('PageState', () => {
  it('renders loading skeletons, error alert with retry, empty state, and ready children', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const emptyAction = <button type="button">Tạo mới</button>;

    const { rerender } = renderWithTheme(<PageState state="loading" rows={4} />);
    const status = screen.getByRole('status', { name: 'Đang tải dữ liệu' });
    expect(status).toHaveAttribute('aria-busy', 'true');
    expect(status.querySelectorAll('.astryx-skeleton')).toHaveLength(4);

    rerender(
      <ThemeProvider>
        <PageState
          state="error"
          errorTitle="Không tải được danh sách"
          errorDescription="Máy chủ đang bận."
          onRetry={onRetry}
        />
      </ThemeProvider>,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Không tải được danh sách');
    expect(alert).toHaveTextContent('Máy chủ đang bận.');
    await user.click(within(alert).getByRole('button', { name: 'Thử lại' }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(
      <ThemeProvider>
        <PageState
          state="empty"
          emptyTitle="Chưa có công việc"
          emptyDescription="Hãy tạo công việc đầu tiên."
          emptyAction={emptyAction}
        />
      </ThemeProvider>,
    );
    expect(screen.getByText('Chưa có công việc')).toBeInTheDocument();
    expect(screen.getByText('Hãy tạo công việc đầu tiên.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tạo mới' })).toBeInTheDocument();

    rerender(
      <ThemeProvider>
        <PageState state="ready">
          <div>Nội dung sẵn sàng</div>
        </PageState>
      </ThemeProvider>,
    );
    expect(screen.getByText('Nội dung sẵn sàng')).toBeInTheDocument();
  });
});

describe('PageHeader and KpiGrid', () => {
  it('renders PageHeader with breadcrumbs, title, subtitle, badge, and actions', () => {
    renderWithTheme(
      <PageHeader
        title="Quản lý công việc"
        subtitle="Theo dõi tiến độ toàn phòng ban"
        badge={{ label: 'Đang hoạt động', variant: 'success' }}
        breadcrumbs={[
          { label: 'Trang chủ', href: '/' },
          { label: 'Công việc' },
        ]}
        actions={<button type="button">Giao việc</button>}
      />,
    );

    expect(screen.getByRole('navigation', { name: 'Đường dẫn' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Quản lý công việc' })).toBeInTheDocument();
    expect(screen.getByText('Theo dõi tiến độ toàn phòng ban')).toBeInTheDocument();
    expect(screen.getByText('Đang hoạt động')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Giao việc' })).toBeInTheDocument();
    expect(screen.queryAllByRole('banner')).toHaveLength(0);
    expect(screen.queryAllByRole('contentinfo')).toHaveLength(0);
  });

  it('renders KpiGrid and KpiCard items inside a named region', () => {
    renderWithTheme(
      <KpiGrid
        ariaLabel="Chỉ số hiệu suất"
        items={[
          { label: 'Tổng công việc', value: 42, note: 'Tuần này', delta: '+12%', tone: 'accent' },
          { label: 'Hoàn thành', value: '95%', tone: 'success' },
        ]}
      />,
    );

    const region = screen.getByRole('region', { name: 'Chỉ số hiệu suất' });
    expect(region).toHaveTextContent('Tổng công việc');
    expect(region).toHaveTextContent('42');
    expect(region).toHaveTextContent('+12%');
    expect(region).toHaveTextContent('Hoàn thành');
    expect(region).toHaveTextContent('95%');

    renderWithTheme(<KpiCard label="Quá hạn" value={3} tone="error" />);
    expect(screen.getByText('Quá hạn')).toBeInTheDocument();
  });
});

describe('ConfirmDialog', () => {
  it('renders Vietnamese cancel and confirm controls and triggers callbacks', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    const onConfirm = vi.fn();

    renderWithTheme(
      <ConfirmDialog
        open={true}
        onOpenChange={onOpenChange}
        title="Xóa công việc?"
        description="Thao tác này không thể hoàn tác."
        confirmLabel="Xóa công việc"
        onConfirm={onConfirm}
      />,
    );

    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('Xóa công việc?');
    expect(dialog).toHaveTextContent('Thao tác này không thể hoàn tác.');

    await user.click(within(dialog).getByRole('button', { name: 'Xóa công việc' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);

    await user.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('DetailDrawer', () => {
  it('renders non-modal inline region at >= 1280px and modal dialog below 1280px closing on Escape', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();

    window.innerWidth = 1440;
    const { rerender } = renderWithTheme(
      <DetailDrawer
        open={true}
        onOpenChange={onOpenChange}
        title="Chi tiết hồ sơ"
        subtitle="Phòng Kỹ thuật"
        headerActions={<button type="button">Chỉnh sửa</button>}
        footer={<button type="button">Lưu</button>}
      >
        <p>Nội dung chi tiết</p>
      </DetailDrawer>,
    );

    const region = screen.getByRole('region', { name: 'Chi tiết hồ sơ' });
    expect(region).toHaveTextContent('Phòng Kỹ thuật');
    expect(region).toHaveTextContent('Nội dung chi tiết');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryAllByRole('banner')).toHaveLength(0);
    expect(screen.queryAllByRole('contentinfo')).toHaveLength(0);

    act(() => {
      window.innerWidth = 900;
      fireEvent(window, new Event('resize'));
    });

    rerender(
      <ThemeProvider>
        <DetailDrawer
          open={true}
          onOpenChange={onOpenChange}
          title="Chi tiết hồ sơ"
          subtitle="Phòng Kỹ thuật"
          headerActions={<button type="button">Chỉnh sửa</button>}
          footer={<button type="button">Lưu</button>}
        >
          <p>Nội dung chi tiết</p>
        </DetailDrawer>
      </ThemeProvider>,
    );

    const dialog = screen.getByRole('dialog', { name: 'Chi tiết hồ sơ' });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Nội dung chi tiết');

    await user.keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('hydrates cleanly on mobile viewports (< 1280px) without SSR mismatch errors', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const container = document.createElement('div');
    document.body.appendChild(container);

    const ui = (
      <ThemeProvider>
        <DetailDrawer
          open={true}
          onOpenChange={vi.fn()}
          title="Chi tiết SSR"
          footer={<button type="button">Đóng</button>}
        >
          <p>Nội dung SSR</p>
        </DetailDrawer>
      </ThemeProvider>
    );

    const ssrHtml = renderToString(ui);
    container.innerHTML = ssrHtml;
    window.innerWidth = 900;

    let root: ReturnType<typeof hydrateRoot> | null = null;
    try {
      await act(async () => {
        root = hydrateRoot(container, ui);
      });

      expect(consoleErrorSpy).not.toHaveBeenCalled();
      expect(within(container).getByRole('dialog', { name: 'Chi tiết SSR' })).toBeInTheDocument();
      expect(within(container).queryByRole('region', { name: 'Chi tiết SSR' })).toBeNull();
    } finally {
      act(() => {
        root?.unmount();
      });
      container.remove();
      consoleErrorSpy.mockRestore();
    }
  });
});