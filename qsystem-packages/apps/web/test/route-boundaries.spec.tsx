import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import NotFound from '../src/app/not-found';
import RouteError from '../src/app/error';
import GlobalError from '../src/app/global-error';
import WorkspaceLoading from '../src/app/(workspace)/loading';
import { ThemeProvider } from '../src/lib/theme';

describe('App Route Boundaries', () => {
  it('renders not-found boundary with Vietnamese operator copy and navigation links', () => {
    render(
      <ThemeProvider>
        <NotFound />
      </ThemeProvider>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Không tìm thấy trang' })).toBeInTheDocument();
    expect(screen.getByText('404')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Về không gian làm việc' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'Đăng nhập' })).toHaveAttribute('href', '/login');
  });

  it('renders route error boundary with digest and triggers reset() on Thử lại', async () => {
    const user = userEvent.setup();
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const reset = vi.fn();
    const error = Object.assign(new Error('Boom'), { digest: 'ERR-42' });

    render(
      <ThemeProvider>
        <RouteError error={error} reset={reset} />
      </ThemeProvider>,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Đã xảy ra sự cố ngoài ý muốn' })).toBeInTheDocument();
    expect(screen.getByText('ERR-42')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(reset).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link', { name: 'Về trang chủ' })).toHaveAttribute('href', '/');
    consoleSpy.mockRestore();
  });

  it('renders standalone global error boundary with resilient color-scheme tokens and triggers reset() on Tải lại ứng dụng', async () => {
    const user = userEvent.setup();
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const reset = vi.fn();
    const error = Object.assign(new Error('Fatal'), { digest: 'ROOT-99' });

    const { container } = render(<GlobalError error={error} reset={reset} />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Hệ thống đang khôi phục' })).toBeInTheDocument();
    expect(screen.getByText('ROOT-99')).toBeInTheDocument();
    // React 19 hoists <style> and <meta> elements rendered in <GlobalError> into document.head.
    const renderedHtml = `${document.head.innerHTML}${container.innerHTML}`;
    expect(renderedHtml).toContain('color-scheme');
    expect(renderedHtml).toContain('light-dark(');
    expect(screen.getByRole('link', { name: 'Về trang đăng nhập' })).toHaveAttribute('href', '/login');

    await user.click(screen.getByRole('button', { name: 'Tải lại ứng dụng' }));
    expect(reset).toHaveBeenCalledTimes(1);
    consoleSpy.mockRestore();
  });

  it('renders workspace loading skeleton boundary with Astryx status role', () => {
    const { container } = render(
      <ThemeProvider>
        <WorkspaceLoading />
      </ThemeProvider>,
    );
    const statuses = screen.getAllByRole('status', { name: 'Đang tải không gian làm việc' });
    expect(statuses.length).toBeGreaterThanOrEqual(1);
    for (const status of statuses) {
      expect(status).toHaveAttribute('aria-busy', 'true');
    }
    expect(container.querySelectorAll('.astryx-skeleton')).toHaveLength(6);
  });
});
