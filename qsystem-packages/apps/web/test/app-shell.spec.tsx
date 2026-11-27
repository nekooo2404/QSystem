import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeResponse } from '@qsystem/contracts';
import { AppWorkspaceShell, type AppWorkspaceShellProps } from '../src/components/shell/AppWorkspaceShell';
import { LAUNCHER_FAVORITES_KEY } from '../src/components/shell/AppLauncher';
import { ToastRegion, dismissToast } from '../src/components/ui';
import { cachedApiFetch, getCachedEntry } from '../src/lib/api/cache';
import { getAccessToken, setAccessToken } from '../src/lib/api/client';
import { ThemeProvider } from '../src/lib/theme';

const push = vi.fn();
// The real router changes the pathname on push; the mock does the same so the
// shell keeps deriving the active module from the URL alone.
let pathname = '/';
let search = '';

vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(search),
  useRouter: () => ({
    push: (href: string) => {
      push(href);
      const [nextPath, nextQuery = ''] = href.split('?');
      pathname = nextPath;
      search = nextQuery;
    },
    prefetch: () => {},
  }),
}));

const originalMatchMedia = window.matchMedia;

function installResponsiveMatchMedia() {
  const listeners = new Map<string, Set<(event: MediaQueryListEvent) => void>>();

  const evaluate = (query: string) => {
    const ltMatch = query.match(/width\s*<\s*(\d+)px/);
    if (ltMatch) {
      return window.innerWidth < Number(ltMatch[1]);
    }
    const maxMatch = query.match(/max-width:\s*(\d+)px/);
    if (maxMatch) {
      return window.innerWidth <= Number(maxMatch[1]);
    }
    return false;
  };

  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string): MediaQueryList => {
      let queryListeners = listeners.get(query);
      if (!queryListeners) {
        queryListeners = new Set();
        listeners.set(query, queryListeners);
      }
      return {
        get matches() {
          return evaluate(query);
        },
        media: query,
        onchange: null,
        addListener(cb: (event: MediaQueryListEvent) => void) {
          queryListeners?.add(cb);
        },
        removeListener(cb: (event: MediaQueryListEvent) => void) {
          queryListeners?.delete(cb);
        },
        addEventListener(_type: string, cb: EventListenerOrEventListenerObject) {
          if (typeof cb === 'function') {
            queryListeners?.add(cb as (event: MediaQueryListEvent) => void);
          }
        },
        removeEventListener(_type: string, cb: EventListenerOrEventListenerObject) {
          if (typeof cb === 'function') {
            queryListeners?.delete(cb as (event: MediaQueryListEvent) => void);
          }
        },
        dispatchEvent() {
          return false;
        },
      };
    },
  });

  return {
    resizeTo(width: number) {
      window.innerWidth = width;
      fireEvent(window, new Event('resize'));
      for (const [query, cbs] of listeners.entries()) {
        const event = { matches: evaluate(query), media: query } as MediaQueryListEvent;
        for (const cb of cbs) {
          cb(event);
        }
      }
    },
  };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const renderShell = (props?: Partial<AppWorkspaceShellProps>) => render(shell(props));

beforeEach(() => {
  push.mockReset();
  pathname = '/';
  search = '';
  window.innerWidth = 1024;
  window.localStorage.clear();
  dismissToast();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/notifications') {
        return json(200, [
          {
            id: 'n-1',
            channel: 'EMAIL',
            recipient: 'minhtuan@qsystem.vn',
            recipientId: 'u-1',
            payload: { title: 'Bạn có việc mới', body: 'CV-1004 · Kiểm tra quyền hệ thống' },
            status: 'SENT',
            attempts: 1,
            createdAt: new Date(Date.now() + 60_000).toISOString(),
          },
        ]);
      }
      if (url === '/api/notifications/n-1/read' && init?.method === 'PATCH') {
        return json(200, { id: 'n-1', readAt: new Date().toISOString() });
      }
      if (url === '/api/notifications/read-all' && init?.method === 'POST') {
        return json(200, { ok: true, count: 1, readAt: new Date().toISOString() });
      }
      return json(200, { ok: true });
    }),
  );
});

