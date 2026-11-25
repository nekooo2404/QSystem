import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppWorkspaceShell } from '../src/components/shell/AppWorkspaceShell';
import { ThemeProvider } from '../src/lib/theme';

const push = vi.fn();
let pathname = '/';

vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({
    push: (href: string) => {
      push(href);
      pathname = href.split('?')[0];
    },
    prefetch: () => {},
  }),
}));

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const calls: string[] = [];

beforeEach(() => {
  push.mockReset();
  pathname = '/';
  calls.length = 0;
  window.localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.startsWith('/api/search')) {
        return json(200, {
          hits: [{ id: 'f-1', title: 'Báo cáo quý IV', owner_id: 'u-1', department_id: 'd-1' }],
          total: 1,
          limit: 20,
          offset: 0,
        });
      }
      if (url === '/api/notifications') return json(200, []);
      return json(200, { ok: true });
    }),
  );
});

const renderShell = () =>
  render(
    <ThemeProvider>
      <AppWorkspaceShell>
        <p>Nội dung công việc</p>
      </AppWorkspaceShell>
    </ThemeProvider>,
  );

const palette = () => screen.getByRole('dialog', { name: 'Tìm nhanh' });

async function pressCtrlK(init: KeyboardEventInit = {}) {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, ...init }));
  await Promise.resolve();
}

