import type * as React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import AccountPage from '../src/app/(workspace)/account/page';
import { ToastRegion, dismissToast } from '../src/components/ui';
import { ThemeProvider } from '../src/lib/theme';

const { apiFetch, push, setAccessToken } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  push: vi.fn(),
  setAccessToken: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams(),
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
  invalidateApiCache: vi.fn(),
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
  setAccessToken.mockReset();
  dismissToast();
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
  expect(apiFetch.mock.calls.map((call) => call[0]).filter((url) => url === '/api/me')).toEqual([
    '/api/me',
    '/api/me',
    '/api/me',
  ]);
});

it('focuses /account on profile info without duplicate sidebars or setting sections', async () => {
  apiFetch.mockResolvedValueOnce({
    name: 'Nguyễn Minh Tuấn',
    email: 'tuan@qsystem.vn',
    role: 'EMPLOYEE',
  });
  renderAccountPage();
  expect(await screen.findByText('Nguyễn Minh Tuấn')).toBeInTheDocument();
  expect(screen.getByText('tuan@qsystem.vn')).toBeInTheDocument();

  // No duplicate inner sidebar; appearance and security moved to /setting
  expect(screen.queryByRole('navigation', { name: 'Điều hướng tài khoản' })).toBeNull();
  expect(screen.queryByRole('complementary', { name: 'Hồ sơ cá nhân' })).toBeNull();

  expect(screen.getByRole('heading', { level: 1, name: 'Thông tin cá nhân' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { level: 2, name: 'Giao diện hiển thị' })).toBeNull();
  expect(screen.queryByRole('heading', { level: 2, name: 'Bảo mật & đăng nhập' })).toBeNull();
  expect(document.body.textContent ?? '').not.toContain('QTask');
});

it('uploads and removes the user avatar via PATCH /api/me/avatar and rejects unsupported file types', async () => {
  const sampleDataUrl =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7Z0K0AAAAASUVORK5CYII=';
  apiFetch
    .mockResolvedValueOnce({ name: 'Nguyễn Minh Tuấn', email: 'tuan@qsystem.vn', role: 'EMPLOYEE', avatarUrl: null })
    .mockResolvedValueOnce({ avatarUrl: sampleDataUrl })
    .mockResolvedValueOnce({ avatarUrl: null });

  const user = userEvent.setup({ applyAccept: false });
  renderAccountPage();
  expect(await screen.findByText('Nguyễn Minh Tuấn')).toBeInTheDocument();

  const fileInput = screen.getByLabelText('Chọn ảnh đại diện') as HTMLInputElement;
  const badSvg = new File(['<svg />'], 'bad.svg', { type: 'image/svg+xml' });
  await user.upload(fileInput, badSvg);
  const alerts = await screen.findAllByRole('alert');
  expect(alerts.some((el) => /PNG, JPG, WebP hoặc GIF/.test(el.textContent ?? ''))).toBe(true);

  const goodPng = new File([Uint8Array.from([137, 80, 78, 71])], 'avatar.png', { type: 'image/png' });
  await user.upload(fileInput, goodPng);

  expect(await screen.findByRole('button', { name: 'Đổi ảnh đại diện' })).toBeInTheDocument();
  expect(apiFetch).toHaveBeenCalledWith(
    '/api/me/avatar',
    expect.objectContaining({
      method: 'PATCH',
    }),
  );

  await user.click(screen.getByRole('button', { name: 'Gỡ ảnh' }));
  expect(await screen.findByRole('button', { name: 'Tải ảnh đại diện' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Gỡ ảnh' })).toBeNull();
});

it('displays real departmentName and persists profile name edits via PATCH /api/me', async () => {
  apiFetch
    .mockResolvedValueOnce({
      id: 'u-1',
      name: 'Nguyễn Minh Tuấn',
      email: 'tuan@qsystem.vn',
      role: 'EMPLOYEE',
      departmentId: 'dept-eng',
      departmentName: 'Phòng Kỹ thuật',
      managedDepartmentIds: [],
      avatarUrl: null,
    })
    .mockResolvedValueOnce({ name: 'Nguyễn Minh Hùng' });

  const user = userEvent.setup();
  renderAccountPage();
  expect(await screen.findByText('Nguyễn Minh Tuấn')).toBeInTheDocument();
  expect(screen.getByLabelText('Phòng ban')).toHaveValue('Phòng Kỹ thuật');
  expect(document.body.textContent ?? '').not.toContain('Ban Giám đốc');

  await user.click(screen.getByRole('button', { name: 'Chỉnh sửa' }));
  const nameInput = screen.getByLabelText('Họ và tên');
  await user.clear(nameInput);
  await user.type(nameInput, 'Nguyễn Minh Hùng');
  await user.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));

  expect(await screen.findByText('Nguyễn Minh Hùng')).toBeInTheDocument();
  expect(apiFetch).toHaveBeenCalledWith(
    '/api/me',
    expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({ name: 'Nguyễn Minh Hùng' }),
    }),
  );
});

it('shows Tải lại trạng thái in PersonalDataPrivacyCard when privacy status fetch fails and recovers on click', async () => {
  apiFetch
    .mockResolvedValueOnce({ name: 'Nguyễn Minh Tuấn', email: 'tuan@qsystem.vn', role: 'EMPLOYEE' })
    .mockRejectedValueOnce(new Error('network'))
    .mockResolvedValueOnce({
      userId: 'u-1',
      status: 'ACTIVE',
      deletionScheduledFor: null,
      deletionReason: null,
      daysRemaining: null,
      legalHold: false,
      legalHoldReason: null,
      retentionPolicy: { trashedPostsDays: 30, mediaPurgeMaxDays: 90, accountDeletionGraceDays: 30 },
    });

  const user = userEvent.setup();
  renderAccountPage();
  const reloadBtn = await screen.findByRole('button', { name: 'Tải lại trạng thái' });
  await user.click(reloadBtn);
  expect(await screen.findByRole('button', { name: /Gửi yêu cầu xóa tài khoản/ })).toBeInTheDocument();
});
