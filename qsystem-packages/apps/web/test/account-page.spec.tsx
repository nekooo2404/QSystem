import type * as React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import AccountPage from '../src/app/(workspace)/account/page';
import { ToastRegion, dismissToast } from '../src/components/ui';
import { ThemeProvider } from '../src/lib/theme';

const { apiFetch, push, replace, setAccessToken } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  setAccessToken: vi.fn(),
}));
let searchParams = new URLSearchParams();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => searchParams,
}));
vi.mock('../src/lib/api/client', () => ({
  apiFetch,
  ApiError: class extends Error {},
  setAccessToken,
}));

function renderAccountPage(ui: React.ReactElement = <AccountPage />) {
  return render(
    <ThemeProvider>
      {ui}
      <ToastRegion position="bottom-right" />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  apiFetch.mockReset();
  push.mockReset();
  replace.mockReset();
  setAccessToken.mockReset();
  dismissToast();
  searchParams = new URLSearchParams();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.astryxTheme;
});

it('settles a failed profile request and retries only the profile', async () => {
  apiFetch
    .mockRejectedValueOnce(new Error('offline'))
    .mockRejectedValueOnce(new Error('still offline'))
    .mockResolvedValueOnce({ name: 'Nguyễn Minh Tuấn', email: 'tuan@qsystem.vn', role: 'EMPLOYEE' });
  renderAccountPage();
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
  expect(await screen.findByText('Nguyễn Minh Tuấn')).toBeInTheDocument();
  expect(apiFetch.mock.calls.map((call) => call[0])).toEqual(['/api/me', '/api/me', '/api/me']);
});

it('fails closed on password update errors without redirecting or faking success', async () => {
  apiFetch
    .mockResolvedValueOnce({ name: 'Nguyễn Minh Tuấn', email: 'tuan@qsystem.vn', role: 'EMPLOYEE' })
    .mockRejectedValueOnce(new Error('server unavailable'));
  const user = userEvent.setup();
  renderAccountPage();
  expect(await screen.findByText('Nguyễn Minh Tuấn')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));
  await user.type(screen.getByLabelText(/Mật khẩu hiện tại/, { selector: 'input' }), 'OldPass!123');
  await user.type(screen.getByLabelText(/Mật khẩu mới/, { selector: 'input' }), 'NewStrong!456');
  await user.click(screen.getByRole('button', { name: 'Cập nhật mật khẩu' }));

  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(setAccessToken).not.toHaveBeenCalled();
  expect(push).not.toHaveBeenCalledWith('/login');
});

it('syncs ?muc= query params with account navigation sections without QTask references', async () => {
  searchParams = new URLSearchParams('muc=bao-mat');
  apiFetch.mockResolvedValueOnce({ name: 'Nguyễn Minh Tuấn', email: 'tuan@qsystem.vn', role: 'EMPLOYEE' });
  const user = userEvent.setup();
  const { rerender } = renderAccountPage();

  expect(await screen.findByText('Nguyễn Minh Tuấn')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Bảo mật & đăng nhập' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('button', { name: 'Thông tin cá nhân' })).not.toHaveAttribute('aria-current');

  await user.click(screen.getByRole('button', { name: 'Thông tin cá nhân' }));
  expect(replace).toHaveBeenCalledWith('/account', { scroll: false });
  expect(screen.getByRole('button', { name: 'Thông tin cá nhân' })).toHaveAttribute('aria-current', 'page');

  searchParams = new URLSearchParams('muc=ho-so');
  rerender(
    <ThemeProvider>
      <AccountPage />
      <ToastRegion position="bottom-right" />
    </ThemeProvider>,
  );
  expect(screen.getByRole('button', { name: 'Thông tin cá nhân' })).toHaveAttribute('aria-current', 'page');
  expect(document.body.textContent ?? '').not.toContain('QTask');
});

it('switches both color mode and Astryx theme preset', async () => {
  apiFetch.mockResolvedValueOnce({ name: 'Nguyễn Minh Tuấn', email: 'tuan@qsystem.vn', role: 'EMPLOYEE' });
  const user = userEvent.setup();
  renderAccountPage();

  expect(await screen.findByText('Nguyễn Minh Tuấn')).toBeInTheDocument();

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
