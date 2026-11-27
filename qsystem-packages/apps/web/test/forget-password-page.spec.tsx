import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ForgetPasswordPage from '../src/app/forget-password/page';
import { readVerifiedResetSession } from '../src/components/auth/password-reset-flow';
import { ThemeProvider } from '../src/lib/theme';

const mockSearchParams = new URLSearchParams();
const mockPush = vi.fn();

vi.mock('next/navigation', () => ({
  useSearchParams: () => mockSearchParams,
  useRouter: () => ({ push: mockPush }),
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
  mockSearchParams.delete('from');
  mockPush.mockReset();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

const renderPage = () =>
  render(
    <ThemeProvider>
      <ForgetPasswordPage />
    </ThemeProvider>,
  );

describe('/forget-password OTP workflow', () => {
  it('renders email input with Gửi mã OTP button and login back link', () => {
    renderPage();

    expect(screen.getByText('QSystem')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Quên mật khẩu' })).toBeInTheDocument();

    const email = screen.getByLabelText(/Gmail \/ Email công việc/);
    expect(email).toHaveAttribute('type', 'email');
    expect(email).toHaveAttribute('autocomplete', 'email');
    expect(email).toHaveAttribute('name', 'email');
    expect(email).not.toHaveAttribute('aria-invalid', 'true');

    expect(screen.getByRole('button', { name: 'Gửi mã OTP' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Quay lại đăng nhập' })).toHaveAttribute('href', '/login');
  });

  it('defers email blur error until edit, focuses input on invalid submit, and clears once valid', async () => {
    const user = userEvent.setup();
    renderPage();

    const email = screen.getByLabelText(/Gmail \/ Email công việc/);
    fireEvent.blur(email);
    expect(email).not.toHaveAttribute('aria-invalid', 'true');

    await user.type(email, 'not-an-email');
    fireEvent.blur(email);
    expect(email).toHaveAttribute('aria-invalid', 'true');

    await user.clear(email);
    await user.click(screen.getByRole('button', { name: 'Gửi mã OTP' }));
    expect(email).toHaveFocus();
    expect(email).toHaveAttribute('aria-invalid', 'true');

    await user.type(email, 'khoi.nguyen@gmail.com');
    expect(email).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('opens confirm dialog on Gửi mã OTP, transitions to OTP entry on confirm, verifies OTP, and navigates to /reset-password', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(/Gmail \/ Email công việc/), 'khoi.nguyen@gmail.com');
    await user.click(screen.getByRole('button', { name: 'Gửi mã OTP' }));

    const dialog = await screen.findByRole('dialog', { name: 'Xác nhận gửi mã OTP' });
    expect(dialog).toHaveAttribute('open');
    expect(dialog).toHaveTextContent('khoi.nguyen@gmail.com');

    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận gửi mã OTP' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Xác nhận gửi mã OTP' })).toBeNull(),
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Nhập mã OTP' })).toBeInTheDocument();
    const statusTitle = await screen.findByText('Đã gửi mã OTP tới khoi.nguyen@gmail.com');
    const statusBanner = statusTitle.closest('[role="status"]');
    expect(statusBanner).toBeInTheDocument();
    expect(statusBanner).not.toHaveTextContent('Môi trường thử nghiệm');

    const otpInput = screen.getByLabelText(/Mã OTP/);
    expect(otpInput).toHaveAttribute('type', 'text');
    expect(otpInput).toHaveAttribute('inputmode', 'numeric');
    expect(otpInput).toHaveAttribute('autocomplete', 'one-time-code');

    // Reject incomplete OTP and focus field
    await user.type(otpInput, '123');
    await user.click(screen.getByRole('button', { name: 'Xác nhận mã OTP' }));
    expect(otpInput).toHaveAttribute('aria-invalid', 'true');
    expect(otpInput).toHaveFocus();
    expect(mockPush).not.toHaveBeenCalled();

    // Accept valid 6-digit OTP and navigate to /reset-password
    await user.clear(otpInput);
    await user.type(otpInput, '482910');
    await user.click(screen.getByRole('button', { name: 'Xác nhận mã OTP' }));

    expect(readVerifiedResetSession()?.email).toBe('khoi.nguyen@gmail.com');
    expect(mockPush).toHaveBeenCalledWith(
      '/reset-password?email=khoi.nguyen%40gmail.com&verified=1',
    );
  });

  it('allows changing email from OTP step back to email form and pre-fills ?email param', async () => {
    const user = userEvent.setup();
    mockSearchParams.set('email', 'lananh@gmail.com');
    renderPage();

    expect(screen.getByLabelText(/Gmail \/ Email công việc/)).toHaveValue('lananh@gmail.com');
    await user.click(screen.getByRole('button', { name: 'Gửi mã OTP' }));

    const dialog = await screen.findByRole('dialog', { name: 'Xác nhận gửi mã OTP' });
    await user.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Xác nhận gửi mã OTP' })).toBeNull(),
    );
    expect(screen.getByLabelText(/Gmail \/ Email công việc/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Gửi mã OTP' }));
    const confirmDialog = await screen.findByRole('dialog', { name: 'Xác nhận gửi mã OTP' });
    await user.click(within(confirmDialog).getByRole('button', { name: 'Xác nhận gửi mã OTP' }));

    await user.click(screen.getByRole('button', { name: 'Đổi địa chỉ email khác' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Quên mật khẩu' })).toBeInTheDocument();
  });

  it('preserves from=setting context for back navigation and /reset-password handoff', async () => {
    const user = userEvent.setup();
    mockSearchParams.set('email', 'tuan@qsystem.vn');
    mockSearchParams.set('from', 'setting');
    renderPage();

    expect(screen.getByRole('link', { name: 'Quay lại cài đặt' })).toHaveAttribute(
      'href',
      '/setting?muc=bao-mat',
    );

    await user.click(screen.getByRole('button', { name: 'Gửi mã OTP' }));
    const confirmDialog = await screen.findByRole('dialog', { name: 'Xác nhận gửi mã OTP' });
    await user.click(within(confirmDialog).getByRole('button', { name: 'Xác nhận gửi mã OTP' }));

    await screen.findByText('Đã gửi mã OTP tới tuan@qsystem.vn');
    await user.type(screen.getByLabelText(/Mã OTP/), '482910');
    await user.click(screen.getByRole('button', { name: 'Xác nhận mã OTP' }));

    expect(mockPush).toHaveBeenCalledWith(
      '/reset-password?email=tuan%40qsystem.vn&verified=1&from=setting',
    );
  });
});
