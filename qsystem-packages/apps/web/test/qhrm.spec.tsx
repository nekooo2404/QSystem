import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeResponse } from '@qsystem/contracts';
import { ToastRegion, dismissToast } from '../src/components/ui';
import { CreateLeaveModal } from '../src/components/qhrm/CreateLeaveModal';
import { CreateUserModal } from '../src/components/qhrm/CreateUserModal';
import { QhrmAnalytics } from '../src/components/qhrm/QhrmAnalytics';
import type { HrmAnalyticsDashboard } from '../src/lib/adapters/hrm.adapter';
import { QhrmAttendance } from '../src/components/qhrm/QhrmAttendance';
import { QhrmDirectory } from '../src/components/qhrm/QhrmDirectory';
import { QhrmLeave } from '../src/components/qhrm/QhrmLeave';
import { QhrmOverview } from '../src/components/qhrm/QhrmOverview';
import { buildSeedAttendance, buildSeedLeaves, computeLeaveBalances } from '../src/components/qhrm/qhrm.storage';
import type { OrgUser } from '../src/components/qhrm/qhrm.types';
import { ThemeProvider } from '../src/lib/theme';

let mockSearchParams = new URLSearchParams();
const mockReplace = vi.fn((href: string) => {
  mockSearchParams = new URLSearchParams(href.split('?')[1] ?? '');
});
const mockPush = vi.fn((href: string) => {
  mockSearchParams = new URLSearchParams(href.split('?')[1] ?? '');
});

vi.mock('next/navigation', () => ({
  usePathname: () => '/org',
  useRouter: () => ({ replace: mockReplace, push: mockPush }),
  useSearchParams: () => mockSearchParams,
}));

const FORBIDDEN = /4W|WHO|PENDING|Presign|Audit trail|DIRECTOR|MANAGER|EMPLOYEE/;

const me = (role: MeResponse['role'], id = 'u-1'): MeResponse => ({
  id,
  email: id === 'u-0' ? 'baochau@qsystem.vn' : 'minhtuan@qsystem.vn',
  name: id === 'u-0' ? 'Phạm Bảo Châu' : 'Nguyễn Minh Tuấn',
  role,
  departmentId: 'd-1',
  managedDepartmentIds: role === 'MANAGER' ? ['d-1'] : [],
});

const DEPARTMENTS = [
  { id: 'd-1', name: 'Phòng Kỹ thuật', managerId: 'u-2' },
  { id: 'd-2', name: 'Phòng Sản phẩm', managerId: null },
];

const USERS = [
  {
    id: 'u-1',
    email: 'minhtuan@qsystem.vn',
    name: 'Nguyễn Minh Tuấn',
    role: 'EMPLOYEE',
    departmentId: 'd-1',
    reportsToId: 'u-2',
  },
  {
    id: 'u-0',
    email: 'baochau@qsystem.vn',
    name: 'Phạm Bảo Châu',
    role: 'DIRECTOR',
    departmentId: 'd-1',
    reportsToId: null,
  },
  {
    id: 'u-2',
    email: 'thilan@qsystem.vn',
    name: 'Trần Thị Lan',
    role: 'MANAGER',
    departmentId: 'd-1',
    reportsToId: 'u-0',
  },
  {
    id: 'u-3',
    email: 'quochung@qsystem.vn',
    name: 'Lê Quốc Hùng',
    role: 'EMPLOYEE',
    departmentId: 'd-2',
    reportsToId: 'u-2',
  },
];

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderWithTheme(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      {ui}
      <ToastRegion position="bottom-right" />
    </ThemeProvider>,
  );
}

let fail = false;

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
  window.localStorage.clear();
  fail = false;
  mockSearchParams = new URLSearchParams();
  mockReplace.mockClear();
  mockPush.mockClear();
  dismissToast();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (fail) return json(500, { code: 'INTERNAL', message: 'boom' });
      if (url === '/api/org/departments' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        return json(201, {
          id: 'd-new',
          name: body.name,
          managerId: body.managerId ?? null,
        });
      }
      if (url === '/api/org/departments') return json(200, DEPARTMENTS);
      if (url === '/api/org/hrm/org-chart') {
        return json(200, {
          departments: [
            {
              id: 'd-1',
              name: 'Phòng Kỹ thuật',
              managerName: 'Trần Thị Lan',
              members: [
                {
                  id: 'u-0',
                  name: 'Phạm Bảo Châu',
                  email: 'baochau@qsystem.vn',
                  role: 'DIRECTOR',
                  jobTitle: 'Giám đốc',
                  avatarUrl: null,
                },
              ],
            },
          ],
          unassigned: [],
        });
      }
      if (url === '/api/org/users' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        return json(201, {
          id: 'u-new',
          email: body.email,
          name: body.name,
          role: body.role ?? 'EMPLOYEE',
          departmentId: body.departmentId ?? null,
          reportsToId: body.reportsToId ?? null,
        });
      }
      if (url === '/api/org/users') return json(200, USERS);
      return json(404, { code: 'NOT_FOUND', message: 'unknown route' });
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  dismissToast();
});

