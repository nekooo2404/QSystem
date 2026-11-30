import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MyTasksView } from '../src/components/qtask/MyTasksView';
import { QTaskWorkspace } from '../src/components/qtask/QTaskWorkspace';
import { ToastRegion, dismissToast } from '../src/components/ui';
import * as tasksAdapter from '../src/lib/adapters/tasks.adapter';
import type { Task, TaskChecklistItem } from '../src/lib/adapters/tasks.adapter';
import { ThemeProvider } from '../src/lib/theme';

let searchParams = new URLSearchParams();
const replace = vi.fn((href: string) => {
  searchParams = new URLSearchParams(href.split('?')[1] ?? '');
});

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ replace, push: vi.fn() }),
  useSearchParams: () => searchParams,
}));

vi.mock('../src/lib/adapters/tasks.adapter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/adapters/tasks.adapter')>();
  return {
    ...actual,
    listTasks: vi.fn(),
    listTasksPage: vi.fn(),
    createTask: vi.fn(),
    updateTaskStatus: vi.fn(),
    listTaskChecklist: vi.fn(),
    addTaskChecklistItem: vi.fn(),
    updateTaskChecklistItem: vi.fn(),
    deleteTaskChecklistItem: vi.fn(),
    convertChecklistItemToSubtask: vi.fn(),
    listTaskSubtasks: vi.fn(),
  };
});

const BASE_TASKS: Task[] = [
  {
    id: 'local-CV-1042',
    code: 'CV-1042',
    title: 'Rà soát danh sách chi nhánh quý 4',
    assigneeId: 'u-1',
    assigneeName: 'Nguyễn Minh Tuấn',
    dueDate: '2099-11-20',
    departmentId: 'd-1',
    status: 'Đang làm',
    version: 2,
    priority: 'Ưu tiên cao',
    checklistDone: 1,
    checklistTotal: 2,
    progress: 50,
    subtaskDoneCount: 0,
    subtaskCount: 1,
  },
  {
    id: 'local-CV-1039',
    code: 'CV-1039',
    title: 'Hoàn thiện báo giá khách hàng mới',
    assigneeId: 'u-2',
    assigneeName: 'Lê Hoàng Nam',
    dueDate: '2026-11-12',
    departmentId: 'd-1',
    status: 'Đang làm',
    isOverdue: true,
    version: 1,
    priority: 'Trung bình',
    parentTaskId: 'local-CV-1042',
  },
];

