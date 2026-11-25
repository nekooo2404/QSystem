import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import LoginPage from '../src/app/login/page';
import { ThemeProvider } from '../src/lib/theme';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const renderPage = () =>
  render(
    <ThemeProvider>
      <LoginPage />
    </ThemeProvider>,
  );

describe('/login', () => {
  it('shows the QTS mark with Q fallback, QSystem wordmark, and sign-in heading without tables', () => {
    const { container } = renderPage();
    expect(screen.getByText('QSystem')).toBeInTheDocument();
    const mark = screen.getByRole('img', { name: 'Logo QTS' });
    const img = mark.querySelector('img') as HTMLImageElement;
    expect(img).toHaveAttribute('src', '/qts-logo.png');
    expect(img).toHaveAttribute('width', '48');
    expect(img).toHaveAttribute('height', '48');
    fireEvent.error(img);
    expect(mark).toHaveAttribute('data-fallback', 'true');
    expect(mark).toHaveTextContent('Q');

    expect(screen.getByRole('heading', { level: 1, name: 'Đăng nhập' })).toBeInTheDocument();
    expect(screen.queryByText('Chào mừng trở lại')).toBeNull();
    expect(container.querySelector('[class*="lg-"]')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    expect(container.querySelectorAll('table')).toHaveLength(0);
  });

  it('toggles the password field between hidden and visible', async () => {
    const user = userEvent.setup();
    renderPage();
    const password = screen.getByLabelText(/Mật khẩu/, { selector: 'input' });
    expect(password).toHaveAttribute('type', 'password');

    await user.click(screen.getByRole('button', { name: 'Hiện mật khẩu' }));
    expect(password).toHaveAttribute('type', 'text');

    await user.click(screen.getByRole('button', { name: 'Ẩn mật khẩu' }));
    expect(password).toHaveAttribute('type', 'password');
  });

  it('preserves autofill attributes on email and password inputs', () => {
    renderPage();
    const email = screen.getByLabelText(/Email công việc/);
    const password = screen.getByLabelText(/Mật khẩu/, { selector: 'input' });
    expect(email).toHaveAttribute('autocomplete', 'username');
    expect(email).toHaveAttribute('name', 'email');
    expect(password).toHaveAttribute('autocomplete', 'current-password');
    expect(password).toHaveAttribute('name', 'password');
  });

  it('renders the single primary action labelled Đăng nhập', () => {
    renderPage();
    const submit = screen.getByRole('button', { name: 'Đăng nhập' });
    expect(submit).toHaveAttribute('data-variant', 'primary');
    expect(screen.getAllByRole('button', { name: 'Đăng nhập' })).toHaveLength(1);
  });

  it('validates empty fields and moves focus to the first invalid field', async () => {
    const user = userEvent.setup();
    renderPage();

    const email = screen.getByLabelText(/Email công việc/);
    const password = screen.getByLabelText(/Mật khẩu/, { selector: 'input' });
    const submit = screen.getByRole('button', { name: 'Đăng nhập' });

    await user.click(submit);
    expect(email).toHaveFocus();
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(password).toHaveAttribute('aria-invalid', 'true');
    const emptyAlert = screen.getByText('Vui lòng nhập email hợp lệ và mật khẩu.').closest('[role="alert"]');
    expect(emptyAlert).toBeInTheDocument();
    expect(screen.getAllByText('Vui lòng nhập email công việc hợp lệ.').length).toBeGreaterThan(0);

    await user.type(email, 'minhtuan@qsystem.vn');
    await user.click(submit);
    expect(password).toHaveFocus();
    expect(email).not.toHaveAttribute('aria-invalid', 'true');
    expect(password).toHaveAttribute('aria-invalid', 'true');
    const passwordAlert = screen.getByText('Vui lòng nhập email hợp lệ và mật khẩu.').closest('[role="alert"]');
    expect(passwordAlert).toBeInTheDocument();
    expect(screen.getAllByText('Vui lòng nhập mật khẩu.').length).toBeGreaterThan(0);
  });

  it('shows a Vietnamese role=alert banner when /api/auth/login returns 401', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ code: 'INVALID_CREDENTIALS', message: 'Invalid credentials' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText(/Email công việc/), 'minhtuan@qsystem.vn');
    await user.type(screen.getByLabelText(/Mật khẩu/, { selector: 'input' }), 'wrong-password');
    await user.click(screen.getByRole('button', { name: 'Đăng nhập' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Email hoặc mật khẩu chưa đúng. Vui lòng kiểm tra lại.');
  });

  it('opens and closes the forgot-password Dialog cleanly while guarding backdrop drag-release', async () => {
    const user = userEvent.setup();
    renderPage();

    const forgotTrigger = screen.getByRole('button', { name: 'Quên mật khẩu?' });
    await user.click(forgotTrigger);

    const dialog = await screen.findByRole('dialog', { name: 'Khôi phục mật khẩu' });
    expect(dialog).toHaveAttribute('open');

    // Dragging from inside the dialog content onto the backdrop must NOT dismiss it.
    const emailField = within(dialog).getByLabelText('Email nhận hướng dẫn');
    fireEvent.pointerDown(emailField);
    fireEvent.pointerUp(dialog);
    fireEvent.click(dialog);
    expect(screen.getByRole('dialog', { name: 'Khôi phục mật khẩu' })).toHaveAttribute('open');

    // Clicking the header close button or footer Hủy closes the dialog cleanly.
    await user.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Khôi phục mật khẩu' })).toBeNull());

    await user.click(forgotTrigger);
    const reopenedHeaderClose = await screen.findByRole('dialog', { name: 'Khôi phục mật khẩu' });
    await user.click(within(reopenedHeaderClose).getByRole('button', { name: 'Đóng' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Khôi phục mật khẩu' })).toBeNull());

    // Pressing Escape also closes the dialog cleanly.
    await user.click(forgotTrigger);
    expect(await screen.findByRole('dialog', { name: 'Khôi phục mật khẩu' })).toHaveAttribute('open');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Khôi phục mật khẩu' })).toBeNull());

    // Direct press on the backdrop closes the dialog.
    await user.click(forgotTrigger);
    const reopened = await screen.findByRole('dialog', { name: 'Khôi phục mật khẩu' });
    fireEvent.pointerDown(reopened);
    fireEvent.pointerUp(reopened);
    fireEvent.click(reopened);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Khôi phục mật khẩu' })).toBeNull());
  });

  it('validates invalid email and confirms valid submission inside the forgot-password Dialog', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Quên mật khẩu?' }));
    const dialog = await screen.findByRole('dialog', { name: 'Khôi phục mật khẩu' });
    const forgotEmail = within(dialog).getByLabelText('Email nhận hướng dẫn');
    const submitForgot = within(dialog).getByRole('button', { name: 'Gửi yêu cầu' });

    await user.type(forgotEmail, 'not-an-email');
    await user.click(submitForgot);
    expect(forgotEmail).toHaveAttribute('aria-invalid', 'true');
    expect(forgotEmail).toHaveFocus();
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'Vui lòng nhập địa chỉ email công việc hợp lệ.',
    );

    await user.clear(forgotEmail);
    await user.type(forgotEmail, 'minhtuan@qsystem.vn');
    await user.click(submitForgot);
    expect(forgotEmail).not.toHaveAttribute('aria-invalid', 'true');
    const confirmStatus = within(dialog)
      .getByText(/Yêu cầu khôi phục mật khẩu đã được ghi nhận\./)
      .closest('[role="status"]');
    expect(confirmStatus).toBeInTheDocument();
  });
});
