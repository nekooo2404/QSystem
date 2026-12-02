import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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

    expect(screen.getByRole('heading', { level: 1, name: 'Chào mừng trở lại' })).toBeInTheDocument();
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

  it('renders the single primary action labelled Đăng nhập without unconfigured SSO traps', () => {
    renderPage();
    const submit = screen.getByRole('button', { name: 'Đăng nhập' });
    expect(submit).toHaveAttribute('data-variant', 'primary');
    expect(screen.getAllByRole('button', { name: 'Đăng nhập' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Google Workspace' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Microsoft 365' })).toBeNull();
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

  it('links Quên mật khẩu? directly to /forget-password and carries any typed email', async () => {
    const user = userEvent.setup();
    renderPage();

    const forgotLink = screen.getByRole('link', { name: 'Quên mật khẩu?' });
    expect(forgotLink).toHaveAttribute('href', '/forget-password');

    await user.type(screen.getByLabelText(/Email công việc/), 'minhtuan@gmail.com');
    expect(screen.getByRole('link', { name: 'Quên mật khẩu?' })).toHaveAttribute(
      'href',
      '/forget-password?email=minhtuan%40gmail.com',
    );
  });
});
