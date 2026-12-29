import type * as React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import SettingPage from '../src/app/(workspace)/setting/page';
import { ToastRegion, dismissToast } from '../src/components/ui';
import { ThemeProvider } from '../src/lib/theme';

const { apiFetch } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
}));
let searchParams = new URLSearchParams();

vi.mock('next/navigation', () => ({
  useSearchParams: () => searchParams,
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('../src/lib/api/client', () => ({
  apiFetch,
  ApiError: class extends Error {},
  getAccessToken: () => null,
}));

const NOTIFICATION_ROWS = [
  {
    id: 'n-1',
    channel: 'EMAIL',
    recipient: 'tuan@qsystem.vn',
    recipientId: 'u-1',
    payload: { title: 'Bạn có việc mới' },
    status: 'PENDING',
    attempts: 0,
    createdAt: '2026-11-26T10:00:00.000Z',
  },
];

function renderSettingPage() {
  return render(
    <ThemeProvider>
      <SettingPage />
      <ToastRegion position="bottom-right" />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (input: string) => {
    if (input === '/api/me') {
      return { name: 'Nguyễn Minh Tuấn', email: 'tuan@qsystem.vn', role: 'EMPLOYEE' };
    }
    if (input === '/api/notifications') {
      return NOTIFICATION_ROWS;
    }
    return { ok: true };
  });
  dismissToast();
  searchParams = new URLSearchParams();
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.astryxTheme;
});

it('defaults /setting directly to Giao diện hiển thị without profile fields', () => {
  renderSettingPage();

  expect(screen.getByRole('heading', { level: 1, name: 'Giao diện hiển thị' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 2, name: 'Chế độ màu' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 2, name: 'Chủ đề Astryx' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { level: 2, name: 'Bảo mật & đăng nhập' })).toBeNull();
  expect(screen.queryByRole('heading', { level: 2, name: 'Thông báo' })).toBeNull();
  expect(screen.queryByRole('heading', { level: 1, name: 'Thông tin cá nhân' })).toBeNull();
});

it('renders Bảo mật & đăng nhập and full Thông báo sections via ?muc=', async () => {
  searchParams = new URLSearchParams('muc=bao-mat');
  const { rerender } = renderSettingPage();

  expect(screen.getByRole('heading', { level: 2, name: 'Bảo mật & đăng nhập' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { level: 2, name: 'Giao diện hiển thị' })).toBeNull();
  await waitFor(() => {
    expect(screen.getByRole('link', { name: 'Đổi mật khẩu' })).toHaveAttribute(
      'href',
      '/forget-password?email=tuan%40qsystem.vn&from=setting',
    );
  });
  expect(document.body.textContent ?? '').not.toContain('30 ngày trước');

  searchParams = new URLSearchParams('muc=thong-bao');
  rerender(
    <ThemeProvider>
      <SettingPage />
      <ToastRegion position="bottom-right" />
    </ThemeProvider>,
  );
  expect(screen.getByRole('heading', { level: 2, name: 'Thông báo' })).toBeInTheDocument();
  expect(await screen.findByText('Bạn có việc mới')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 3, name: 'Quản lý thông báo' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 3, name: 'Cần chú ý' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Công việc quá hạn' })).toHaveAttribute('href', '/?view=overdue');
  expect(screen.queryByRole('heading', { level: 2, name: 'Bảo mật & đăng nhập' })).toBeNull();
});

it('switches color mode and Astryx theme preset from /setting', async () => {
  const user = userEvent.setup();
  renderSettingPage();

  const colorGroup = screen.getByRole('radiogroup', { name: 'Chế độ màu' });
  await user.click(within(colorGroup).getByRole('radio', { name: 'Sáng' }));
  expect(document.documentElement.dataset.theme).toBe('light');
  expect(window.localStorage.getItem('qsystem-theme')).toBe('light');

  await user.click(within(colorGroup).getByRole('radio', { name: 'Theo hệ thống' }));
  expect(window.localStorage.getItem('qsystem-theme')).toBe('system');

  const presetGroup = screen.getByRole('radiogroup', { name: 'Chủ đề Astryx' });
  await user.click(within(presetGroup).getByRole('radio', { name: /Stone/ }));
  expect(document.documentElement.dataset.astryxTheme).toBe('stone');
  expect(window.localStorage.getItem('qsystem-theme-preset')).toBe('stone');

  await user.click(within(presetGroup).getByRole('radio', { name: /Neutral/ }));
  expect(document.documentElement.dataset.astryxTheme).toBe('neutral');
  expect(window.localStorage.getItem('qsystem-theme-preset')).toBe('neutral');
});

it('persists module notification channel switches to localStorage from /setting?muc=thong-bao', async () => {
  searchParams = new URLSearchParams('muc=thong-bao');
  const user = userEvent.setup();
  renderSettingPage();

  const qtaskSwitch = screen.getByRole('switch', { name: 'QTask · Công việc' });
  expect(qtaskSwitch).toBeChecked();
  await user.click(qtaskSwitch);
  expect(qtaskSwitch).not.toBeChecked();
  expect(window.localStorage.getItem('qsystem:notifications:prefs:v1')).toBe('[false,true,true,true]');
});