describe('QhrmDirectory & QHRM modules', () => {
  it('renders the five required columns and the dynamic heading', async () => {
    const { container } = renderWithTheme(<QhrmDirectory me={me('DIRECTOR')} />);

    expect(await screen.findByRole('heading', { name: 'Nhân sự · Toàn công ty' })).toBeInTheDocument();
    expect(container.querySelector('[class*="qx-"], [class*="qs-"], [class*="hr-"]')).toBeNull();
    const headers = screen
      .getAllByRole('columnheader')
      .map((cell) => cell.textContent)
      .filter(Boolean);
    expect(headers).toEqual(['Nhân sự', 'Chức danh', 'Phòng ban', 'Quản lý', 'Trạng thái']);

    const table = screen.getByRole('table');
    expect(within(table).getByText('Nguyễn Minh Tuấn')).toBeInTheDocument();
    expect(within(table).getAllByText('Trần Thị Lan').length).toBeGreaterThanOrEqual(1);
    expect(within(table).getByText('Lê Quốc Hùng')).toBeInTheDocument();
  });

  it('shows department counts and filters the table when a department is picked', async () => {
    const user = userEvent.setup();
    renderWithTheme(<QhrmDirectory me={me('DIRECTOR')} />);
    await screen.findByRole('heading', { name: 'Nhân sự · Toàn công ty' });

    const all = screen.getByRole('button', { name: /Toàn công ty/ });
    expect(all.textContent).toContain('4');
    expect(screen.getByRole('button', { name: /Phòng Kỹ thuật/ }).textContent).toContain('3');

    await user.click(screen.getByRole('button', { name: /Phòng Sản phẩm/ }));

    expect(screen.getByRole('heading', { name: 'Nhân sự · Phòng Sản phẩm' })).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getByText('Lê Quốc Hùng')).toBeInTheDocument();
    expect(within(table).queryByText('Phạm Bảo Châu')).toBeNull();
  });

  it('gates + Thêm nhân sự on Giám đốc / Quản lý only', async () => {
    const { unmount } = renderWithTheme(<QhrmDirectory me={me('EMPLOYEE')} />);
    await screen.findByRole('heading', { name: 'Nhân sự · Toàn công ty' });
    expect(screen.queryByRole('button', { name: /Thêm nhân sự/ })).toBeNull();
    unmount();

    renderWithTheme(<QhrmDirectory me={me('DIRECTOR')} />);
    expect(await screen.findByRole('button', { name: /Thêm nhân sự/ })).toBeInTheDocument();
  });

  it('uses custom Select in CreateUserModal, labels roles in Vietnamese, and never leaks internal codes', async () => {
    const user = userEvent.setup();
    renderWithTheme(<QhrmDirectory me={me('DIRECTOR')} />);
    const table = await screen.findByRole('table');

    expect(within(table).getAllByText('Trần Thị Lan').length).toBeGreaterThanOrEqual(2);
    expect(within(table).getAllByText('Phạm Bảo Châu').length).toBeGreaterThanOrEqual(2);

    await user.click(screen.getByRole('button', { name: 'Thao tác với Phạm Bảo Châu' }));
    const openMenu1 = document.querySelector<HTMLElement>('[data-astryx-layer-root][data-popover-open="true"]');
    expect(openMenu1).not.toBeNull();
    await user.click(within(openMenu1!).getByRole('menuitem', { name: 'Xem thông tin nhanh' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Giám đốc')).toBeInTheDocument();
    const closeButtons = within(dialog).getAllByRole('button', { name: /Đóng/ });
    await user.click(closeButtons[0]!);

    await user.click(screen.getByRole('button', { name: /Thêm nhân sự/ }));
    const modal = await screen.findByRole('dialog');
    expect(document.querySelectorAll('select')).toHaveLength(0);

    const roleCombobox = within(modal).getByRole('combobox', { name: 'Vai trò truy cập' });
    await user.click(roleCombobox);
    const listbox = await screen.findByRole('listbox', { name: 'Vai trò truy cập' });
    expect(within(listbox).getByRole('option', { name: 'Nhân viên' })).toBeInTheDocument();
    expect(within(listbox).getByRole('option', { name: 'Quản lý' })).toBeInTheDocument();
    expect(within(listbox).getByRole('option', { name: 'Giám đốc' })).toBeInTheDocument();

    expect(document.body.textContent ?? '').not.toMatch(FORBIDDEN);
    expect(document.body.textContent ?? '').not.toContain('u-2');
  });

  it('does not invent a job title or employment status the API lacks', async () => {
    renderWithTheme(<QhrmDirectory me={me('DIRECTOR')} />);
    const table = await screen.findByRole('table');
    const cells = within(table).getAllByRole('row').slice(1).map((row) => ({
      title: row.children[1].textContent,
      status: row.children[4].textContent,
    }));

    for (const cell of cells) {
      expect(cell.title).toBe('Chưa có dữ liệu');
      expect(cell.status).toBe('Chưa có dữ liệu');
    }
  });

  it('creates a new staff member via Thêm nhân sự modal and POST /api/org/users', async () => {
    const user = userEvent.setup();
    renderWithTheme(<QhrmDirectory me={me('DIRECTOR')} />);

    const addBtn = await screen.findByRole('button', { name: /Thêm nhân sự/ });
    await user.click(addBtn);

    await user.type(screen.getByLabelText(/Họ và tên/), 'Lê Minh Khôi');
    await user.type(screen.getByLabelText(/Email/), 'khoi@qsystem.vn');
    await user.type(screen.getByLabelText(/Mật khẩu tạm/, { selector: 'input' }), 'Secret-1234!');

    const deptCombobox = screen.getByRole('combobox', { name: 'Phòng ban' });
    await user.click(deptCombobox);
    await user.click(screen.getByRole('option', { name: 'Phòng Kỹ thuật' }));

    await user.click(screen.getByRole('button', { name: 'Tạo nhân sự' }));

    const table = await screen.findByRole('table');
    expect(await within(table).findByText('Lê Minh Khôi')).toBeInTheDocument();
  });

  it('shows a Vietnamese sentence, not the backend code, when the directory fails', async () => {
    fail = true;
    renderWithTheme(<QhrmDirectory me={me('DIRECTOR')} />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent ?? '').toMatch(/Hệ thống đang gặp sự cố/);
    expect(alert.textContent ?? '').not.toMatch(/INTERNAL|INTERNAL_SERVER_ERROR|500/);
  });

  it('renders dedicated Chấm công view with check-in/check-out flow, local dates, KPIs, and detail drawer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 10, 17, 8, 15, 0));
    mockSearchParams = new URLSearchParams('muc=cham-cong');

    const user = userEvent.setup();
    renderWithTheme(<QhrmDirectory me={me('EMPLOYEE', 'u-1')} />);

    expect(await screen.findByRole('heading', { name: 'Chấm công' })).toBeInTheDocument();
    expect(document.querySelectorAll('select')).toHaveLength(0);

    // Verify 9 Attendance table columns
    const headers = screen
      .getAllByRole('columnheader')
      .map((cell) => cell.textContent)
      .filter(Boolean);
    expect(headers).toEqual([
      'Mã NV',
      'Nhân sự',
      'Phòng ban',
      'Ngày',
      'Giờ vào',
      'Giờ ra',
      'Tổng giờ',
      'Trạng thái',
      'Ghi chú',
    ]);

    // Today's local date 17/11/2026 appears and custom Select filters are mounted
    expect(screen.getAllByText(/17\/11\/2026/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('combobox', { name: 'Chọn ngày hoặc kỳ chấm công' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Lọc theo phòng ban' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Lọc theo trạng thái chấm công' })).toBeInTheDocument();

    // Check in at 08:15 (Đúng giờ)
    await user.click(screen.getByRole('button', { name: 'Chấm công vào ca' }));
    expect(
      (await screen.findAllByText(/Đã chấm công vào ca lúc 08:15/)).length,
    ).toBeGreaterThanOrEqual(1);
    const checkInCard = screen.getByLabelText('Chấm công cá nhân hôm nay');
    expect(within(checkInCard).getByText('08:15')).toBeInTheDocument();
    expect(within(checkInCard).getByText('Đúng giờ')).toBeInTheDocument();

    // Check out at 17:45 (9,5 giờ)
    vi.setSystemTime(new Date(2026, 10, 17, 17, 45, 0));
    await user.click(screen.getByRole('button', { name: 'Chấm công ra ca' }));
    expect(
      (await screen.findAllByText(/Đã chấm công ra ca lúc 17:45/)).length,
    ).toBeGreaterThanOrEqual(1);
    expect(within(checkInCard).getByText('17:45')).toBeInTheDocument();
    expect(within(checkInCard).getAllByText('9,5 giờ').length).toBeGreaterThanOrEqual(1);

    // Open row detail drawer & save note, then close drawer
    const table = screen.getByRole('table');
    await user.click(within(table).getByText('Nguyễn Minh Tuấn'));
    const noteBox = await screen.findByLabelText('Ghi chú');
    await user.clear(noteBox);
    await user.type(noteBox, 'Hoàn thành sprint Q4');
    await user.click(screen.getByRole('button', { name: 'Lưu cập nhật' }));
    await user.click(screen.getByRole('button', { name: 'Đóng chi tiết' }));
    expect(within(table).getByText('Hoàn thành sprint Q4')).toBeInTheDocument();

    // Verify Select filters work on Attendance table
    await user.click(screen.getByRole('combobox', { name: 'Lọc theo phòng ban' }));
    await user.click(await screen.findByRole('option', { name: 'Phòng Sản phẩm' }));
    expect(within(table).getByText('Lê Quốc Hùng')).toBeInTheDocument();
    expect(within(table).queryByText('Nguyễn Minh Tuấn')).toBeNull();

    await user.click(screen.getByRole('combobox', { name: 'Chọn ngày hoặc kỳ chấm công' }));
    await user.click(await screen.findByRole('option', { name: /Hôm qua/ }));
    expect(within(table).getByText(/16\/11\/2026/)).toBeInTheDocument();

    expect(document.body.textContent ?? '').not.toMatch(FORBIDDEN);
  });

  it('renders dedicated Nghỉ phép view, submits leave with validation, and updates balance & attendance on approve/reject', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 10, 17, 9, 0, 0));
    mockSearchParams = new URLSearchParams('muc=nghi-phep');

    const user = userEvent.setup();
    const { unmount } = renderWithTheme(<QhrmDirectory me={me('EMPLOYEE', 'u-1')} />);

    expect(await screen.findByRole('heading', { name: 'Nghỉ phép' })).toBeInTheDocument();
    expect(document.querySelectorAll('select')).toHaveLength(0);

    // Verify Employee cannot approve/reject directly
    expect(screen.queryByRole('button', { name: /^Duyệt đơn/ })).toBeNull();

    // Verify leave balance cards (initial seed: 12 entitled, 2 used, 0 pending, 10 remaining)
    const balanceRegion = screen.getByLabelText('Quỹ ngày phép của bạn');
    expect(within(balanceRegion).getByText('12 ngày')).toBeInTheDocument();
    expect(within(balanceRegion).getByText('2 ngày')).toBeInTheDocument();
    expect(within(balanceRegion).getByText('0 ngày')).toBeInTheDocument();
    expect(within(balanceRegion).getByText('10 ngày')).toBeInTheDocument();

    // Expand team leave balances
    await user.click(screen.getByRole('button', { name: /Quỹ phép nhân sự/ }));
    expect(await screen.findByRole('table', { name: 'Bảng quỹ ngày phép nhân sự' })).toBeInTheDocument();

    // Open + Gửi đơn nghỉ phép modal
    await user.click(screen.getByRole('button', { name: /Gửi đơn nghỉ phép/ }));
    const modal = await screen.findByRole('dialog');
    expect(document.querySelectorAll('select')).toHaveLength(0);

    const fromInput = within(modal).getByLabelText(/Từ ngày/) as HTMLInputElement;
    const toInput = within(modal).getByLabelText(/Đến ngày/) as HTMLInputElement;
    expect(fromInput.value).toBe('2026-11-17');
    expect(toInput.value).toBe('2026-11-17');

    // Validation: requesting 15 days exceeds remaining 10 days
    fireEvent.change(toInput, { target: { value: '2026-12-01' } });
    await user.type(within(modal).getByLabelText(/Lý do nghỉ phép/), 'Nghỉ dài ngày');
    await user.click(within(modal).getByRole('button', { name: 'Gửi đơn nghỉ phép' }));
    expect(await within(modal).findByText(/vượt quá số ngày phép còn lại/i)).toBeInTheDocument();

    // Submit valid 1-day request for today (2026-11-17)
    fireEvent.change(toInput, { target: { value: '2026-11-17' } });
    await user.clear(within(modal).getByLabelText(/Lý do nghỉ phép/));
    await user.type(within(modal).getByLabelText(/Lý do nghỉ phép/), 'Nghỉ phép khám sức khỏe');
    await user.click(within(modal).getByRole('button', { name: 'Gửi đơn nghỉ phép' }));

    // Pending days incremented from 0 -> 1, remaining 10 -> 9
    expect(within(balanceRegion).getByText('1 ngày')).toBeInTheDocument();
    expect(within(balanceRegion).getByText('9 ngày')).toBeInTheDocument();
    expect(
      (await screen.findAllByText(/Đã gửi đơn nghỉ phép NP-1005/)).length,
    ).toBeGreaterThanOrEqual(1);
    unmount();

    // Now render as DIRECTOR to reject NP-1002 (restoring balance) and approve NP-1005 (updating attendance & balance)
    const { unmount: unmountDirector } = renderWithTheme(<QhrmDirectory me={me('DIRECTOR', 'u-0')} />);
    await screen.findByRole('heading', { name: 'Nghỉ phép' });

    // Reject NP-1002 -> requires reason
    await user.click(screen.getByRole('button', { name: 'Từ chối đơn NP-1002' }));
    const rejectModal = await screen.findByRole('dialog');
    await user.click(within(rejectModal).getByRole('button', { name: 'Xác nhận từ chối' }));
    expect(await within(rejectModal).findByText('Vui lòng nhập lý do từ chối đơn.')).toBeInTheDocument();
    await user.type(within(rejectModal).getByLabelText(/Lý do từ chối/), 'Cần hoàn tất bàn giao');
    await user.click(within(rejectModal).getByRole('button', { name: 'Xác nhận từ chối' }));
    expect(
      (await screen.findAllByText(/Đã từ chối đơn NP-1002/)).length,
    ).toBeGreaterThanOrEqual(1);

    // Approve NP-1005 (Nguyễn Minh Tuấn's today leave)
    await user.click(screen.getByRole('button', { name: 'Duyệt đơn NP-1005' }));
    expect(
      (await screen.findAllByText(/Đã duyệt đơn NP-1005 và cập nhật bảng chấm công/)).length,
    ).toBeGreaterThanOrEqual(1);

    // Filter using Tabs ("Đã duyệt" and "Từ chối") and Loại phép custom Selector
    await user.click(screen.getByRole('tab', { name: /Đã duyệt/ }));
    const leaveTable = screen.getByRole('table', { name: 'Danh sách đơn xin nghỉ phép' });
    expect(within(leaveTable).getByText('NP-1005')).toBeInTheDocument();
    expect(within(leaveTable).queryByText('NP-1002')).toBeNull();

    await user.click(screen.getByRole('tab', { name: /Từ chối/ }));
    expect(within(leaveTable).getByText('NP-1002')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /Tất cả/ }));
    await user.click(screen.getByRole('combobox', { name: 'Lọc theo loại phép' }));
    await user.click(await screen.findByRole('option', { name: 'Nghỉ bù' }));
    expect(within(leaveTable).getByText('NP-1003')).toBeInTheDocument();
    expect(within(leaveTable).queryByText('NP-1005')).toBeNull();

    // Verify balances updated: Nguyễn Minh Tuấn (used = 3, pending = 0, remaining = 9)
    // and Phạm Bảo Châu (NP-1002 rejected -> pending restored to 0, remaining restored to 12)
    await user.click(screen.getByRole('button', { name: /Quỹ phép nhân sự/ }));
    const teamTable = await screen.findByRole('table', { name: 'Bảng quỹ ngày phép nhân sự' });
    const tuanBalanceRow = within(teamTable).getByText('Nguyễn Minh Tuấn').closest('tr');
    expect(tuanBalanceRow).not.toBeNull();
    expect(tuanBalanceRow?.textContent).toContain('3 ngày');
    expect(tuanBalanceRow?.textContent).toContain('0 ngày');
    expect(tuanBalanceRow?.textContent).toContain('9 ngày');

    const chauBalanceRow = within(teamTable).getByText('Phạm Bảo Châu').closest('tr');
    expect(chauBalanceRow).not.toBeNull();
    expect(chauBalanceRow?.textContent).toContain('0 ngày');
    expect(chauBalanceRow?.textContent).toContain('12 ngày');
    unmountDirector();

    // Switch to Chấm công and verify Nguyễn Minh Tuấn's today attendance is synced to Nghỉ phép!
    mockSearchParams = new URLSearchParams('muc=cham-cong');
    renderWithTheme(<QhrmDirectory me={me('DIRECTOR', 'u-0')} />);
    const attTable = await screen.findByRole('table', { name: 'Bảng chấm công nhân sự' });
    const tuanAttRow = within(attTable).getByText('Nguyễn Minh Tuấn').closest('tr');
    expect(tuanAttRow).not.toBeNull();
    expect(tuanAttRow?.textContent).toContain('Nghỉ phép');
    expect(tuanAttRow?.textContent).toContain('NP-1005');
    expect(document.body.textContent ?? '').not.toMatch(FORBIDDEN);
  });

  it('renders Tổng quan (/org?muc=tong-quan) with live Attendance and Leave summary metrics', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 10, 17, 9, 30, 0));
    mockSearchParams = new URLSearchParams('muc=tong-quan');

    renderWithTheme(<QhrmDirectory me={me('DIRECTOR', 'u-0')} />);
    expect(await screen.findByRole('heading', { name: 'Tổng quan nhân sự' })).toBeInTheDocument();
    expect(screen.getByText('Hiện diện hôm nay')).toBeInTheDocument();
    expect(screen.getByText('Đơn phép chờ duyệt')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Chấm công hôm nay' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Đơn nghỉ phép chờ duyệt' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Cơ cấu nhân sự theo phòng ban' })).toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(FORBIDDEN);
  });
});