const INITIAL_CHECKLIST: TaskChecklistItem[] = [
  {
    id: 'chk-1',
    taskId: 'local-CV-1042',
    title: 'Đối chiếu danh sách miền Bắc',
    isDone: true,
    position: 0,
    convertedTaskId: null,
  },
  {
    id: 'chk-2',
    taskId: 'local-CV-1042',
    title: 'Xác minh địa chỉ kho miền Nam',
    isDone: false,
    position: 1,
    convertedTaskId: null,
  },
];

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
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

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
  searchParams = new URLSearchParams();
  replace.mockClear();
  window.localStorage.clear();
  dismissToast();

  vi.mocked(tasksAdapter.createTask).mockReset();
  vi.mocked(tasksAdapter.updateTaskStatus).mockReset();
  vi.mocked(tasksAdapter.listTaskChecklist).mockReset();
  vi.mocked(tasksAdapter.addTaskChecklistItem).mockReset();
  vi.mocked(tasksAdapter.updateTaskChecklistItem).mockReset();
  vi.mocked(tasksAdapter.deleteTaskChecklistItem).mockReset();
  vi.mocked(tasksAdapter.convertChecklistItemToSubtask).mockReset();
  vi.mocked(tasksAdapter.listTaskSubtasks).mockReset();

  vi.mocked(tasksAdapter.listTasks).mockResolvedValue(BASE_TASKS.map((t) => ({ ...t })));
  vi.mocked(tasksAdapter.listTasksPage).mockResolvedValue({
    items: BASE_TASKS.map((t) => ({ ...t })),
    total: BASE_TASKS.length,
    page: 1,
    pageSize: 50,
  });
  vi.mocked(tasksAdapter.listTaskChecklist).mockImplementation(async (taskId) =>
    taskId === 'local-CV-1042' ? INITIAL_CHECKLIST.map((item) => ({ ...item })) : [],
  );
  vi.mocked(tasksAdapter.listTaskSubtasks).mockImplementation(async (taskId) =>
    taskId === 'local-CV-1042'
      ? BASE_TASKS.filter((t) => t.parentTaskId === 'local-CV-1042').map((t) => ({ ...t }))
      : [],
  );
  vi.mocked(tasksAdapter.updateTaskStatus).mockImplementation(async (id, status, version) => {
    const base = BASE_TASKS.find((t) => t.id === id) ?? BASE_TASKS[0]!;
    return {
      ...base,
      status,
      isOverdue: status === 'Hoàn thành' ? false : base.isOverdue,
      version: typeof version === 'number' ? version + 1 : 1,
    };
  });

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/me') {
        return json({
          id: 'u-1',
          email: 'minhtuan@qsystem.vn',
          name: 'Nguyễn Minh Tuấn',
          role: 'MANAGER',
          departmentId: 'd-1',
          managedDepartmentIds: ['d-1'],
        });
      }
      if (url === '/api/org/departments') return json([{ id: 'd-1', name: 'Phòng Kỹ thuật' }]);
      if (url === '/api/org/users') {
        return json([
          { id: 'u-1', name: 'Nguyễn Minh Tuấn' },
          { id: 'u-2', name: 'Lê Hoàng Nam' },
        ]);
      }
      if (url === '/api/org/work-packages') return json([]);
      if (url.startsWith('/api/org/tasks')) {
        return json({ items: BASE_TASKS, total: BASE_TASKS.length, page: 1, pageSize: 50 });
      }
      return json({ ok: true });
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  dismissToast();
});