const shell = (props?: Partial<AppWorkspaceShellProps>) => (
  <ThemeProvider>
    <AppWorkspaceShell {...props}>
      <p>Nội dung công việc</p>
    </AppWorkspaceShell>
  </ThemeProvider>
);

const makeMe = (role: MeResponse['role']): MeResponse => ({
  id: `u-${role.toLowerCase()}`,
  name: 'Nguyễn Minh Tuấn',
  email: 'tuan@qsystem.vn',
  role,
  departmentId: null,
  managedDepartmentIds: [],
});

async function switchTo(moduleName: string, rerender: (ui: React.ReactElement) => void) {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Mở App Launcher' }));
  const launcher = screen.getByRole('dialog', { name: 'App Launcher' });
  const link = within(launcher).getByRole('link', { name: new RegExp(`^${moduleName}\\b`) });
  await user.click(link);
  const [nextPath, nextQuery = ''] = (link.getAttribute('href') ?? '/').split('?');
  pathname = nextPath;
  search = nextQuery;
  rerender(shell());
}

describe('AppWorkspaceShell', () => {
  it('opens on QTask with its own navigation items and skip-link target', () => {
    const { container } = renderShell();
    expect(screen.getByTestId('skip-to-content')).toBeInTheDocument();
    expect(container.querySelector('#qs-main-content')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tất cả công việc' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Công việc của tôi/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Dự án' })).toBeInTheDocument();
    expect(screen.getByText('Nội dung công việc')).toBeInTheDocument();
  });

  it('keeps Thông báo and Tài khoản anchored in the top bar without a theme toggle', () => {
    renderShell();
    const topbar = screen.getByRole('banner');
    expect(within(topbar).queryByRole('button', { name: /giao diện|theme|sáng\/tối/i })).toBeNull();
    expect(within(topbar).getByRole('button', { name: /Thông báo/ })).toBeInTheDocument();
    expect(within(topbar).getByRole('button', { name: 'Tài khoản' })).toBeInTheDocument();
  });

  it('swaps the contextual sidebar to QHRM and leaves the top bar controls in place', async () => {
    const { rerender } = renderShell();
    await switchTo('QHRM', rerender);

    expect(screen.getByRole('link', { name: 'Danh bạ nhân sự' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Phòng ban' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Chấm công' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Tất cả công việc' })).toBeNull();

    const topbar = screen.getByRole('banner');
    expect(within(topbar).queryByRole('button', { name: /giao diện|theme|sáng\/tối/i })).toBeNull();
    expect(within(topbar).getByRole('button', { name: /Thông báo/ })).toBeInTheDocument();
    expect(within(topbar).getByRole('button', { name: 'Tài khoản' })).toBeInTheDocument();
  });

  it('shows the account menu with a Vietnamese role', async () => {
    const user = userEvent.setup();
    const { rerender } = renderShell();

    await user.click(screen.getByRole('button', { name: 'Tài khoản' }));
    let menu = screen.getByRole('menu', { name: 'Tài khoản' });
    expect(within(menu).getByText(/Thành viên/)).toBeInTheDocument();
    const menuItems = within(menu).getAllByRole('menuitem');
    expect(menuItems.map((el) => el.textContent?.trim())).toEqual([
      'Trang tài khoản',
      'Cài đặt',
      'Đăng xuất',
    ]);
    expect(within(menu).getByRole('menuitem', { name: 'Trang tài khoản' })).toHaveAttribute('href', '/account');
    expect(within(menu).getByRole('menuitem', { name: 'Cài đặt' })).toHaveAttribute('href', '/setting');
    expect(menu.textContent ?? '').not.toMatch(/DIRECTOR|MANAGER|EMPLOYEE|4W|WHO|PENDING|SENT|FAILED|DEAD/);

    await user.keyboard('{Escape}');
    rerender(shell({ me: makeMe('DIRECTOR') }));
    await user.click(screen.getByRole('button', { name: 'Tài khoản' }));
    menu = screen.getByRole('menu', { name: 'Tài khoản' });
    expect(within(menu).getByText(/Giám đốc/)).toBeInTheDocument();

    await user.keyboard('{Escape}');
    rerender(shell({ me: makeMe('MANAGER') }));
    await user.click(screen.getByRole('button', { name: 'Tài khoản' }));
    menu = screen.getByRole('menu', { name: 'Tài khoản' });
    expect(within(menu).getByText(/Quản lý/)).toBeInTheDocument();
    expect(menu.textContent ?? '').not.toMatch(/DIRECTOR|MANAGER|EMPLOYEE/);
  });

  it('opens a bell notification popover without redirecting and links Tất cả thông báo to /notifications', async () => {
    const user = userEvent.setup();
    renderShell();

    const bell = await screen.findByRole('button', { name: 'Thông báo, 1 chưa đọc' });
    await user.click(bell);

    // Must not redirect on bell click; opens anchored popover instead
    expect(push).not.toHaveBeenCalledWith('/notifications');
    const dialog = await screen.findByRole('dialog', { name: 'Thông báo' });
    expect(within(dialog).getByText('Bạn có việc mới')).toBeInTheDocument();
    expect(within(dialog).getByText('CV-1004 · Kiểm tra quyền hệ thống')).toBeInTheDocument();

    const allLink = within(dialog).getByRole('link', { name: 'Tất cả thông báo' });
    expect(allLink).toHaveAttribute('href', '/notifications');

    await user.click(within(dialog).getByRole('button', { name: 'Đánh dấu đã đọc' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Thông báo' })).toBeInTheDocument(),
    );

    await user.click(allLink);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Thông báo' })).toBeNull());
  });

  it('supports account menu keyboard navigation and restoration', async () => {
    const user = userEvent.setup();
    renderShell();
    const trigger = screen.getByRole('button', { name: 'Tài khoản' });
    trigger.focus();
    await user.keyboard('{ArrowDown}');
    const menu = await screen.findByRole('menu', { name: 'Tài khoản' });
    await waitFor(() => {
      expect(trigger).toHaveAttribute('aria-expanded', 'true');
      expect(menu.closest('[data-popover-open="true"]')).not.toBeNull();
    });
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Trang tài khoản' })).toHaveFocus());
    await user.keyboard('{End}');
    expect(screen.getByRole('menuitem', { name: 'Đăng xuất' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Trang tài khoản' })).toHaveFocus();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(trigger).toHaveAttribute('aria-expanded', 'false');
      expect(menu.closest('[data-popover-open="true"]')).toBeNull();
    });
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('decouples /account from QTask in breadcrumb, launcher state, and sidebar navigation', async () => {
    const user = userEvent.setup();
    pathname = '/account';
    renderShell();

    const breadcrumb = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(breadcrumb.textContent ?? '').not.toContain('QTask');
    expect(within(breadcrumb).getByText('QSystem')).toBeInTheDocument();
    expect(within(breadcrumb).getByText('Thông tin cá nhân')).toHaveAttribute('aria-current', 'page');

    const sidebar = screen.getByRole('navigation', { name: 'Điều hướng chính' });
    expect(within(sidebar).queryByRole('group', { name: 'Phân hệ' })).toBeNull();
    expect(within(sidebar).queryByText('Không gian làm việc')).toBeNull();
    expect(within(sidebar).queryByText('QTask / Điều hướng')).toBeNull();
    expect(within(sidebar).queryByRole('link', { name: 'Tất cả công việc' })).toBeNull();
    expect(within(sidebar).queryByRole('link', { name: /^Công việc của tôi/ })).toBeNull();
    expect(within(sidebar).queryByRole('link', { name: 'Dự án' })).toBeNull();

    const accountNav = within(sidebar).getByRole('group', { name: 'Tài khoản / Điều hướng' });
    expect(within(accountNav).getByRole('link', { name: 'Thông tin cá nhân' })).toHaveAttribute('aria-current', 'page');
    expect(within(accountNav).queryByRole('link', { name: 'Thông báo' })).toBeNull();
    expect(within(accountNav).queryByRole('link', { name: 'Cài đặt' })).toBeNull();
    expect(within(accountNav).queryByRole('link', { name: 'Phiên làm việc' })).toBeNull();

    const shortcutsNav = within(sidebar).getByRole('group', { name: 'Lối tắt' });
    expect(within(shortcutsNav).getByRole('button', { name: 'Tìm kiếm' })).toBeInTheDocument();
    expect(within(shortcutsNav).getByRole('link', { name: 'Tài liệu' })).toBeInTheDocument();
    expect(within(shortcutsNav).queryByRole('link', { name: 'Thông báo' })).toBeNull();

    const launcherTrigger = screen.getByRole('button', { name: 'Mở App Launcher' });
    expect(launcherTrigger).toHaveAttribute('data-module', 'system');
    await user.click(launcherTrigger);
    const launcher = screen.getByRole('dialog', { name: 'App Launcher' });
    for (const moduleName of ['QTask', 'QHRM', 'QCRM', 'QSocial']) {
      expect(within(launcher).getByRole('link', { name: new RegExp(`^${moduleName}\\b`) })).not.toHaveAttribute(
        'aria-current',
        'page',
      );
    }
  });

  it('separates /setting navigation from /account in sidebar and breadcrumb', () => {
    pathname = '/setting';
    const { rerender } = renderShell();

    let breadcrumb = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(breadcrumb.textContent ?? '').not.toContain('QTask');
    expect(within(breadcrumb).getByText('Cài đặt')).toBeInTheDocument();
    expect(within(breadcrumb).getByText('Giao diện hiển thị')).toHaveAttribute('aria-current', 'page');

    const settingNav = screen.getByRole('group', { name: 'Cài đặt / Điều hướng' });
    expect(within(settingNav).queryByRole('link', { name: 'Tổng quan cài đặt' })).toBeNull();
    expect(within(settingNav).getByRole('link', { name: 'Giao diện hiển thị' })).toHaveAttribute('aria-current', 'page');
    expect(within(settingNav).getByRole('link', { name: 'Bảo mật & đăng nhập' })).toHaveAttribute('href', '/setting?muc=bao-mat');
    expect(within(settingNav).getByRole('link', { name: 'Thông báo' })).toHaveAttribute('href', '/setting?muc=thong-bao');
    expect(within(settingNav).queryByRole('link', { name: 'Thông tin cá nhân' })).toBeNull();

    search = 'muc=bao-mat';
    rerender(shell());
    breadcrumb = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(breadcrumb).getByText('Bảo mật & đăng nhập')).toHaveAttribute('aria-current', 'page');
    expect(within(screen.getByRole('group', { name: 'Cài đặt / Điều hướng' })).getByRole('link', { name: 'Bảo mật & đăng nhập' })).toHaveAttribute('aria-current', 'page');
  });

  it('decouples /files and /notifications from QTask without duplicating sidebar links', () => {
    pathname = '/files';
    const { rerender } = renderShell();

    let breadcrumb = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(breadcrumb.textContent ?? '').not.toContain('QTask');
    expect(within(breadcrumb).getByText('QSystem')).toBeInTheDocument();
    expect(within(breadcrumb).getByText('Tài liệu')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Mở App Launcher' })).toHaveAttribute('data-module', 'system');

    let sidebar = screen.getByRole('navigation', { name: 'Điều hướng chính' });
    expect(within(sidebar).queryByText('QTask / Điều hướng')).toBeNull();
    expect(within(sidebar).getByText('Hệ thống / Điều hướng')).toBeInTheDocument();
    const filesLinks = within(sidebar).getAllByRole('link', { name: 'Tài liệu' });
    expect(filesLinks).toHaveLength(1);
    expect(filesLinks[0]).toHaveAttribute('aria-current', 'page');

    pathname = '/notifications';
    rerender(shell());

    breadcrumb = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(breadcrumb.textContent ?? '').not.toContain('QTask');
    expect(within(breadcrumb).getByText('QSystem')).toBeInTheDocument();
    expect(within(breadcrumb).getByText('Thông báo')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Mở App Launcher' })).toHaveAttribute('data-module', 'system');

    sidebar = screen.getByRole('navigation', { name: 'Điều hướng chính' });
    const notifLinks = within(sidebar).getAllByRole('link', { name: 'Thông báo' });
    expect(notifLinks).toHaveLength(1);
    expect(notifLinks[0]).toHaveAttribute('aria-current', 'page');
  });

  it('keeps QTask active on QTask routes such as /tasks and /projects', () => {
    pathname = '/tasks';
    const { rerender } = renderShell();
    expect(screen.getByRole('button', { name: 'Mở App Launcher' })).toHaveAttribute('data-module', 'qtask');
    expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByText('QTask')).toBeInTheDocument();

    pathname = '/projects';
    rerender(shell());
    expect(screen.getByRole('button', { name: 'Mở App Launcher' })).toHaveAttribute('data-module', 'qtask');
    expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByText('QTask')).toBeInTheDocument();
  });

  it('removes workspace module chips from the sidebar and switches modules from the Navbar App Launcher', async () => {
    const user = userEvent.setup();
    const { rerender } = renderShell();

    const sidebar = screen.getByRole('navigation', { name: 'Điều hướng chính' });
    expect(within(sidebar).queryByRole('group', { name: 'Phân hệ' })).toBeNull();
    expect(within(sidebar).queryByText('Không gian làm việc')).toBeNull();

    const trigger = screen.getByRole('button', { name: 'Mở App Launcher' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveAttribute('data-module', 'qtask');

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const launcher = screen.getByRole('dialog', { name: 'App Launcher' });
    expect(within(launcher).getByRole('search')).toBeInTheDocument();
    expect(within(launcher).getByRole('searchbox', { name: 'Tìm ứng dụng hoặc chức năng' })).toHaveFocus();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'App Launcher' })).toBeNull());
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() => expect(trigger).toHaveFocus());

    await switchTo('QCRM', rerender);
    expect(screen.getByText('QCRM / Điều hướng')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Khách hàng' })).toBeInTheDocument();

    await switchTo('QSocial', rerender);
    expect(screen.getByText('QSocial / Điều hướng')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Bảng tin' })).toBeInTheDocument();

    await switchTo('QTask', rerender);
    expect(screen.getByText('QTask / Điều hướng')).toBeInTheDocument();
  });

  it('filters App Launcher modules by Vietnamese name and sub-function without diacritics', async () => {
    const user = userEvent.setup();
    renderShell();

    await user.click(screen.getByRole('button', { name: 'Mở App Launcher' }));
    const launcher = screen.getByRole('dialog', { name: 'App Launcher' });
    const searchInput = within(launcher).getByRole('searchbox', { name: 'Tìm ứng dụng hoặc chức năng' });

    await user.type(searchInput, 'nhân sự');
    expect(within(launcher).getByRole('link', { name: /QHRM/ })).toBeInTheDocument();
    expect(within(launcher).queryByRole('link', { name: /QTask/ })).toBeNull();
    expect(within(launcher).queryByRole('link', { name: /QCRM/ })).toBeNull();

    await user.clear(searchInput);
    await user.type(searchInput, 'cham cong');
    expect(within(launcher).getByRole('link', { name: /QHRM/ })).toBeInTheDocument();
    expect(within(launcher).getByText(/chấm công/i)).toBeInTheDocument();

    await user.clear(searchInput);
    await user.type(searchInput, 'nghi phep');
    expect(within(launcher).getByRole('link', { name: /QHRM/ })).toBeInTheDocument();
    expect(within(launcher).getByText(/Chức năng: Nghỉ phép/)).toBeInTheDocument();

    await user.clear(searchInput);
    await user.type(searchInput, 'giao việc');
    expect(within(launcher).getByRole('link', { name: /QTask/ })).toBeInTheDocument();

    await user.clear(searchInput);
    await user.type(searchInput, 'bảng tin');
    expect(within(launcher).getByRole('link', { name: /QSocial/ })).toBeInTheDocument();

    await user.clear(searchInput);
    await user.type(searchInput, 'cơ hội');
    expect(within(launcher).getByRole('link', { name: /QCRM/ })).toBeInTheDocument();
    expect(within(launcher).queryByRole('link', { name: /QHRM/ })).toBeNull();

    await user.clear(searchInput);
    await user.type(searchInput, 'khong ton tai');
    expect(within(launcher).getByRole('status', { name: 'Kết quả tìm kiếm' })).toHaveTextContent(
      /Không tìm thấy ứng dụng/,
    );

    await user.click(screen.getByText('Nội dung công việc'));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'App Launcher' })).toBeNull());
  });

  it('pins and unpins favorite modules in App Launcher and persists across reloads', async () => {
    const user = userEvent.setup();
    const first = renderShell();

    await user.click(screen.getByRole('button', { name: 'Mở App Launcher' }));
    let launcher = screen.getByRole('dialog', { name: 'App Launcher' });
    expect(within(launcher).queryByText('Đã ghim')).toBeNull();
    expect(within(launcher).getByText('Tất cả ứng dụng')).toBeInTheDocument();

    const pinQhrm = within(launcher).getByRole('button', { name: 'Ghim QHRM' });
    expect(pinQhrm).toHaveAttribute('aria-pressed', 'false');
    await user.click(pinQhrm);

    expect(pathname).toBe('/');
    expect(screen.getByRole('dialog', { name: 'App Launcher' })).toBeInTheDocument();
    expect(within(launcher).getByText('Đã ghim')).toBeInTheDocument();
    expect(within(launcher).getByText('Tất cả ứng dụng')).toBeInTheDocument();
    expect(within(launcher).getByRole('button', { name: 'Bỏ ghim QHRM' })).toHaveAttribute('aria-pressed', 'true');
    expect(JSON.parse(window.localStorage.getItem(LAUNCHER_FAVORITES_KEY) ?? '[]')).toEqual(['qhrm']);

    first.unmount();
    renderShell();
    await user.click(screen.getByRole('button', { name: 'Mở App Launcher' }));
    launcher = screen.getByRole('dialog', { name: 'App Launcher' });
    const pinnedGroup = within(launcher).getByRole('region', { name: 'Đã ghim' });
    expect(within(pinnedGroup).getByRole('link', { name: /QHRM/ })).toBeInTheDocument();

    await user.click(within(launcher).getByRole('button', { name: 'Bỏ ghim QHRM' }));
    expect(within(launcher).queryByText('Đã ghim')).toBeNull();
    expect(JSON.parse(window.localStorage.getItem(LAUNCHER_FAVORITES_KEY) ?? '[]')).toEqual([]);
  });

  it('filters App Launcher modules by user role and optional allowedModuleIds without exposing raw role enums', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(LAUNCHER_FAVORITES_KEY, JSON.stringify(['qcrm', 'qhrm']));
    const { rerender } = renderShell({ me: makeMe('EMPLOYEE') });

    await user.click(screen.getByRole('button', { name: 'Mở App Launcher' }));
    let launcher = screen.getByRole('dialog', { name: 'App Launcher' });
    expect(within(launcher).getByRole('link', { name: /QTask/ })).toBeInTheDocument();
    expect(within(launcher).getByRole('link', { name: /QHRM/ })).toBeInTheDocument();
    expect(within(launcher).getByRole('link', { name: /QSocial/ })).toBeInTheDocument();
    expect(within(launcher).queryByRole('link', { name: /QCRM/ })).toBeNull();
    expect(launcher.textContent ?? '').not.toMatch(/DIRECTOR|MANAGER|EMPLOYEE/);

    rerender(shell({ me: makeMe('MANAGER') }));
    launcher = screen.getByRole('dialog', { name: 'App Launcher' });
    expect(within(launcher).getByRole('link', { name: /QCRM/ })).toBeInTheDocument();

    rerender(shell({ me: makeMe('DIRECTOR'), allowedModuleIds: ['qtask', 'qcrm'] }));
    launcher = screen.getByRole('dialog', { name: 'App Launcher' });
    expect(within(launcher).getByRole('link', { name: /QTask/ })).toBeInTheDocument();
    expect(within(launcher).getByRole('link', { name: /QCRM/ })).toBeInTheDocument();
    expect(within(launcher).queryByRole('link', { name: /QHRM/ })).toBeNull();
    expect(within(launcher).queryByRole('link', { name: /QSocial/ })).toBeNull();
  });

  it('manages the mobile drawer with Astryx MobileNav (Escape, focus return, backdrop close, and >= 1024px cleanup)', async () => {
    const user = userEvent.setup();
    const mq = installResponsiveMatchMedia();
    window.innerWidth = 768;
    renderShell();
    mq.resizeTo(768);

    const burger = await screen.findByRole('button', { name: 'Mở điều hướng' });
    expect(burger).toHaveAttribute('aria-expanded', 'false');

    await user.click(burger);
    const dialog = await screen.findByRole('dialog', { name: 'Điều hướng' });
    expect(dialog).toHaveAttribute('open');
    expect(burger).toHaveAttribute('aria-expanded', 'true');
    expect(document.documentElement.style.overflow).toBe('hidden');

    await user.keyboard('{Escape}');
    await waitFor(() => expect(dialog).not.toHaveAttribute('open'));
    expect(document.documentElement.style.overflow).toBe('');
    await waitFor(() => expect(burger).toHaveFocus());

    await user.click(burger);
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Điều hướng' })).toHaveAttribute('open'));
    fireEvent.click(screen.getByRole('dialog', { name: 'Điều hướng' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Điều hướng' })).toBeNull());
    expect(document.documentElement.style.overflow).toBe('');

    await user.click(burger);
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Điều hướng' })).toHaveAttribute('open'));
    mq.resizeTo(1024);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Điều hướng' })).toBeNull());
    expect(document.documentElement.style.overflow).toBe('');
  });

  it('removes the WORKSPACE tag and renders the textual Q fallback if qts-logo.png fails to load', () => {
    renderShell();
    const sidebar = screen.getByRole('navigation', { name: 'Điều hướng chính' });
    expect(within(sidebar).queryByText('WORKSPACE')).toBeNull();

    const mark = within(sidebar).getByRole('img', { name: 'Logo QTS' });
    const img = mark.querySelector('img') as HTMLImageElement;
    expect(img).toHaveAttribute('src', '/qts-logo.png');
    fireEvent.error(img);
    expect(mark).toHaveAttribute('data-fallback', 'true');
    expect(mark).toHaveTextContent('Q');
  });

  it('routes shell feedback through ui ToastRegion without legacy .qs-/.qx- classes', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <ThemeProvider>
        <AppWorkspaceShell>
          <p>Nội dung công việc</p>
        </AppWorkspaceShell>
        <ToastRegion position="bottom-right" />
      </ThemeProvider>,
    );

    expect(container.querySelector('[class*="qx-"], [class*="qs-"]')).toBeNull();
    await user.click(screen.getByRole('button', { name: /Chọn không gian làm việc/ }));
    await user.click(screen.getByRole('menuitemradio', { name: 'QTS Workspace' }));
    expect(await screen.findByText('Đã chuyển sang QTS Workspace')).toBeInTheDocument();
  });

  it('closes only the top-most floating layer on Escape when Ctrl+K opens over AppLauncher', async () => {
    const user = userEvent.setup();
    renderShell();

    const launcherTrigger = screen.getByRole('button', { name: 'Mở App Launcher' });
    await user.click(launcherTrigger);
    expect(screen.getByRole('dialog', { name: 'App Launcher' })).toBeInTheDocument();

    screen.getByRole('button', { name: 'Đóng App Launcher' }).focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Tìm nhanh' })).toBeInTheDocument());

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Tìm nhanh' })).toBeNull());
    expect(screen.getByRole('dialog', { name: 'App Launcher' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'App Launcher' })).toBeNull());
    await waitFor(() => expect(launcherTrigger).toHaveFocus());
  });

  it('activates the top matching AppLauncher module on Enter while ignoring IME composition (isComposing and keyCode 229)', async () => {
    const user = userEvent.setup();
    renderShell();

    await user.click(screen.getByRole('button', { name: 'Mở App Launcher' }));
    const launcher = screen.getByRole('dialog', { name: 'App Launcher' });
    const searchInput = within(launcher).getByRole('searchbox', { name: 'Tìm ứng dụng hoặc chức năng' });

    await user.type(searchInput, 'nhân sự');
    const qhrmLink = within(launcher).getByRole('link', { name: /QHRM/ });
    const linkClicked = vi.fn((event: MouseEvent) => event.preventDefault());
    qhrmLink.addEventListener('click', linkClicked);

    const composingEnter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true });
    Object.defineProperty(composingEnter, 'isComposing', { value: true });
    searchInput.dispatchEvent(composingEnter);
    await Promise.resolve();
    expect(linkClicked).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'App Launcher' })).toBeInTheDocument();

    searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true }));
    await Promise.resolve();
    expect(linkClicked).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'App Launcher' })).toBeInTheDocument();

    await user.keyboard('{Enter}');
    expect(linkClicked).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'App Launcher' })).toBeNull());
  });

  it('compacts TopNav search control into an icon-only button on 375px viewports and omits Giao việc mới', async () => {
    const mq = installResponsiveMatchMedia();
    window.innerWidth = 375;
    renderShell();
    mq.resizeTo(375);

    const topbar = screen.getByRole('banner');
    const searchBtn = await waitFor(() =>
      within(topbar).getByRole('button', { name: 'Tìm mọi thứ trong QSystem' }),
    );

    await waitFor(() => expect(within(searchBtn).queryByText('Tìm trong QSystem')).toBeNull());
    expect(searchBtn.querySelector('kbd')).toBeNull();
    expect(within(topbar).queryByRole('button', { name: 'Giao việc mới' })).toBeNull();
    expect(within(topbar).getByRole('button', { name: 'Mở điều hướng' })).toBeInTheDocument();
  });

  it('calls POST /api/auth/logout, clears API cache, purges qsystem:* storage, and resets cookies on logout', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/notifications') return json(200, []);
      if (url === '/api/org/users') return json(200, [{ id: 'u-1', name: 'Minh Tuấn' }]);
      if (url === '/api/auth/logout' && init?.method === 'POST') return json(200, { ok: true });
      return json(200, { ok: true });
    });
    vi.stubGlobal('fetch', fetchMock);

    setAccessToken('session-jwt');
    await cachedApiFetch('/api/org/users');
    expect(getCachedEntry('/api/org/users')).toBeDefined();

    window.localStorage.setItem('qsystem:draft:task', 'keep-no-more');
    window.localStorage.setItem('external:preference', 'keep-me');
    document.cookie = 'refresh_token=stale-refresh; path=/';

    const user = userEvent.setup();
    renderShell();

    await user.click(screen.getByRole('button', { name: 'Tài khoản' }));
    await user.click(screen.getByRole('menuitem', { name: 'Đăng xuất' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/auth/logout',
        expect.objectContaining({ method: 'POST', credentials: 'include' }),
      ),
    );
    await waitFor(() => expect(getAccessToken()).toBeNull());
    expect(getCachedEntry('/api/org/users')).toBeUndefined();
    expect(window.localStorage.getItem('qsystem:draft:task')).toBeNull();
    expect(window.localStorage.getItem('external:preference')).toBe('keep-me');
    expect(document.cookie).toContain('qsystem_logged_out=1');
    expect(document.cookie).not.toContain('refresh_token=stale-refresh');
  });
});

afterEach(() => {
  window.innerWidth = 1024;
  setAccessToken(null);
  document.cookie = 'qsystem_logged_out=; path=/; max-age=0';
  document.cookie = 'refresh_token=; path=/; max-age=0';
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: originalMatchMedia,
  });
  dismissToast();
});
