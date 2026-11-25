import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MyTasksView } from '../src/components/qtask/MyTasksView';
import { QTaskKanbanBoard } from '../src/components/qtask/QTaskKanbanBoard';
import { QTaskWorkspace } from '../src/components/qtask/QTaskWorkspace';
import { ToastRegion, dismissToast } from '../src/components/ui';
import * as tasksAdapter from '../src/lib/adapters/tasks.adapter';
import type { Task } from '../src/lib/adapters/tasks.adapter';
import { ThemeProvider } from '../src/lib/theme';

if (typeof globalThis.PointerEvent === 'undefined') {
  class JSDOMPointerEvent extends MouseEvent {
    readonly pointerId: number;
    readonly pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
      this.pointerType = init.pointerType ?? 'mouse';
    }
  }
  Object.defineProperty(globalThis, 'PointerEvent', {
    configurable: true,
    writable: true,
    value: JSDOMPointerEvent,
  });
}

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
  };
});

const KANBAN_TASKS: Task[] = [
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
    checklistTotal: 3,
    subtaskDoneCount: 1,
    subtaskCount: 2,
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
  {
    id: 'local-CV-1050',
    code: 'CV-1050',
    title: 'Phê duyệt ngân sách truyền thông',
    assigneeId: 'u-1',
    assigneeName: 'Nguyễn Minh Tuấn',
    dueDate: '2099-12-01',
    departmentId: 'd-1',
    status: 'Hoàn thành',
    version: 4,
    priority: 'Thấp',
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
  delete document.documentElement.dataset.kanbanDragging;
  vi.mocked(tasksAdapter.createTask).mockReset();
  vi.mocked(tasksAdapter.updateTaskStatus).mockReset();
  vi.mocked(tasksAdapter.listTasks).mockResolvedValue(KANBAN_TASKS.map((t) => ({ ...t })));
  vi.mocked(tasksAdapter.listTasksPage).mockResolvedValue({
    items: KANBAN_TASKS.map((t) => ({ ...t })),
    total: KANBAN_TASKS.length,
    page: 1,
    pageSize: 50,
  });
  vi.mocked(tasksAdapter.updateTaskStatus).mockImplementation(async (id, status, version) => {
    const base = KANBAN_TASKS.find((t) => t.id === id) ?? KANBAN_TASKS[0]!;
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
      if (url.startsWith('/api/org/tasks')) return json({ items: KANBAN_TASKS, total: KANBAN_TASKS.length, page: 1, pageSize: 50 });
      return json({ ok: true });
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  dismissToast();
  delete document.documentElement.dataset.kanbanDragging;
});

describe('QTask Kanban board & view mode switchers', () => {
  it('switches Bảng -> Thẻ -> Kanban in QTaskWorkspace, keeps 4 tabs, and renders 4 canonical columns with overdue & checklist/subtask metadata', async () => {
    const user = userEvent.setup();
    const { container } = renderWithTheme(<QTaskWorkspace />);

    await screen.findByText('CV-1042');
    expect(screen.getAllByRole('tab')).toHaveLength(4);

    // Table mode shows overdue badge alongside status badge and compact checklist/subtask metadata
    const viewPanel = screen.getByRole('tabpanel');
    expect(within(viewPanel).getByText('Quá hạn')).toBeInTheDocument();
    expect(within(viewPanel).getByText(/1\/3/)).toBeInTheDocument();
    expect(within(viewPanel).getByText(/1\/2 việc con/)).toBeInTheDocument();

    const modeGroup = screen.getByRole('radiogroup', { name: 'Chế độ hiển thị' });
    expect(within(modeGroup).getByRole('radio', { name: 'Bảng' })).toHaveAttribute('aria-checked', 'true');

    // Switch to Thẻ
    await user.click(within(modeGroup).getByRole('radio', { name: 'Thẻ' }));
    expect(within(modeGroup).getByRole('radio', { name: 'Thẻ' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByRole('table')).toBeNull();
    expect(within(screen.getByRole('tabpanel')).getByText('Quá hạn')).toBeInTheDocument();

    // Switch to Kanban
    await user.click(within(modeGroup).getByRole('radio', { name: 'Kanban' }));
    expect(within(modeGroup).getByRole('radio', { name: 'Kanban' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getAllByRole('tab')).toHaveLength(4);

    // Exact 4 canonical columns in order, never 'Quá hạn' as a column
    const columns = container.querySelectorAll('[data-kanban-column]');
    expect(Array.from(columns).map((el) => el.getAttribute('data-kanban-column'))).toEqual([
      'Cần làm',
      'Đang làm',
      'Chờ duyệt',
      'Hoàn thành',
    ]);

    const todoCol = screen.getByRole('region', { name: 'Cột Cần làm' });
    const doingCol = screen.getByRole('region', { name: 'Cột Đang làm' });
    const reviewCol = screen.getByRole('region', { name: 'Cột Chờ duyệt' });
    const doneCol = screen.getByRole('region', { name: 'Cột Hoàn thành' });

    expect(within(todoCol).getByText('Chưa có công việc')).toBeInTheDocument();
    expect(within(reviewCol).getByText('Chưa có công việc')).toBeInTheDocument();
    expect(within(doingCol).getByText('CV-1042')).toBeInTheDocument();
    expect(within(doingCol).getByText('CV-1039')).toBeInTheDocument();
    expect(within(doneCol).getByText('CV-1050')).toBeInTheDocument();

    // Overdue badge + checklist + subtask + child badge
    expect(within(doingCol).getByText('Quá hạn')).toBeInTheDocument();
    expect(within(doingCol).getByText('1/3 mục')).toBeInTheDocument();
    expect(within(doingCol).getByText('1/2 việc con')).toBeInTheDocument();
    expect(within(doingCol).getByText('Việc con')).toBeInTheDocument();

    // Zero native selects, zero legacy classes, zero raw jargon
    expect(container.querySelectorAll('select')).toHaveLength(0);
    expect(container.querySelector('[class*="qx-"], [class*="qs-"], [class*="qtk-"]')).toBeNull();
    expect(document.body.textContent ?? '').not.toMatch(
      /\b(4W|WHO|WHAT|WHEN|WHERE|Audit trail|Presign|DIRECTOR|MANAGER|EMPLOYEE)\b/,
    );
  });

  it('switches Bảng -> Thẻ -> Kanban in MyTasksView while keeping default ul[role="tabpanel"] and supporting Cần làm / Quá hạn filters', async () => {
    const user = userEvent.setup();
    vi.mocked(tasksAdapter.listTasks).mockResolvedValueOnce([
      ...KANBAN_TASKS.map((t) => ({ ...t, assigneeId: 'u-1' })),
      {
        id: 'local-CV-1060',
        code: 'CV-1060',
        title: 'Soạn thảo kế hoạch đào tạo mới',
        assigneeId: 'u-1',
        assigneeName: 'Nguyễn Minh Tuấn',
        dueDate: '2099-11-28',
        departmentId: 'd-1',
        status: 'Cần làm',
        priority: 'Trung bình',
      },
    ]);

    renderWithTheme(<MyTasksView />);
    expect(await screen.findByText('Rà soát danh sách chi nhánh quý 4')).toBeInTheDocument();

    // Default table mode keeps exact <ul role="tabpanel">
    const initialPanel = screen.getByRole('tabpanel');
    expect(initialPanel.tagName).toBe('UL');

    const modeGroup = screen.getByRole('radiogroup', { name: 'Chế độ hiển thị' });
    await user.click(within(modeGroup).getByRole('radio', { name: 'Thẻ' }));
    expect(screen.getByRole('tabpanel').tagName).toBe('DIV');
    expect(screen.getByText('CV-1060')).toBeInTheDocument();

    await user.click(within(modeGroup).getByRole('radio', { name: 'Kanban' }));
    const kanbanPanel = screen.getByRole('tabpanel');
    expect(kanbanPanel.tagName).toBe('DIV');
    expect(within(kanbanPanel).getByRole('region', { name: 'Cột Cần làm' })).toBeInTheDocument();
    expect(within(kanbanPanel).getByRole('region', { name: 'Cột Đang làm' })).toBeInTheDocument();
    expect(within(kanbanPanel).getByRole('region', { name: 'Cột Chờ duyệt' })).toBeInTheDocument();
    expect(within(kanbanPanel).getByRole('region', { name: 'Cột Hoàn thành' })).toBeInTheDocument();

    // Filter by Quá hạn and Cần làm in MyTasksView filter popover
    await user.click(screen.getByRole('button', { name: 'Bộ lọc' }));
    await user.click(screen.getByRole('combobox', { name: 'Trạng thái' }));
    await user.click(await screen.findByRole('option', { name: 'Quá hạn' }));
    expect(within(screen.getByRole('region', { name: 'Cột Đang làm' })).getByText('CV-1039')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Cột Đang làm' })).queryByText('CV-1042')).toBeNull();

    await user.click(screen.getByRole('combobox', { name: 'Trạng thái' }));
    await user.click(await screen.findByRole('option', { name: 'Cần làm' }));
    expect(within(screen.getByRole('region', { name: 'Cột Cần làm' })).getByText('CV-1060')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Cột Đang làm' })).queryByText('CV-1039')).toBeNull();
  });

  it('supports handle-scoped pointer drag-and-drop, ignores secondary pointerId, and cancels cleanly on Escape', async () => {
    const user = userEvent.setup();
    renderWithTheme(<QTaskWorkspace />);
    await screen.findByText('CV-1042');

    await user.click(
      within(screen.getByRole('radiogroup', { name: 'Chế độ hiển thị' })).getByRole('radio', {
        name: 'Kanban',
      }),
    );

    const handle = screen.getByRole('button', {
      name: 'Di chuyển CV-1042 Rà soát danh sách chi nhánh quý 4',
    });
    const reviewCol = screen.getByRole('region', { name: 'Cột Chờ duyệt' });
    const doingCol = screen.getByRole('region', { name: 'Cột Đang làm' });

    // Non-primary button should not start drag
    fireEvent.pointerDown(handle, { button: 2, pointerId: 11, clientX: 100, clientY: 100 });
    expect(document.documentElement.dataset.kanbanDragging).toBeUndefined();

    const originalElementFromPoint = document.elementFromPoint;
    const elementFromPointMock = vi.fn<typeof document.elementFromPoint>(() => reviewCol);
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: elementFromPointMock,
    });

    try {
      // 1) Escape mid-drag cancels without calling updateTaskStatus and announces cancellation
      fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 120, clientY: 140 });
      expect(document.documentElement.dataset.kanbanDragging).toBe('true');

      // Secondary pointerId is ignored (never even hit-tests elementFromPoint)
      elementFromPointMock.mockClear();
      elementFromPointMock.mockReturnValue(screen.getByRole('region', { name: 'Cột Hoàn thành' }));
      fireEvent.pointerMove(document, { pointerId: 99, clientX: 500, clientY: 140 });
      expect(elementFromPointMock).not.toHaveBeenCalled();
      expect(screen.getByRole('region', { name: 'Cột Hoàn thành' })).not.toHaveAttribute(
        'data-drop-active',
        'true',
      );

      // Primary pointer moves over Chờ duyệt
      elementFromPointMock.mockReturnValue(reviewCol);
      fireEvent.pointerMove(document, { pointerId: 1, clientX: 360, clientY: 150 });
      expect(reviewCol).toHaveAttribute('data-drop-active', 'true');
      expect(doingCol).not.toHaveAttribute('data-drop-active', 'true');

      // Escape cancels
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(document.documentElement.dataset.kanbanDragging).toBeUndefined();
      expect(reviewCol).not.toHaveAttribute('data-drop-active', 'true');
      expect(tasksAdapter.updateTaskStatus).not.toHaveBeenCalled();
      expect(await screen.findByText('Đã hủy di chuyển CV-1042')).toBeInTheDocument();

      // 2) Full pointer drag and drop into Chờ duyệt calls updateTaskStatus with version
      fireEvent.pointerDown(handle, { button: 0, pointerId: 7, clientX: 120, clientY: 140 });
      fireEvent.pointerMove(document, { pointerId: 7, clientX: 380, clientY: 155 });
      expect(reviewCol).toHaveAttribute('data-drop-active', 'true');

      // Secondary pointerUp is ignored
      fireEvent.pointerUp(document, { pointerId: 88, clientX: 380, clientY: 155 });
      expect(document.documentElement.dataset.kanbanDragging).toBe('true');

      fireEvent.pointerUp(document, { pointerId: 7, clientX: 380, clientY: 155 });
      expect(document.documentElement.dataset.kanbanDragging).toBeUndefined();

      await waitFor(() =>
        expect(tasksAdapter.updateTaskStatus).toHaveBeenCalledWith('local-CV-1042', 'Chờ duyệt', 2),
      );
      expect(within(reviewCol).getByText('CV-1042')).toBeInTheDocument();
      expect(await screen.findByText('Đã chuyển CV-1042 sang Chờ duyệt')).toBeInTheDocument();
    } finally {
      Object.defineProperty(document, 'elementFromPoint', {
        configurable: true,
        value: originalElementFromPoint,
      });
    }
  });

  it('supports keyboard grab-move-drop on handle and bidirectional MoreMenu actions', async () => {
    const user = userEvent.setup();
    renderWithTheme(<QTaskWorkspace />);
    await screen.findByText('CV-1042');

    await user.click(
      within(screen.getByRole('radiogroup', { name: 'Chế độ hiển thị' })).getByRole('radio', {
        name: 'Kanban',
      }),
    );

    const handle = screen.getByRole('button', {
      name: 'Di chuyển CV-1042 Rà soát danh sách chi nhánh quý 4',
    });
    handle.focus();
    expect(handle).toHaveAttribute('aria-pressed', 'false');

    // Grab with Space -> Escape cancels
    fireEvent.keyDown(handle, { key: ' ' });
    expect(handle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('←/→ đổi cột · Space thả · Esc hủy')).toBeInTheDocument();

    fireEvent.keyDown(handle, { key: 'Escape' });
    expect(handle).toHaveAttribute('aria-pressed', 'false');
    expect(tasksAdapter.updateTaskStatus).not.toHaveBeenCalled();
    expect(await screen.findByText('Đã hủy di chuyển CV-1042')).toBeInTheDocument();

    // Grab with Space -> ArrowRight (Đang làm -> Chờ duyệt) -> Space to drop
    fireEvent.keyDown(handle, { key: ' ' });
    expect(handle).toHaveAttribute('aria-pressed', 'true');

    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    const reviewCol = screen.getByRole('region', { name: 'Cột Chờ duyệt' });
    expect(reviewCol).toHaveAttribute('data-drop-active', 'true');

    fireEvent.keyDown(handle, { key: ' ' });
    expect(handle).toHaveAttribute('aria-pressed', 'false');

    await waitFor(() =>
      expect(tasksAdapter.updateTaskStatus).toHaveBeenCalledWith('local-CV-1042', 'Chờ duyệt', 2),
    );
    expect(within(reviewCol).getByText('CV-1042')).toBeInTheDocument();

    // Bidirectional move back to Cần làm via MoreMenu
    const menuTrigger = within(reviewCol).getByRole('button', {
      name: 'Thao tác Rà soát danh sách chi nhánh quý 4',
    });
    await user.click(menuTrigger);
    const cardMenu = await screen.findByRole('menu', {
      name: 'Thao tác Rà soát danh sách chi nhánh quý 4',
    });
    await user.click(within(cardMenu).getByRole('menuitem', { name: 'Chuyển sang Cần làm' }));

    await waitFor(() =>
      expect(tasksAdapter.updateTaskStatus).toHaveBeenCalledWith('local-CV-1042', 'Cần làm', 3),
    );
    const todoCol = screen.getByRole('region', { name: 'Cột Cần làm' });
    expect(within(todoCol).getByText('CV-1042')).toBeInTheDocument();
  });

  it('serializes pending moves and keeps card in original column with error toast when updateTaskStatus rejects', async () => {
    const moveDeferred = Promise.withResolvers<Task>();
    vi.mocked(tasksAdapter.updateTaskStatus).mockImplementationOnce(() => moveDeferred.promise);

    const user = userEvent.setup();
    renderWithTheme(<QTaskWorkspace />);
    await screen.findByText('CV-1042');

    await user.click(
      within(screen.getByRole('radiogroup', { name: 'Chế độ hiển thị' })).getByRole('radio', {
        name: 'Kanban',
      }),
    );

    const doingCol = screen.getByRole('region', { name: 'Cột Đang làm' });
    const reviewCol = screen.getByRole('region', { name: 'Cột Chờ duyệt' });
    const handle = screen.getByRole('button', {
      name: 'Di chuyển CV-1042 Rà soát danh sách chi nhánh quý 4',
    });

    // Trigger first move via keyboard grab -> ArrowRight -> Enter
    handle.focus();
    fireEvent.keyDown(handle, { key: 'Enter' });
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    fireEvent.keyDown(handle, { key: 'Enter' });

    expect(tasksAdapter.updateTaskStatus).toHaveBeenCalledTimes(1);

    // While pendingIds holds local-CV-1042, pointer drag & keyboard grab on CV-1042 are ignored
    fireEvent.pointerDown(handle, { button: 0, pointerId: 5, clientX: 100, clientY: 100 });
    expect(document.documentElement.dataset.kanbanDragging).toBeUndefined();
    fireEvent.keyDown(handle, { key: ' ' });
    expect(handle).toHaveAttribute('aria-pressed', 'false');
    expect(tasksAdapter.updateTaskStatus).toHaveBeenCalledTimes(1);

    // Reject the in-flight request -> error toast + card stays in Đang làm
    await act(async () => {
      moveDeferred.reject(new Error('network error'));
    });

    expect(await screen.findByText(/Chưa cập nhật được công việc CV-1042/)).toBeInTheDocument();
    expect(within(doingCol).getByText('CV-1042')).toBeInTheDocument();
    expect(within(reviewCol).queryByText('CV-1042')).toBeNull();
  });

  it('exposes QTaskKanbanBoard standalone component with onSelectTask and MoreMenu Xem chi tiết', async () => {
    const user = userEvent.setup();
    const onSelectTask = vi.fn();
    const onMoveTask = vi.fn();

    renderWithTheme(
      <QTaskKanbanBoard
        tasks={KANBAN_TASKS.map((t) => ({ ...t, displayStatus: t.status }))}
        selectedId="local-CV-1042"
        pendingIds={new Set()}
        onSelectTask={onSelectTask}
        onMoveTask={onMoveTask}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Rà soát danh sách chi nhánh quý 4' }));
    expect(onSelectTask).toHaveBeenCalledWith(expect.objectContaining({ id: 'local-CV-1042' }));

    await user.click(screen.getByRole('button', { name: 'Thao tác Hoàn thiện báo giá khách hàng mới' }));
    const detailMenu = await screen.findByRole('menu', {
      name: 'Thao tác Hoàn thiện báo giá khách hàng mới',
    });
    await user.click(within(detailMenu).getByRole('menuitem', { name: 'Xem chi tiết' }));
    expect(onSelectTask).toHaveBeenCalledWith(expect.objectContaining({ id: 'local-CV-1039' }));
  });
});