describe('QTask interactive checklists, subtask promotion & hierarchy drawer integration', () => {
  it('exposes only 4 canonical states in TaskDetailDrawer status Selector and renders Quá hạn badge when overdue', async () => {
    const user = userEvent.setup();
    renderWithTheme(<QTaskWorkspace />);

    await screen.findByText('CV-1039');
    await user.click(screen.getByRole('button', { name: 'Hoàn thiện báo giá khách hàng mới' }));

    const drawer = screen.getByRole('region', { name: 'Hoàn thiện báo giá khách hàng mới' });
    expect(within(drawer).getByText('Quá hạn')).toBeInTheDocument();

    const statusSelector = within(drawer).getByRole('combobox', { name: 'Trạng thái' });
    await user.click(statusSelector);

    const listbox = await screen.findByRole('listbox', { name: 'Trạng thái' });
    const options = within(listbox).getAllByRole('option');
    expect(options.map((opt) => opt.textContent?.trim())).toEqual([
      'Cần làm',
      'Đang làm',
      'Chờ duyệt',
      'Hoàn thành',
    ]);
    expect(within(listbox).queryByRole('option', { name: 'Quá hạn' })).toBeNull();
  });

  it('loads checklist, guards IME Enter composition, validates blank submit with focus, and syncs add/toggle/delete stats to workspace row', async () => {
    const user = userEvent.setup();
    vi.mocked(tasksAdapter.addTaskChecklistItem).mockResolvedValueOnce({
      ok: true,
      item: {
        id: 'chk-3',
        taskId: 'local-CV-1042',
        title: 'Tổng hợp biên bản kiểm kê',
        isDone: false,
        position: 2,
        convertedTaskId: null,
      },
      checklistDone: 1,
      checklistTotal: 3,
      progress: 33,
    });
    vi.mocked(tasksAdapter.updateTaskChecklistItem).mockResolvedValueOnce({
      ok: true,
      item: {
        id: 'chk-3',
        taskId: 'local-CV-1042',
        title: 'Tổng hợp biên bản kiểm kê',
        isDone: true,
        position: 2,
        convertedTaskId: null,
      },
      checklistDone: 2,
      checklistTotal: 3,
      progress: 67,
    });
    vi.mocked(tasksAdapter.deleteTaskChecklistItem).mockResolvedValueOnce({
      ok: true,
      id: 'chk-2',
      checklistDone: 2,
      checklistTotal: 2,
      progress: 100,
    });

    const { container } = renderWithTheme(<QTaskWorkspace />);
    await screen.findByText('CV-1042');
    await user.click(screen.getByRole('button', { name: 'Rà soát danh sách chi nhánh quý 4' }));

    const drawer = screen.getByRole('region', { name: 'Rà soát danh sách chi nhánh quý 4' });
    const checklistSection = await within(drawer).findByRole('region', { name: 'Bảng kiểm' });
    expect(tasksAdapter.listTaskChecklist).toHaveBeenCalledWith('local-CV-1042');

    // Items rendered in a group (never ul/li around checkboxes)
    const itemGroup = within(checklistSection).getByRole('group', {
      name: 'Danh sách mục kiểm tra',
    });
    expect(itemGroup.tagName).toBe('DIV');
    expect(itemGroup.querySelector('ul, li')).toBeNull();
    expect(
      await within(itemGroup).findByRole('checkbox', { name: 'Đối chiếu danh sách miền Bắc' }),
    ).toBeChecked();
    expect(
      within(itemGroup).getByRole('checkbox', { name: 'Xác minh địa chỉ kho miền Nam' }),
    ).not.toBeChecked();
    expect(within(checklistSection).getByText('1/2 · 50%')).toBeInTheDocument();
    expect(within(checklistSection).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');

    // Blank submit validation + focus
    const addInput = within(checklistSection).getByRole('textbox', {
      name: 'Thêm mục bảng kiểm',
    });
    const addBtn = within(checklistSection).getByRole('button', { name: 'Thêm mục' });
    await user.click(addBtn);
    expect(
      within(checklistSection).getByText('Vui lòng nhập nội dung mục kiểm tra.'),
    ).toBeInTheDocument();
    expect(addInput).toHaveFocus();
    expect(tasksAdapter.addTaskChecklistItem).not.toHaveBeenCalled();

    // Typing clears validation error; IME composition Enter must NOT submit
    await user.type(addInput, 'Tổng hợp biên bản kiểm kê');
    expect(
      within(checklistSection).queryByText('Vui lòng nhập nội dung mục kiểm tra.'),
    ).toBeNull();

    const composingEvent = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
      isComposing: true,
    });
    addInput.dispatchEvent(composingEvent);
    expect(composingEvent.defaultPrevented).toBe(true);
    expect(tasksAdapter.addTaskChecklistItem).not.toHaveBeenCalled();

    const keyCode229Event = new KeyboardEvent('keydown', {
      key: 'Enter',
      keyCode: 229,
      bubbles: true,
      cancelable: true,
    });
    addInput.dispatchEvent(keyCode229Event);
    expect(keyCode229Event.defaultPrevented).toBe(true);
    expect(tasksAdapter.addTaskChecklistItem).not.toHaveBeenCalled();

    // Submit valid item -> updates checklist & syncs 1/3 to workspace row
    await user.click(addBtn);
    await waitFor(() =>
      expect(tasksAdapter.addTaskChecklistItem).toHaveBeenCalledWith(
        'local-CV-1042',
        'Tổng hợp biên bản kiểm kê',
      ),
    );
    expect(addInput).toHaveValue('');
    expect(within(checklistSection).getByText('1/3 · 33%')).toBeInTheDocument();
    const parentRow = screen.getByText('CV-1042').closest('tr')!;
    expect(within(parentRow).getByText('1/3')).toBeInTheDocument();

    // Toggle newly added checkbox -> 2/3 · 67%
    await user.click(
      within(itemGroup).getByRole('checkbox', { name: 'Tổng hợp biên bản kiểm kê' }),
    );
    await waitFor(() =>
      expect(tasksAdapter.updateTaskChecklistItem).toHaveBeenCalledWith(
        'local-CV-1042',
        'chk-3',
        { isDone: true },
      ),
    );
    expect(within(checklistSection).getByText('2/3 · 67%')).toBeInTheDocument();
    expect(within(parentRow).getByText('2/3')).toBeInTheDocument();

    // Delete unchecked item chk-2 -> 2/2 · 100%
    await user.click(
      within(itemGroup).getByRole('button', {
        name: 'Xóa mục kiểm tra: Xác minh địa chỉ kho miền Nam',
      }),
    );
    await waitFor(() =>
      expect(tasksAdapter.deleteTaskChecklistItem).toHaveBeenCalledWith('local-CV-1042', 'chk-2'),
    );
    expect(within(checklistSection).getByText('2/2 · 100%')).toBeInTheDocument();
    expect(within(checklistSection).getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '100',
    );
    expect(within(parentRow).getByText('2/2')).toBeInTheDocument();
    expect(container.querySelectorAll('select')).toHaveLength(0);
  });

  it('promotes a checklist item to a subtask in one click, updates subtasks & workspace, and navigates via Mở việc con without double-posting', async () => {
    const user = userEvent.setup();
    vi.mocked(tasksAdapter.convertChecklistItemToSubtask).mockResolvedValueOnce({
      ok: true,
      item: {
        id: 'chk-2',
        taskId: 'local-CV-1042',
        title: 'Xác minh địa chỉ kho miền Nam',
        isDone: true,
        position: 1,
        convertedTaskId: 'sub-CV-1088',
      },
      subtask: {
        id: 'sub-CV-1088',
        code: 'CV-1088',
        title: 'Xác minh địa chỉ kho miền Nam',
        assigneeId: 'u-1',
        assigneeName: 'Nguyễn Minh Tuấn',
        dueDate: '2099-11-20',
        departmentId: 'd-1',
        status: 'Cần làm',
        priority: 'Ưu tiên cao',
        parentTaskId: 'local-CV-1042',
      },
      checklistDone: 2,
      checklistTotal: 2,
      progress: 100,
    });
    vi.mocked(tasksAdapter.listTaskChecklist).mockImplementation(async (taskId) =>
      taskId === 'local-CV-1042' ? INITIAL_CHECKLIST.map((item) => ({ ...item })) : [],
    );

    renderWithTheme(<QTaskWorkspace />);
    await screen.findByText('CV-1042');
    await user.click(screen.getByRole('button', { name: 'Rà soát danh sách chi nhánh quý 4' }));

    const drawer = screen.getByRole('region', { name: 'Rà soát danh sách chi nhánh quý 4' });
    const checklistSection = await within(drawer).findByRole('region', { name: 'Bảng kiểm' });
    const convertBtn = await within(checklistSection).findByRole('button', {
      name: 'Tách thành việc con: Xác minh địa chỉ kho miền Nam',
    });

    await user.click(convertBtn);
    await waitFor(() =>
      expect(tasksAdapter.convertChecklistItemToSubtask).toHaveBeenCalledWith(
        'local-CV-1042',
        'chk-2',
      ),
    );
    expect(
      await screen.findByRole('status', { name: 'Đã tách mục thành việc con CV-1088' }),
    ).toBeInTheDocument();

    // Convert button is replaced by Mở việc con so it cannot 409 double-post
    expect(
      within(checklistSection).queryByRole('button', {
        name: 'Tách thành việc con: Xác minh địa chỉ kho miền Nam',
      }),
    ).toBeNull();
    const openSubtaskBtn = within(checklistSection).getByRole('button', {
      name: 'Mở việc con: Xác minh địa chỉ kho miền Nam',
    });
    expect(openSubtaskBtn).toBeInTheDocument();

    // Promoted subtask appears immediately in Công việc con section and workspace table
    const subtasksSection = within(drawer).getByRole('region', { name: 'Công việc con' });
    expect(within(subtasksSection).getByText('CV-1088')).toBeInTheDocument();
    expect(within(subtasksSection).getByText('0/2')).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getByText('CV-1088')).toBeInTheDocument();

    // Clicking Mở việc con navigates drawer to CV-1088 without re-calling convertChecklistItemToSubtask
    await user.click(openSubtaskBtn);
    expect(tasksAdapter.convertChecklistItemToSubtask).toHaveBeenCalledTimes(1);
    const subDrawer = await screen.findByRole('region', {
      name: 'Xác minh địa chỉ kho miền Nam',
    });
    expect(within(subDrawer).getByText(/QTask \/ CV-1088/)).toBeInTheDocument();
    expect(
      within(subDrawer).getByRole('button', {
        name: /Công việc cha: CV-1042 · Rà soát danh sách chi nhánh quý 4/,
      }),
    ).toBeInTheDocument();
  });

  it('quick-creates a subtask with strict calendar validation, shows table hierarchy prefix, and navigates subtask <-> parent in drawer', async () => {
    const user = userEvent.setup();
    vi.mocked(tasksAdapter.createTask).mockResolvedValueOnce({
      id: 'sub-CV-1099',
      code: 'CV-1099',
      title: 'Kiểm tra chứng từ chi nhánh Đà Nẵng',
      assigneeId: 'u-2',
      assigneeName: 'Lê Hoàng Nam',
      dueDate: '2026-11-25',
      departmentId: 'd-1',
      status: 'Cần làm',
      priority: 'Ưu tiên cao',
      parentTaskId: 'local-CV-1042',
    });

    renderWithTheme(<QTaskWorkspace />);
    await screen.findByText('CV-1042');

    // Subtask CV-1039 in QTaskWorkspace table shows parent hierarchy prefix
    const existingSubRow = screen.getByText('CV-1039').closest('tr')!;
    expect(within(existingSubRow).getByText(/Việc con/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Rà soát danh sách chi nhánh quý 4' }));
    const drawer = screen.getByRole('region', { name: 'Rà soát danh sách chi nhánh quý 4' });
    const subtasksSection = await within(drawer).findByRole('region', { name: 'Công việc con' });

    // Existing subtask CV-1039 rendered with overdue badge
    expect(await within(subtasksSection).findByText('CV-1039')).toBeInTheDocument();
    expect(within(subtasksSection).getByText('Quá hạn')).toBeInTheDocument();

    // Open quick-create form
    await user.click(within(subtasksSection).getByRole('button', { name: 'Thêm việc con' }));
    const subForm = within(subtasksSection).getByRole('form', { name: 'Tạo công việc con' });

    const titleInput = within(subForm).getByLabelText(/Tên việc con/);
    const dueInput = within(subForm).getByLabelText('Ngày đến hạn');
    expect(dueInput).toHaveValue('20/11/2099');

    // Invalid calendar rollover date 31/02/2026 rejected & focuses dueInput
    await user.type(titleInput, 'Kiểm tra chứng từ chi nhánh Đà Nẵng');
    await user.clear(dueInput);
    await user.type(dueInput, '31/02/2026');
    await user.click(within(subForm).getByRole('button', { name: 'Tạo việc con' }));

    expect(within(subForm).getByText('Ngày hạn chót không hợp lệ.')).toBeInTheDocument();
    expect(dueInput).toHaveFocus();
    expect(tasksAdapter.createTask).not.toHaveBeenCalled();

    // Select assignee Lê Hoàng Nam and enter valid date 25/11/2026
    await user.clear(dueInput);
    await user.type(dueInput, '25/11/2026');
    await user.click(within(subForm).getByRole('combobox', { name: 'Người phụ trách' }));
    await user.click(await screen.findByRole('option', { name: 'Lê Hoàng Nam' }));
    await user.click(within(subForm).getByRole('button', { name: 'Tạo việc con' }));

    await waitFor(() =>
      expect(tasksAdapter.createTask).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Kiểm tra chứng từ chi nhánh Đà Nẵng',
          assigneeId: 'u-2',
          assigneeName: 'Lê Hoàng Nam',
          dueDate: '2026-11-25',
          status: 'Cần làm',
          parentTaskId: 'local-CV-1042',
        }),
      ),
    );
    expect(
      await screen.findByRole('status', { name: 'Đã tạo việc con CV-1099' }),
    ).toBeInTheDocument();

    // Newly created subtask appears in Công việc con and workspace table with hierarchy indicator
    expect(within(subtasksSection).getByText('CV-1099')).toBeInTheDocument();
    const table = screen.getByRole('table');
    const createdSubRow = within(table).getByText('CV-1099').closest('tr')!;
    expect(within(createdSubRow).getByText(/Việc con/)).toBeInTheDocument();

    // Drill into CV-1099 in the drawer, then navigate back via Công việc cha button
    await user.click(
      within(subtasksSection).getByRole('button', {
        name: 'Kiểm tra chứng từ chi nhánh Đà Nẵng',
      }),
    );
    const childDrawer = await screen.findByRole('region', {
      name: 'Kiểm tra chứng từ chi nhánh Đà Nẵng',
    });
    const parentNavBtn = within(childDrawer).getByRole('button', {
      name: 'Công việc cha: CV-1042 · Rà soát danh sách chi nhánh quý 4',
    });
    await user.click(parentNavBtn);

    expect(
      await screen.findByRole('region', { name: 'Rà soát danh sách chi nhánh quý 4' }),
    ).toBeInTheDocument();
  });

  it('supports initial status selection in CreateTaskModal and integrates checklist/subtasks in MyTasksView & QTaskOverview drawers', async () => {
    const user = userEvent.setup();
    vi.mocked(tasksAdapter.createTask).mockImplementationOnce(async (input) => ({
      id: 'created-status-1',
      code: 'CV-3010',
      title: input.title,
      assigneeId: input.assigneeId,
      assigneeName: input.assigneeName,
      dueDate: input.dueDate,
      status: input.status ?? 'Cần làm',
      priority: input.priority,
    }));

    const { unmount } = renderWithTheme(<QTaskWorkspace />);
    await screen.findByText('CV-1042');

    await user.click(screen.getByRole('button', { name: 'Giao việc' }));
    const modal = screen.getByRole('dialog', { name: 'Giao việc mới' });
    const initStatusSelector = within(modal).getByRole('combobox', { name: /Trạng thái/ });
    expect(initStatusSelector).toHaveTextContent('Cần làm');

    await user.click(initStatusSelector);
    await user.click(await screen.findByRole('option', { name: 'Chờ duyệt' }));
    await user.click(within(modal).getByRole('button', { name: 'Giao việc' }));

    await waitFor(() =>
      expect(tasksAdapter.createTask).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'Chờ duyệt',
        }),
      ),
    );
    unmount();

    // MyTasksView drawer renders Bảng kiểm & Công việc con and navigates parent <-> child
    const mineView = renderWithTheme(<MyTasksView />);
    await screen.findByText('Rà soát danh sách chi nhánh quý 4');
    await user.click(screen.getByRole('button', { name: 'Rà soát danh sách chi nhánh quý 4' }));
    const mineDrawer = screen.getByRole('region', { name: 'Rà soát danh sách chi nhánh quý 4' });
    expect(await within(mineDrawer).findByRole('region', { name: 'Bảng kiểm' })).toBeInTheDocument();
    expect(within(mineDrawer).getByRole('region', { name: 'Công việc con' })).toBeInTheDocument();
    mineView.unmount();

    // QTaskOverview (?muc=tong-quan) drawer also renders Bảng kiểm & Công việc con
    searchParams = new URLSearchParams('muc=tong-quan');
    renderWithTheme(<QTaskWorkspace />);
    await screen.findByRole(
      'heading',
      { level: 1, name: 'Tổng quan công việc' },
      { timeout: 5000 },
    );
    await user.click(screen.getByRole('button', { name: /Rà soát danh sách chi nhánh quý 4/ }));
    const overviewDrawer = screen.getByRole('region', {
      name: 'Rà soát danh sách chi nhánh quý 4',
    });
    expect(
      await within(overviewDrawer).findByRole('region', { name: 'Bảng kiểm' }),
    ).toBeInTheDocument();
    expect(
      within(overviewDrawer).getByRole('region', { name: 'Công việc con' }),
    ).toBeInTheDocument();
  });
});
