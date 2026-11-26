import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QTaskWorkspace } from '../src/components/qtask/QTaskWorkspace';
import { ToastRegion } from '../src/components/ui';
import { ApiError } from '../src/lib/api/client';
import type { CompanyTag, Task } from '../src/lib/adapters/tasks.adapter';
import { ThemeProvider } from '../src/lib/theme';

let currentSearchParams = new URLSearchParams();
const replaceSpy = vi.fn((href: string) => {
  const qs = href.includes('?') ? href.slice(href.indexOf('?') + 1) : '';
  currentSearchParams = new URLSearchParams(qs);
});

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: replaceSpy, push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/qtask',
  useSearchParams: () => currentSearchParams,
}));

const sessionState = vi.hoisted(() => ({
  me: {
    id: 'u-dir-1',
    name: 'Nguyễn Minh Khôi',
    email: 'khoi@qsystem.vn',
    role: 'DIRECTOR' as 'DIRECTOR' | 'MANAGER' | 'EMPLOYEE',
    departmentId: 'd-1',
    managedDepartmentIds: ['d-1'],
  },
}));

vi.mock('../src/lib/auth/session-context', () => ({
  useSession: () => ({
    me: sessionState.me,
    loading: false,
    refresh: vi.fn(),
  }),
}));

const mocks = vi.hoisted(() => ({
  listTasks: vi.fn(),
  updateTaskStatus: vi.fn(),
  updateTask: vi.fn(),
  createTask: vi.fn(),
  listWorkPackages: vi.fn(),
  listTaskChecklist: vi.fn(),
  listTaskSubtasks: vi.fn(),
  listTaskDependencies: vi.fn(),
  addTaskDependency: vi.fn(),
  removeTaskDependency: vi.fn(),
  listTags: vi.fn(),
  createTag: vi.fn(),
  updateTag: vi.fn(),
  deleteTag: vi.fn(),
  setTaskTags: vi.fn(),
}));

vi.mock('../src/lib/adapters/tasks.adapter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/adapters/tasks.adapter')>();
  return {
    ...actual,
    listTasks: mocks.listTasks,
    updateTaskStatus: mocks.updateTaskStatus,
    updateTask: mocks.updateTask,
    createTask: mocks.createTask,
    listWorkPackages: mocks.listWorkPackages,
    listTaskChecklist: mocks.listTaskChecklist,
    listTaskSubtasks: mocks.listTaskSubtasks,
    listTaskDependencies: mocks.listTaskDependencies,
    addTaskDependency: mocks.addTaskDependency,
    removeTaskDependency: mocks.removeTaskDependency,
    listTags: mocks.listTags,
    createTag: mocks.createTag,
    updateTag: mocks.updateTag,
    deleteTag: mocks.deleteTag,
    setTaskTags: mocks.setTaskTags,
  };
});

function renderWithTheme(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      {ui}
      <ToastRegion />
    </ThemeProvider>,
  );
}

const TAG_URGENT: CompanyTag = { id: 'tag-1', name: 'Khẩn', color: 'red' };
const TAG_CLIENT: CompanyTag = { id: 'tag-2', name: 'Khách hàng', color: 'blue' };

