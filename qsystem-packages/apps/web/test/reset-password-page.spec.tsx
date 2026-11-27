import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ResetPasswordPage from '../src/app/reset-password/page';
import {
  readVerifiedResetSession,
  saveVerifiedResetSession,
} from '../src/components/auth/password-reset-flow';
import { ThemeProvider } from '../src/lib/theme';

const mockSearchParams = new URLSearchParams();

vi.mock('next/navigation', () => ({
  useSearchParams: () => mockSearchParams,
}));

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

afterEach(() => {
  cleanup();
  mockSearchParams.delete('email');
  mockSearchParams.delete('verified');
  mockSearchParams.delete('from');
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

const renderPage = () =>
  render(
    <ThemeProvider>
      <ResetPasswordPage />
    </ThemeProvider>,
  );

const getNewPasswordInput = () =>
  screen.getByLabelText(/^Mật khẩu mới/, { selector: 'input' });

const getConfirmPasswordInput = () =>
  screen.getByLabelText(/^Xác nhận mật khẩu mới/, { selector: 'input' });

describe('/reset-password', () => {
  it('shows OTP verification warning and CTA to /forget-password when accessed without OTP verification', async () => {
    renderPage();

    expect(await screen.findByText('Chưa xác thực mã OTP')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Nhập email & nhận mã OTP' })).toHaveAttribute(
      'href',
      '/forget-password',
    );
    expect(screen.queryByLabelText(/^Mật khẩu mới/, { selector: 'input' })).toBeNull();
  });

  it('renders password fields with new-password autofill and toggles when OTP session is verified', async () => {
    const user = userEvent.setup();
    saveVerifiedResetSession('lananh@gmail.com');
    renderPage();

    const newPw = await screen.findByLabelText(/^Mật khẩu mới/, { selector: 'input' });
    const confirmPw = getConfirmPasswordInput();

    expect(screen.getByText(/Xác thực OTP thành công cho lananh@gmail\.com\./)).toBeInTheDocument();
    expect(newPw).toHaveAttribute('type', 'password');
    expect(newPw).toHaveAttribute('autocomplete', 'new-password');
    expect(newPw).toHaveAttribute('name', 'new-password');
    expect(confirmPw).toHaveAttribute('type', 'password');
    expect(confirmPw).toHaveAttribute('autocomplete', 'new-password');

    const toggleNewBtn = screen.getByRole('button', { name: 'Hiện mật khẩu mới' });
    expect(toggleNewBtn).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggleNewBtn);
    expect(newPw).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Ẩn mật khẩu mới' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    expect(screen.getByRole('link', { name: 'Quay lại nhập OTP' })).toHaveAttribute(
      'href',
      '/forget-password',
    );
  });

  it('defers blur errors until edit and routes focus to the first invalid field on submit', async () => {
    const user = userEvent.setup();
    saveVerifiedResetSession('lananh@gmail.com');
    renderPage();

    const newPw = await screen.findByLabelText(/^Mật khẩu mới/, { selector: 'input' });
    const confirmPw = getConfirmPasswordInput();

    fireEvent.blur(newPw);
    fireEvent.blur(confirmPw);
    expect(newPw).not.toHaveAttribute('aria-invalid', 'true');
    expect(confirmPw).not.toHaveAttribute('aria-invalid', 'true');

    await user.type(newPw, '12345');
    fireEvent.blur(newPw);
    expect(newPw).toHaveAttribute('aria-invalid', 'true');

    await user.click(screen.getByRole('button', { name: 'Cập nhật mật khẩu' }));
    expect(newPw).toHaveFocus();

    await user.clear(newPw);
    await user.type(newPw, 'MatKhauMoi@2026');
    expect(newPw).not.toHaveAttribute('aria-invalid', 'true');

    await user.type(confirmPw, 'KhacMatKhau@2026');
    await user.click(screen.getByRole('button', { name: 'Cập nhật mật khẩu' }));
    expect(confirmPw).toHaveFocus();
    expect(confirmPw).toHaveAttribute('aria-invalid', 'true');

    await user.clear(confirmPw);
    await user.type(confirmPw, 'MatKhauMoi@2026');
    expect(confirmPw).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('clears OTP verification session and renders login CTA after successful password update', async () => {
    const user = userEvent.setup();
    saveVerifiedResetSession('lananh@gmail.com');
    renderPage();

    await user.type(getNewPasswordInput(), 'MatKhauMoi@2026');
    await user.type(getConfirmPasswordInput(), 'MatKhauMoi@2026');
    await user.click(screen.getByRole('button', { name: 'Cập nhật mật khẩu' }));

    const titleEl = await screen.findByText('Đặt lại mật khẩu thành công');
    const status = titleEl.closest('[role="status"]');
    expect(status).toHaveTextContent('lananh@gmail.com');
    expect(readVerifiedResetSession()).toBeNull();

    const backLinks = screen.getAllByRole('link', { name: 'Quay lại đăng nhập' });
    expect(backLinks).toHaveLength(2);
    for (const link of backLinks) {
      expect(link).toHaveAttribute('href', '/login');
    }
  });

  it('returns to /setting when started with from=setting', async () => {
    const user = userEvent.setup();
    mockSearchParams.set('from', 'setting');
    saveVerifiedResetSession('tuan@qsystem.vn');
    renderPage();

    expect(await screen.findByRole('link', { name: 'Quay lại cài đặt' })).toHaveAttribute(
      'href',
      '/setting?muc=bao-mat',
    );
    expect(screen.getByRole('link', { name: 'Quay lại nhập OTP' })).toHaveAttribute(
      'href',
      '/forget-password?from=setting',
    );

    await user.type(getNewPasswordInput(), 'MatKhauMoi@2026');
    await user.type(getConfirmPasswordInput(), 'MatKhauMoi@2026');
    await user.click(screen.getByRole('button', { name: 'Cập nhật mật khẩu' }));

    await screen.findByText('Đặt lại mật khẩu thành công');
    const backLinks = screen.getAllByRole('link', { name: 'Quay lại cài đặt' });
    expect(backLinks).toHaveLength(2);
    for (const link of backLinks) {
      expect(link).toHaveAttribute('href', '/setting?muc=bao-mat');
    }
  });
});