describe('QHRM Astryx UI migration verification', () => {
  const orgUsers: OrgUser[] = USERS.map((u) => ({
    ...u,
    role: u.role as MeResponse['role'],
  }));

  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === '/api/org/departments' && init?.method === 'POST') {
          const body = JSON.parse(String(init.body));
          return json(201, {
            id: 'd-new',
            name: body.name,
            managerId: body.managerId ?? null,
          });
        }
        if (url === '/api/org/departments') return json(200, DEPARTMENTS);
        if (url === '/api/org/hrm/org-chart') {
          return json(200, {
            departments: [
              {
                id: 'd-1',
                name: 'Phòng Kỹ thuật',
                managerName: 'Trần Thị Lan',
                members: [
                  {
                    id: 'u-0',
                    name: 'Phạm Bảo Châu',
                    email: 'baochau@qsystem.vn',
                    role: 'DIRECTOR',
                    jobTitle: 'Giám đốc',
                    avatarUrl: null,
                  },
                ],
              },
            ],
            unassigned: [],
          });
        }
        if (url === '/api/org/leaves') return json(200, []);
        if (url === '/api/org/users' && init?.method === 'POST') {
          const body = JSON.parse(String(init.body));
          return json(201, {
            id: 'u-new',
            email: body.email,
            name: body.name,
            role: body.role ?? 'EMPLOYEE',
            departmentId: body.departmentId ?? null,
            reportsToId: body.reportsToId ?? null,
          });
        }
        if (url === '/api/org/users') return json(200, USERS);
        return json(404, { code: 'NOT_FOUND', message: 'unknown route' });
      }),
    );
  });

  it('renders QhrmDirectory with Astryx Table, MoreMenu, Dialog, and zero legacy classes', async () => {
    const user = userEvent.setup();
    const { container } = renderWithTheme(<QhrmDirectory me={me('DIRECTOR', 'u-0')} />);

    expect(await screen.findByRole('heading', { name: 'Nhân sự · Toàn công ty' })).toBeInTheDocument();
    expect(container.querySelector('[class*="qx-"], [class*="qs-"], [class*="hr-"]')).toBeNull();
    expect(container.querySelectorAll('select')).toHaveLength(0);

    const headers = screen
      .getAllByRole('columnheader')
      .map((cell) => cell.textContent)
      .filter(Boolean);
    expect(headers).toEqual(['Nhân sự', 'Chức danh', 'Phòng ban', 'Quản lý', 'Trạng thái']);

    // Filter by department
    await user.click(screen.getByRole('button', { name: /Phòng Sản phẩm/ }));
    expect(screen.getByRole('heading', { name: 'Nhân sự · Phòng Sản phẩm' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Toàn công ty/ }));

    // Open MoreMenu -> Hồ sơ nhân sự Dialog
    await user.click(screen.getByRole('button', { name: 'Thao tác với Phạm Bảo Châu' }));
    const openRowMenu = document.querySelector<HTMLElement>('[data-astryx-layer-root][data-popover-open="true"]');
    expect(openRowMenu).not.toBeNull();
    await user.click(within(openRowMenu!).getByRole('menuitem', { name: 'Xem thông tin nhanh' }));
    const detailDialog = await screen.findByRole('dialog');
    expect(within(detailDialog).getByText('Giám đốc')).toBeInTheDocument();
    await user.click(within(detailDialog).getAllByRole('button', { name: /Đóng/ })[0]!);

    // Open CreateUserModal -> verify focus-first-invalid and Vietnamese role options
    await user.click(screen.getByRole('button', { name: /Thêm nhân sự/ }));
    const createDialog = await screen.findByRole('dialog');
    expect(document.querySelectorAll('select')).toHaveLength(0);

    await user.click(within(createDialog).getByRole('button', { name: 'Tạo nhân sự' }));
    expect(within(createDialog).getByLabelText(/Họ và tên/)).toHaveFocus();

    const roleCombobox = within(createDialog).getByRole('combobox', { name: 'Vai trò truy cập' });
    await user.click(roleCombobox);
    const listbox = await screen.findByRole('listbox', { name: 'Vai trò truy cập' });
    expect(within(listbox).getByRole('option', { name: 'Nhân viên' })).toBeInTheDocument();
    expect(within(listbox).getByRole('option', { name: 'Quản lý' })).toBeInTheDocument();
    expect(within(listbox).getByRole('option', { name: 'Giám đốc' })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.type(within(createDialog).getByLabelText(/Họ và tên/), 'Lê Minh Khôi');
    await user.type(within(createDialog).getByLabelText(/Email/), 'khoi@qsystem.vn');
    await user.type(
      within(createDialog).getByLabelText(/Mật khẩu tạm/, { selector: 'input' }),
      'Secret-1234!',
    );
    await user.click(within(createDialog).getByRole('button', { name: 'Tạo nhân sự' }));

    const table = await screen.findByRole('table');
    expect(await within(table).findByText('Lê Minh Khôi')).toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(FORBIDDEN);
  });

  it('renders QhrmAttendance with Astryx Table, Selector filters, and DetailDrawer without aria-selected on tr', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 10, 17, 8, 15, 0));
    const user = userEvent.setup();
    const seedLeaves = buildSeedLeaves(orgUsers, DEPARTMENTS, 'u-1', false);
    const seedAttendance = buildSeedAttendance(orgUsers, DEPARTMENTS, seedLeaves, 'u-1');
    const onUpdateRecord = vi.fn();

    const { container } = renderWithTheme(
      <QhrmAttendance
        me={me('EMPLOYEE', 'u-1')}
        users={orgUsers}
        departments={DEPARTMENTS}
        records={seedAttendance}
        onCheckIn={vi.fn()}
        onCheckOut={vi.fn()}
        onUpdateRecord={onUpdateRecord}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Chấm công' })).toBeInTheDocument();
    expect(container.querySelector('[class*="qx-"], [class*="qs-"], [class*="hr-"]')).toBeNull();
    expect(container.querySelectorAll('select')).toHaveLength(0);
    expect(container.querySelectorAll('tr[aria-selected]')).toHaveLength(0);

    const table = screen.getByRole('table', { name: 'Bảng chấm công nhân sự' });
    await user.click(within(table).getByRole('button', { name: 'Nguyễn Minh Tuấn' }));

    const drawer = screen.getByRole('region', { name: 'Nguyễn Minh Tuấn' });
    const noteBox = within(drawer).getByLabelText('Ghi chú');
    await user.clear(noteBox);
    await user.type(noteBox, 'Hoàn thành sprint Q4');
    await user.click(within(drawer).getByRole('button', { name: 'Lưu cập nhật' }));
    expect(onUpdateRecord).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ note: 'Hoàn thành sprint Q4' }),
    );
    await user.click(within(drawer).getByRole('button', { name: 'Đóng chi tiết' }));
    expect(screen.queryByRole('region', { name: 'Nguyễn Minh Tuấn' })).toBeNull();
  });

  it('renders QhrmLeave with Astryx TabList, Table, DetailDrawer, and CreateLeaveModal/Reject Dialog validation', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 10, 17, 9, 0, 0));
    const user = userEvent.setup();
    const seedLeaves = buildSeedLeaves(orgUsers, DEPARTMENTS, 'u-1', false);
    const balances = computeLeaveBalances(orgUsers, DEPARTMENTS, seedLeaves);
    const onCreateLeave = vi.fn();
    const onApproveLeave = vi.fn();
    const onRejectLeave = vi.fn();

    const { container } = renderWithTheme(
      <QhrmLeave
        me={me('DIRECTOR', 'u-0')}
        users={orgUsers}
        leaves={seedLeaves}
        balances={balances}
        isSampleMode={false}
        onCreateLeave={onCreateLeave}
        onApproveLeave={onApproveLeave}
        onRejectLeave={onRejectLeave}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Nghỉ phép' })).toBeInTheDocument();
    expect(container.querySelector('[class*="qx-"], [class*="qs-"], [class*="hr-"]')).toBeNull();
    expect(container.querySelectorAll('select')).toHaveLength(0);
    expect(container.querySelectorAll('tr[aria-selected]')).toHaveLength(0);

    // Tabs filter works
    await user.click(screen.getByRole('tab', { name: /Chờ duyệt/ }));
    const leaveTable = screen.getByRole('table', { name: 'Danh sách đơn xin nghỉ phép' });
    expect(within(leaveTable).getByText('NP-1002')).toBeInTheDocument();

    // Reject modal validation focuses reason
    await user.click(screen.getByRole('button', { name: 'Từ chối đơn NP-1002' }));
    const rejectDialog = await screen.findByRole('dialog');
    await user.click(within(rejectDialog).getByRole('button', { name: 'Xác nhận từ chối' }));
    const rejectReason = within(rejectDialog).getByLabelText(/Lý do từ chối/);
    expect(rejectReason).toHaveFocus();
    expect(await within(rejectDialog).findByText('Vui lòng nhập lý do từ chối đơn.')).toBeInTheDocument();
    await user.type(rejectReason, 'Cần hoàn tất bàn giao');
    await user.click(within(rejectDialog).getByRole('button', { name: 'Xác nhận từ chối' }));
    expect(onRejectLeave).toHaveBeenCalledWith('leave-seed-np-1002', 'Phạm Bảo Châu', 'Cần hoàn tất bàn giao');

    // CreateLeaveModal validation focuses reason when empty
    await user.click(screen.getByRole('button', { name: /Gửi đơn nghỉ phép/ }));
    const createDialog = await screen.findByRole('dialog');
    await user.click(within(createDialog).getByRole('button', { name: 'Gửi đơn nghỉ phép' }));
    const leaveReason = within(createDialog).getByLabelText(/Lý do nghỉ phép/);
    expect(leaveReason).toHaveFocus();
    await user.type(leaveReason, 'Nghỉ phép cá nhân');
    await user.click(within(createDialog).getByRole('button', { name: 'Gửi đơn nghỉ phép' }));
    expect(onCreateLeave).toHaveBeenCalledTimes(1);
  });

  it('renders QhrmOverview and standalone CreateUserModal/CreateLeaveModal cleanly without legacy classes', () => {
    const seedLeaves = buildSeedLeaves(orgUsers, DEPARTMENTS, 'u-1', false);
    const seedAttendance = buildSeedAttendance(orgUsers, DEPARTMENTS, seedLeaves, 'u-1');

    const { container } = renderWithTheme(
      <>
        <QhrmOverview
          totalStaffStat={4}
          departments={DEPARTMENTS}
          users={orgUsers}
          attendance={seedAttendance}
          leaves={seedLeaves}
          canManage
          isSampleMode={false}
          extraDeptCounts={{}}
          onCreateUser={vi.fn()}
        />
        <CreateUserModal
          open={false}
          onOpenChange={vi.fn()}
          me={me('DIRECTOR', 'u-0')}
          departments={DEPARTMENTS}
          onCreated={vi.fn()}
        />
        <CreateLeaveModal
          open={false}
          onOpenChange={vi.fn()}
          me={me('EMPLOYEE', 'u-1')}
          users={orgUsers}
          remainingAnnualDays={10}
          onSubmit={vi.fn()}
        />
      </>,
    );

    expect(screen.getByRole('heading', { name: 'Tổng quan nhân sự' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Chấm công hôm nay' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Đơn nghỉ phép chờ duyệt' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Cơ cấu nhân sự theo phòng ban' })).toBeInTheDocument();
    expect(screen.getByText('Tổng nhân sự')).toBeInTheDocument();
    expect(screen.getAllByText(/\(\d+%\)/).length).toBeGreaterThanOrEqual(1);
    expect(container.querySelector('[class*="qx-"], [class*="qs-"], [class*="hr-"]')).toBeNull();
  });

  it('renders QhrmAnalytics with AccurateDonutChart for contracts, grade distribution, and chronological payroll chart', async () => {
    const dashboardPayload: HrmAnalyticsDashboard = {
      month: '2026-11',
      generatedAt: '2026-11-17T08:00:00.000Z',
      headcount: {
        total: 10,
        active: 9,
        suspended: 1,
        deactivated: 0,
        pendingDeletion: 0,
        legalHoldCount: 0,
      },
      byDepartment: [
        { departmentId: 'd-1', departmentName: 'Phòng Kỹ thuật', count: 6, pct: 60 },
        { departmentId: 'd-2', departmentName: 'Phòng Sản phẩm', count: 4, pct: 40 },
      ],
      contracts: {
        activeTotal: 8,
        byType: {
          INDEFINITE: 4,
          FIXED_TERM: 2,
          PROBATION: 2,
          SEASONAL: 0,
        },
        expiringSoon30Days: [],
      },
      attendanceAndLeave: {
        month: '2026-11',
        presentRecords: 180,
        lateRecords: 5,
        approvedOtHours: 24,
        otWeightedHours: 36,
        pendingLeaves: 2,
        approvedLeaves: 4,
      },
      payroll: {
        month: '2026-11',
        current: {
          month: '2026-11',
          status: 'FINALIZED',
          headcount: 10,
          totalGrossVnd: 240_000_000,
          totalNetVnd: 205_000_000,
          totalEmployerIns: 40_000_000,
          totalPitTaxVnd: 12_000_000,
        },
        history: [
          {
            month: '2026-11',
            status: 'FINALIZED',
            headcount: 10,
            totalGrossVnd: 240_000_000,
            totalNetVnd: 205_000_000,
            totalEmployerIns: 40_000_000,
            totalPitTaxVnd: 12_000_000,
          },
          {
            month: '2026-10',
            status: 'FINALIZED',
            headcount: 10,
            totalGrossVnd: 220_000_000,
            totalNetVnd: 190_000_000,
            totalEmployerIns: 38_000_000,
            totalPitTaxVnd: 11_000_000,
          },
        ],
      },
      recruitment: {
        openJobs: 2,
        totalJobs: 3,
        totalCandidates: 12,
        hiredCount: 1,
        stageCounts: {
          APPLIED: 5,
          SCREENING: 3,
          INTERVIEW: 2,
          OFFER: 1,
          HIRED: 1,
          REJECTED: 0,
        },
        activeOnboardingPlans: 1,
        completedOnboardingPlans: 2,
        avgOnboardingProgressPct: 80,
      },
      performanceAndTraining: {
        latestCycleName: 'Đánh giá Q4/2026',
        latestCyclePeriod: '2026-Q4',
        totalReviews: 10,
        finalizedReviews: 8,
        avgFinalScore: 4.2,
        gradeDistribution: { A: 3, B: 5, C: 2, D: 0 },
        openCourses: 2,
        totalCourses: 4,
        totalEnrollments: 12,
        certificatesIssued: 6,
      },
      retention: {
        trashedPostsCount: 1,
        expiredTrashCount: 0,
        pendingAccountDeletions: 0,
        legalHoldUsersCount: 0,
      },
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify(dashboardPayload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    renderWithTheme(<QhrmAnalytics me={me('DIRECTOR', 'u-0')} />);

    expect(await screen.findByText('HĐ hiệu lực')).toBeInTheDocument();
    expect(screen.getByText('4 (50%)')).toBeInTheDocument();
    expect(screen.getAllByText('2 (25%)')).toHaveLength(2);
    expect(screen.getByText('A')).toBeInTheDocument();
    expect(screen.getByText('3 nhân sự (30%)')).toBeInTheDocument();
    expect(screen.getByLabelText('Biểu đồ cột quỹ lương Gross theo kỳ')).toBeInTheDocument();
    expect(screen.getByText('220tr')).toBeInTheDocument();
    expect(screen.getByText('240tr')).toBeInTheDocument();
  });

  it('renders dedicated Phòng ban workspace distinct from Danh bạ nhân sự with org chart switch and directory handoff', async () => {
    mockSearchParams = new URLSearchParams('muc=phong-ban');
    const user = userEvent.setup();
    renderWithTheme(<QhrmDirectory me={me('DIRECTOR', 'u-0')} />);

    expect(await screen.findByRole('heading', { name: 'Phòng ban' })).toBeInTheDocument();

    // Department management table has department-centric columns (not employee directory columns)
    const headers = screen
      .getAllByRole('columnheader')
      .map((cell) => cell.textContent)
      .filter(Boolean);
    expect(headers).toEqual(['Phòng ban', 'Trưởng phòng', 'Quy mô', 'Nhân lực hôm nay']);

    const table = screen.getByRole('table');
    expect(within(table).getByText('Phòng Kỹ thuật')).toBeInTheDocument();
    expect(within(table).getByText('Trần Thị Lan')).toBeInTheDocument();
    expect(within(table).getByText('Phòng Sản phẩm')).toBeInTheDocument();
    expect(within(table).getByText('Chưa phân công')).toBeInTheDocument();

    // Create department modal works via POST /api/org/departments
    await user.click(screen.getByRole('button', { name: /Thêm phòng ban/ }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Tên phòng ban/), 'Phòng Vận hành');
    await user.click(within(dialog).getByRole('button', { name: 'Tạo phòng ban' }));
    expect(await within(screen.getByRole('table')).findByText('Phòng Vận hành')).toBeInTheDocument();

    // Switch to Sơ đồ tổ chức view via SegmentedControl and back to Danh sách
    await user.click(screen.getByRole('radio', { name: 'Sơ đồ tổ chức' }));
    expect(await screen.findByText('Phạm Bảo Châu')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Danh sách' }));

    // Selecting a department row opens detail drawer with "Mở trong Danh bạ" handoff
    await user.click(within(screen.getByRole('table')).getByText('Phòng Kỹ thuật'));
    const openDirBtn = await screen.findByRole('button', { name: 'Mở trong Danh bạ' });
    await user.click(openDirBtn);
    expect(mockPush).toHaveBeenCalledWith('/org?departmentId=d-1');
    expect(await screen.findByRole('heading', { name: 'Nhân sự · Phòng Kỹ thuật' })).toBeInTheDocument();
  });
});