const SEED_TASKS: Task[] = [
  {
    id: 't-pre',
    code: 'CV-3001',
    title: 'Chốt thiết kế dữ liệu',
    assigneeId: 'u-1',
    assigneeName: 'Nguyễn Minh Tuấn',
    dueDate: '2026-12-01',
    departmentId: 'd-1',
    status: 'Đang làm',
    priority: 'Ưu tiên cao',
    version: 1,
    blockedByCount: 0,
    tags: [TAG_CLIENT],
  },
  {
    id: 't-blocked',
    code: 'CV-3002',
    title: 'Triển khai báo cáo quý',
    assigneeId: 'u-dir-1',
    assigneeName: 'Nguyễn Minh Khôi',
    dueDate: '2026-12-05',
    departmentId: 'd-1',
    status: 'Đang làm',
    priority: 'Trung bình',
    version: 2,
    blockedByCount: 1,
    dependencies: [{ id: 't-pre', code: 'CV-3001', title: 'Chốt thiết kế dữ liệu', status: 'Đang làm' }],
    tags: [TAG_URGENT],
    recurrenceRule: 'WEEKLY',
    recurrenceEndDate: '2027-01-31',
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
  currentSearchParams = new URLSearchParams();
  sessionState.me = {
    id: 'u-dir-1',
    name: 'Nguyễn Minh Khôi',
    email: 'khoi@qsystem.vn',
    role: 'DIRECTOR',
    departmentId: 'd-1',
    managedDepartmentIds: ['d-1'],
  };

  mocks.listTasks.mockResolvedValue(SEED_TASKS);
  mocks.listWorkPackages.mockResolvedValue([]);
  mocks.listTags.mockResolvedValue([TAG_URGENT, TAG_CLIENT]);
  mocks.listTaskChecklist.mockResolvedValue([]);
  mocks.listTaskSubtasks.mockResolvedValue([]);
  mocks.listTaskDependencies.mockResolvedValue({
    blockedBy: [
      {
        id: 'dep-1',
        taskId: 't-blocked',
        dependsOnTaskId: 't-pre',
        dependsOnTask: { id: 't-pre', code: 'CV-3001', title: 'Chốt thiết kế dữ liệu', status: 'Đang làm' },
      },
    ],
    blocking: [],
    activeBlockerCount: 1,
  });
  mocks.updateTaskStatus.mockImplementation(async (id: string, status: Task['status']) => {
    const base = SEED_TASKS.find((t) => t.id === id) ?? SEED_TASKS[0]!;
    return { ...base, status, version: (base.version ?? 1) + 1 };
  });
  mocks.updateTask.mockImplementation(async (id: string, patch: Partial<Task>) => {
    const base = SEED_TASKS.find((t) => t.id === id) ?? SEED_TASKS[1]!;
    return { ...base, ...patch, version: (base.version ?? 1) + 1 };
  });
  mocks.setTaskTags.mockImplementation(async (id: string, tagIds: string[]) => {
    const base = SEED_TASKS.find((t) => t.id === id) ?? SEED_TASKS[1]!;
    const all = [TAG_URGENT, TAG_CLIENT];
    return { ok: true as const, task: { ...base, tags: all.filter((t) => tagIds.includes(t.id)) } };
  });
  mocks.createTag.mockImplementation(async (input: { name: string; color: CompanyTag['color'] }) => ({
    ok: true as const,
    tag: { id: 'tag-new', name: input.name, color: input.color },
  }));
  mocks.deleteTag.mockResolvedValue({ ok: true as const, id: 'tag-2' });

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/org/departments') {
        return new Response(JSON.stringify([{ id: 'd-1', name: 'Công nghệ' }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/org/users') {
        return new Response(
          JSON.stringify([
            { id: 'u-dir-1', name: 'Nguyễn Minh Khôi', role: 'DIRECTOR', departmentId: 'd-1' },
            { id: 'u-1', name: 'Nguyễn Minh Tuấn', role: 'EMPLOYEE', departmentId: 'd-1' },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('QTask Phase 3: Dependencies Soft-Guard, Tags RBAC, and Recurrence', () => {
  it('shows blocked badge and prompts soft-guard ConfirmDialog before completing a blocked task', async () => {
    renderWithTheme(<QTaskWorkspace />);

    await screen.findByText('Triển khai báo cáo quý');
    expect(screen.getByText('Bị chặn (1)')).toBeTruthy();
    expect(screen.getByText('Lặp hằng tuần')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Triển khai báo cáo quý' }));
    const drawer = await screen.findByRole('region', { name: 'Triển khai báo cáo quý' });

    // Click Hoàn thành công việc in drawer -> triggers soft-guard dialog, does NOT call updateTaskStatus yet
    const completeBtn = within(drawer).getByRole('button', { name: 'Hoàn thành công việc' });
    fireEvent.click(completeBtn);

    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Công việc đang bị chặn bởi đầu việc tiên quyết')).toBeTruthy();
    expect(mocks.updateTaskStatus).not.toHaveBeenCalled();

    // Cancel soft-guard -> still no API call
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect(mocks.updateTaskStatus).not.toHaveBeenCalled();

    // Trigger again and confirm -> calls updateTaskStatus
    fireEvent.click(completeBtn);
    const dialog2 = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog2).getByRole('button', { name: 'Vẫn chuyển sang Hoàn thành' }));

    await waitFor(() => {
      expect(mocks.updateTaskStatus).toHaveBeenCalledWith('t-blocked', 'Hoàn thành', 2);
    });
  });

  it('shows Vietnamese error toast when adding a cyclic dependency (409 DEPENDENCY_CYCLE)', async () => {
    const user = userEvent.setup();
    mocks.listTaskDependencies.mockResolvedValueOnce({
      blockedBy: [],
      blocking: [],
      activeBlockerCount: 0,
    });
    mocks.addTaskDependency.mockRejectedValueOnce(
      new ApiError('DEPENDENCY_CYCLE', 409),
    );

    renderWithTheme(<QTaskWorkspace />);
    await screen.findByText('Chốt thiết kế dữ liệu');
    await user.click(screen.getByRole('button', { name: 'Chốt thiết kế dữ liệu' }));
    const drawer = await screen.findByRole('region', { name: 'Chốt thiết kế dữ liệu' });

    const depSelector = within(drawer).getByRole('combobox', { name: 'Thêm việc cần hoàn thành trước' });
    await user.click(depSelector);
    const opt = await screen.findByRole('option', { name: /CV-3002/ });
    await user.click(opt);

    await user.click(within(drawer).getByRole('button', { name: 'Thêm phụ thuộc' }));

    await waitFor(() => {
      expect(mocks.addTaskDependency).toHaveBeenCalledWith('t-pre', 't-blocked');
    });
    expect(
      await screen.findByText(
        'Không thể thêm vì tạo vòng lặp phụ thuộc giữa các công việc.',
      ),
    ).toBeTruthy();
  });

  it('shows Quản lý nhãn for DIRECTOR and hides it for EMPLOYEE', async () => {
    const { unmount } = renderWithTheme(<QTaskWorkspace />);
    await screen.findByText('Triển khai báo cáo quý');

    const manageTagsBtn = screen.getByRole('button', { name: 'Quản lý nhãn' });
    fireEvent.click(manageTagsBtn);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Quản lý nhãn công ty')).toBeTruthy();

    const nameInput = within(dialog).getByLabelText(/Tên nhãn mới/i);
    fireEvent.change(nameInput, { target: { value: 'Nội bộ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Thêm nhãn' }));

    await waitFor(() => {
      expect(mocks.createTag).toHaveBeenCalledWith({ name: 'Nội bộ', color: 'blue' });
    });

    unmount();

    // Switch role to EMPLOYEE -> Quản lý nhãn button must not appear
    sessionState.me = {
      ...sessionState.me,
      role: 'EMPLOYEE',
    };
    renderWithTheme(<QTaskWorkspace />);
    await screen.findByText('Triển khai báo cáo quý');
    expect(screen.queryByRole('button', { name: 'Quản lý nhãn' })).toBeNull();
  });

  it('toggles company tags and updates recurrence rule in TaskDetailDrawer', async () => {
    renderWithTheme(<QTaskWorkspace />);
    await screen.findByText('Triển khai báo cáo quý');
    fireEvent.click(screen.getByRole('button', { name: 'Triển khai báo cáo quý' }));
    const drawer = await screen.findByRole('region', { name: 'Triển khai báo cáo quý' });

    // Toggle "Khách hàng" tag on t-blocked (which already has tag-1)
    fireEvent.click(within(drawer).getByRole('button', { name: 'Khách hàng' }));
    await waitFor(() => {
      expect(mocks.setTaskTags).toHaveBeenCalledWith('t-blocked', ['tag-1', 'tag-2']);
    });

    // Update recurrence end date and save
    const endDateInput = within(drawer).getByLabelText(/Ngày kết thúc lặp/i);
    fireEvent.change(endDateInput, { target: { value: '30/06/2027' } });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Lưu lặp lại' }));

    await waitFor(() => {
      expect(mocks.updateTask).toHaveBeenCalledWith('t-blocked', {
        recurrenceRule: 'WEEKLY',
        recurrenceEndDate: '2027-06-30',
        version: 2,
      });
    });
  });
});