describe('Global Ctrl+K', () => {
  it('opens the palette from the top bar button and from Ctrl+K, and Esc closes it', async () => {
    const user = userEvent.setup();
    renderShell();

    await user.click(screen.getByRole('button', { name: /Tìm mọi thứ trong QSystem/ }));
    expect(palette()).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Tìm nhanh' })).toBeNull());

    await pressCtrlK();
    expect(palette()).toBeInTheDocument();
  });

  it('ignores Ctrl+K while a Vietnamese IME composition is in flight', async () => {
    renderShell();

    await pressCtrlK({ isComposing: true });
    expect(screen.queryByRole('dialog', { name: 'Tìm nhanh' })).toBeNull();
  });

  it('renders the three unnumbered groups in the reference order', async () => {
    const user = userEvent.setup();
    renderShell();
    await user.click(screen.getByRole('button', { name: /Tìm mọi thứ trong QSystem/ }));

    const groups = await within(palette()).findAllByRole('group');
    const labelTexts = groups.map((node) => node.getAttribute('aria-label'));
    expect(labelTexts.slice(0, 3)).toEqual(['Đi tới', 'Chuyển ứng dụng', 'Thao tác nhanh']);

    const options = within(palette()).getAllByRole('option');
    for (const option of options) {
      expect(option.textContent ?? '').not.toMatch(/^\s*[1-9]\s*[.)]/);
    }
    expect(palette().textContent ?? '').not.toMatch(/4W|WHO|PENDING|Presign|Audit trail|DIRECTOR/);
  });

  it('navigates with an entry from Đi tới', async () => {
    const user = userEvent.setup();
    renderShell();
    await user.click(screen.getByRole('button', { name: /Tìm mọi thứ trong QSystem/ }));

    await user.click(await within(palette()).findByRole('option', { name: /Danh bạ nhân sự/ }));
    expect(push).toHaveBeenCalledWith('/org');
  });

  it('debounces GET /api/search and shows the hits', async () => {
    const user = userEvent.setup();
    renderShell();
    await user.click(screen.getByRole('button', { name: /Tìm mọi thứ trong QSystem/ }));

    await user.type(within(palette()).getByRole('combobox'), 'báo cáo');

    expect(await within(palette()).findByText('Báo cáo quý IV')).toBeInTheDocument();
    // One request for the whole burst of keystrokes, not one per character.
    expect(calls.filter((url) => url.startsWith('/api/search'))).toHaveLength(1);
    expect(calls.find((url) => url.startsWith('/api/search'))).toContain('q=b%C3%A1o%20c%C3%A1o');
  });

  it('shows role=alert when /api/search fails and retries via Thử lại', async () => {
    let searchCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/search')) {
          searchCalls += 1;
          if (searchCalls === 1) return json(503, { code: 'INTERNAL' });
          return json(200, {
            hits: [{ id: 'f-1', title: 'Báo cáo quý IV', owner_id: 'u-1', department_id: 'd-1' }],
            total: 1,
            limit: 20,
            offset: 0,
          });
        }
        if (url === '/api/notifications') return json(200, []);
        return json(200, { ok: true });
      }),
    );

    const user = userEvent.setup();
    renderShell();
    await user.click(screen.getByRole('button', { name: /Tìm mọi thứ trong QSystem/ }));
    await user.type(within(palette()).getByRole('combobox'), 'báo cáo');

    expect(await within(palette()).findByRole('alert')).toHaveTextContent(/Chưa tìm được tài liệu/);
    const retryButton = within(palette()).getByRole('button', { name: 'Thử lại' });
    await user.click(retryButton);
    expect(within(palette()).getByRole('combobox')).toHaveFocus();
    expect(await within(palette()).findByRole('option', { name: /Báo cáo quý IV/ })).toBeInTheDocument();
    expect(searchCalls).toBe(2);
  });

  it('resets error state when closed via Ctrl+K and reopened', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/search')) {
          return json(503, { code: 'INTERNAL' });
        }
        if (url === '/api/notifications') return json(200, []);
        return json(200, { ok: true });
      }),
    );

    const user = userEvent.setup();
    renderShell();
    const opener = screen.getByRole('button', { name: /Tìm mọi thứ trong QSystem/ });
    await user.click(opener);
    await user.type(within(palette()).getByRole('combobox'), 'báo cáo');

    const alert = await within(palette()).findByRole('alert');
    expect(alert).toHaveTextContent(/Chưa tìm được tài liệu/);

    // Move focus to the non-input retry button so Ctrl+K global toggle activates.
    within(palette()).getByRole('button', { name: 'Thử lại' }).focus();
    await pressCtrlK();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Tìm nhanh' })).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());

    await pressCtrlK();
    expect(palette()).toBeInTheDocument();
    expect(within(palette()).queryByRole('alert')).toBeNull();
  });

  it('filters Chuyển ứng dụng in Ctrl+K according to EMPLOYEE module permissions', async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        <AppWorkspaceShell
          me={{
            id: 'u-emp',
            name: 'Nhân viên A',
            email: 'emp@qsystem.vn',
            role: 'EMPLOYEE',
            departmentId: null,
            managedDepartmentIds: [],
          }}
        >
          <p>Nội dung công việc</p>
        </AppWorkspaceShell>
      </ThemeProvider>,
    );

    await user.click(screen.getByRole('button', { name: /Tìm mọi thứ trong QSystem/ }));
    const appsGroup = await within(palette()).findByRole('group', { name: 'Chuyển ứng dụng' });
    expect(within(appsGroup).getByRole('option', { name: /QTask/ })).toBeInTheDocument();
    expect(within(appsGroup).getByRole('option', { name: /QHRM/ })).toBeInTheDocument();
    expect(within(appsGroup).getByRole('option', { name: /QSocial/ })).toBeInTheDocument();
    expect(within(appsGroup).queryByRole('option', { name: /QCRM/ })).toBeNull();
  });

  it('supports ArrowDown/ArrowUp/Enter navigation and ignores IME composing (isComposing and keyCode 229)', async () => {
    const user = userEvent.setup();
    renderShell();
    await user.click(screen.getByRole('button', { name: /Tìm mọi thứ trong QSystem/ }));

    const input = within(palette()).getByRole('combobox');
    const options = await within(palette()).findAllByRole('option');
    expect(input).not.toHaveAttribute('aria-activedescendant');

    await user.keyboard('{ArrowDown}');
    expect(options[0]).toHaveAttribute('data-highlighted', 'highlighted');
    expect(input).toHaveAttribute('aria-activedescendant', options[0].id);

    // IME composing ArrowDown/Enter must be ignored even with an option highlighted.
    const composingArrowDown = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true });
    Object.defineProperty(composingArrowDown, 'isComposing', { value: true });
    input.dispatchEvent(composingArrowDown);
    await Promise.resolve();
    expect(options[0]).toHaveAttribute('data-highlighted', 'highlighted');

    const composingEnter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true });
    Object.defineProperty(composingEnter, 'isComposing', { value: true });
    input.dispatchEvent(composingEnter);
    await Promise.resolve();
    expect(push).not.toHaveBeenCalled();
    expect(palette()).toBeInTheDocument();

    const imeKeyCodeEnter = new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true });
    input.dispatchEvent(imeKeyCodeEnter);
    await Promise.resolve();
    expect(push).not.toHaveBeenCalled();
    expect(palette()).toBeInTheDocument();

    await user.keyboard('{ArrowDown}');
    expect(options[1]).toHaveAttribute('data-highlighted', 'highlighted');
    await user.keyboard('{ArrowUp}');
    expect(options[0]).toHaveAttribute('data-highlighted', 'highlighted');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(push).toHaveBeenCalledWith('/');
  });

  it('uses Lucide module icons, Esc keycap, and clean copy without legacy badges or animate classes', async () => {
    const user = userEvent.setup();
    renderShell();
    await user.click(screen.getByRole('button', { name: /Tìm mọi thứ trong QSystem/ }));

    const dialog = palette();
    expect(dialog.querySelector('[class*="qp-"], .animate__animated')).toBeNull();
    expect(dialog.textContent ?? '').not.toContain('QSystem Command');
    const kbds = Array.from(dialog.querySelectorAll('kbd'));
    expect(kbds.some((el) => el.textContent === 'Esc')).toBe(true);
    expect(dialog).toHaveTextContent('Đóng');
    expect(dialog).toHaveTextContent('Điều hướng');

    const appsGroup = await within(dialog).findByRole('group', { name: 'Chuyển ứng dụng' });
    const qtaskOption = within(appsGroup).getByRole('option', { name: /QTask/ });
    expect(qtaskOption.querySelector('svg')).not.toBeNull();
  });
});
