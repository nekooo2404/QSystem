import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskPayload4WSchema } from '@qsystem/contracts';
import { applyStatusPatch, loadTaskExtras, saveTaskExtras } from '../src/components/qtask/qtask.storage';
import { setAccessToken } from '../src/lib/api/client';
import {
  TASK_FILTER_STATUSES,
  TASK_STATUSES,
  addTaskChecklistItem,
  addTaskDependency,
  computeTaskOverdue,
  convertChecklistItemToSubtask,
  createTag,
  createTask,
  deleteTag,
  deleteTaskChecklistItem,
  formatRecurrenceLabel,
  getTagBadgeVariant,
  listTags,
  listTaskChecklist,
  listTaskDependencies,
  listTaskSubtasks,
  listTasks,
  removeTaskDependency,
  setTaskTags,
  updateTag,
  updateTask,
  updateTaskChecklistItem,
} from '../src/lib/adapters/tasks.adapter';
import {
  countUnread,
  formatNotifyStatus,
  formatRole,
  list as listNotifications,
  startPolling,
} from '../src/lib/adapters/notifications.adapter';
import { STATIC_MODULES, listModules } from '../src/lib/adapters/registry.adapter';

type Call = { url: string; init: RequestInit };

let calls: Call[];
let hidden = false;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function callsTo(url: string): Call[] {
  return calls.filter((call) => call.url === url);
}

beforeEach(() => {
  calls = [];
  hidden = false;
  setAccessToken(null);
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init: init ?? {} });
      if (url === '/api/notifications') {
        return json(200, [
          {
            id: 'n-1',
            channel: 'EMAIL',
            recipient: 'minhtuan@qsystem.vn',
            recipientId: 'u-1',
            payload: { title: 'Bạn có việc mới' },
            status: 'SENT',
            attempts: 1,
            createdAt: '2026-11-13T08:00:00.000Z',
          },
        ]);
      }
      if (url.startsWith('/api/org/tasks')) {
        if (init?.method === 'POST') {
          const body = JSON.parse(String(init.body));
          return json(201, {
            ok: true,
            task: {
              id: 't-1',
              code: 'CV-1001',
              title: body.title ?? body.what,
              assigneeId: body.assigneeId ?? null,
              assigneeName: body.assigneeName ?? body.who,
              dueDate: body.dueDate ?? body.when,
              departmentId: body.departmentId ?? null,
              status: 'Đang làm',
            },
          });
        }
        return json(200, {
          items: [
            {
              id: 't-1',
              code: 'CV-1001',
              title: 'Việc của Tuấn',
              assigneeId: 'u-1',
              assigneeName: 'Nguyễn Minh Tuấn',
              dueDate: '2026-11-20',
              departmentId: 'd-1',
              status: 'Đang làm',
            },
          ],
          total: 1,
          page: 1,
          pageSize: 20,
        });
      }
      if (url === '/api/registry') return json(404, { code: 'NOT_FOUND', message: 'unknown route' });
      return json(200, { ok: true });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('registryAdapter', () => {
  it('falls back to the four built-in modules with Vietnamese descriptions when /api/registry is absent', async () => {
    const modules = await listModules();

    expect(modules.map((module) => module.id)).toEqual(['qtask', 'qhrm', 'qcrm', 'qsocial']);
    expect(modules).toEqual(STATIC_MODULES);
    for (const module of modules) expect(module.description.trim().length).toBeGreaterThan(0);
    expect(callsTo('/api/registry')).toHaveLength(1);
  });
});

describe('tasksAdapter', () => {
  it('maps Vietnamese task fields onto a payload the server 4W guard accepts', async () => {
    const task = await createTask({
      title: 'Soạn báo cáo quý IV',
      assigneeId: 'u-1',
      assigneeName: 'Nguyễn Minh Tuấn',
      dueDate: '2026-11-20',
      departmentId: 'd-1',
    });

    const [post] = callsTo('/api/org/tasks');
    expect(post.init.method).toBe('POST');
    const payload = TaskPayload4WSchema.parse(JSON.parse(String(post.init.body)));
    expect(payload).toMatchObject({
      what: 'Soạn báo cáo quý IV',
      who: 'u-1',
      when: '2026-11-20',
      where: 'd-1',
    });
    expect(task.code).toMatch(/^CV-\d{4}$/);
  });

  it('keeps developer jargon out of what the screen renders', async () => {
    const task = await createTask({
      title: 'Chuẩn bị tài liệu họp',
      assigneeName: 'Trần Thu Hà',
      dueDate: '2026-11-21',
    });

    expect(JSON.stringify(task)).not.toMatch(/4W|WHO|WHAT|WHEN|WHERE|QT-/i);
    expect(task.status).toBe('Đang làm');
  });

  it('refuses an incomplete task before touching the network', async () => {
    await expect(
      createTask({ title: '   '.trim(), assigneeName: 'Nguyễn Minh Tuấn', dueDate: '2026-11-20' }),
    ).rejects.toBeTruthy();
    expect(callsTo('/api/org/tasks')).toHaveLength(0);
  });

  it('lists tasks via GET /api/org/tasks with query filters', async () => {
    const mine = await listTasks({ assigneeId: 'u-1' });
    expect(mine.map((task) => task.title)).toEqual(['Việc của Tuấn']);
    expect(callsTo('/api/org/tasks?assigneeId=u-1')).toHaveLength(1);
    expect((await listTasks()).length).toBeGreaterThanOrEqual(1);
  });

  it('exposes canonical 4-state TASK_STATUSES, filter statuses, and dynamic computeTaskOverdue', () => {
    expect(TASK_STATUSES).toEqual(['Cần làm', 'Đang làm', 'Chờ duyệt', 'Hoàn thành']);
    expect(TASK_FILTER_STATUSES).toEqual(['Cần làm', 'Đang làm', 'Chờ duyệt', 'Hoàn thành', 'Quá hạn']);

    expect(computeTaskOverdue('2020-01-01', 'Hoàn thành', true)).toBe(false);
    expect(computeTaskOverdue('2099-12-31', 'Quá hạn', false)).toBe(true);
    expect(computeTaskOverdue('2099-12-31', 'Đang làm', true)).toBe(true);
    expect(computeTaskOverdue('2020-01-01', 'Đang làm', false)).toBe(false);
    expect(computeTaskOverdue('2020-01-01', 'Cần làm')).toBe(true);
    expect(computeTaskOverdue('2099-12-31', 'Cần làm')).toBe(false);
  });

  it('normalizes legacy Quá hạn rows, preserves Cần làm and Phase 1 enrichment fields, and forwards overdue & parentTaskId filters', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, init: init ?? {} });
        return json(200, {
          items: [
            {
              id: 't-legacy',
              code: 'CV-2001',
              title: 'Báo cáo tồn đọng',
              assigneeId: 'u-1',
              assigneeName: 'Nguyễn Minh Tuấn',
              dueDate: '2099-12-01',
              departmentId: 'd-1',
              status: 'Quá hạn',
              progress: 40,
              checklistDone: 2,
              checklistTotal: 5,
              subtaskCount: 3,
              subtaskDoneCount: 1,
              parentTaskId: 't-parent',
              blockedByCount: 1,
              dependencies: [
                { id: 'dep-1', code: 'CV-1999', title: 'Chốt số liệu', status: 'Quá hạn' },
              ],
              tags: [{ id: 'tag-1', name: 'Khẩn', color: 'amber' }],
              recurrenceRule: 'WEEKLY',
              recurrenceEndDate: '2026-12-31',
              what: 'internal-what',
              who: 'u-1',
              when: '2099-12-01',
              where: 'd-1',
            },
            {
              id: 't-todo',
              code: 'CV-2002',
              title: 'Chuẩn bị kế hoạch tuần',
              assigneeId: 'u-2',
              assigneeName: 'Lê Hoàng Nam',
              dueDate: '2099-12-10',
              departmentId: 'd-1',
              status: 'Cần làm',
              parentTaskId: null,
              progress: 0,
              checklistDone: 0,
              checklistTotal: 0,
              subtaskCount: 0,
              subtaskDoneCount: 0,
            },
          ],
          total: 2,
          page: 1,
          pageSize: 20,
        });
      }),
    );

    const rows = await listTasks({ overdue: true, parentTaskId: 't-parent' });
    expect(callsTo('/api/org/tasks?overdue=true&parentTaskId=t-parent')).toHaveLength(1);
    expect(rows).toHaveLength(2);

    expect(rows[0]).toMatchObject({
      id: 't-legacy',
      status: 'Đang làm',
      isOverdue: true,
      progress: 40,
      checklistDone: 2,
      checklistTotal: 5,
      subtaskCount: 3,
      subtaskDoneCount: 1,
      parentTaskId: 't-parent',
      blockedByCount: 1,
      dependencies: [{ id: 'dep-1', code: 'CV-1999', title: 'Chốt số liệu', status: 'Đang làm' }],
      tags: [{ id: 'tag-1', name: 'Khẩn', color: 'amber' }],
      recurrenceRule: 'WEEKLY',
      recurrenceEndDate: '2026-12-31',
    });
    expect(JSON.stringify(rows[0])).not.toMatch(/4W|WHO|WHAT|WHEN|WHERE|QT-/i);

    expect(rows[1]).toMatchObject({
      id: 't-todo',
      status: 'Cần làm',
      isOverdue: false,
      parentTaskId: null,
      progress: 0,
      checklistDone: 0,
      checklistTotal: 0,
      subtaskCount: 0,
      subtaskDoneCount: 0,
    });
  });

  it('forwards status and parentTaskId in createTask when provided, and omits status when unspecified', async () => {
    await createTask({
      title: 'Tạo đầu việc con',
      assigneeId: 'u-1',
      assigneeName: 'Nguyễn Minh Tuấn',
      dueDate: '2026-11-28',
      departmentId: 'd-1',
      status: 'Cần làm',
      parentTaskId: 't-root',
    });

    const [withStatus] = callsTo('/api/org/tasks');
    const sentWithStatus = JSON.parse(String(withStatus.init.body));
    expect(sentWithStatus).toMatchObject({
      status: 'Cần làm',
      action: 'Cần làm',
      parentTaskId: 't-root',
    });

    calls = [];
    await createTask({
      title: 'Tạo đầu việc mặc định',
      assigneeId: 'u-1',
      assigneeName: 'Nguyễn Minh Tuấn',
      dueDate: '2026-11-28',
    });
    const [withoutStatus] = callsTo('/api/org/tasks');
    const sentWithoutStatus = JSON.parse(String(withoutStatus.init.body));
    expect(sentWithoutStatus.status).toBeUndefined();
    expect(sentWithoutStatus.parentTaskId).toBeUndefined();
  });

  it('calls checklist and subtask endpoints and normalizes returned subtasks', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        calls.push({ url, init: init ?? {} });

        if (url === '/api/org/tasks/t-1/checklist' && method === 'GET') {
          return json(200, [
            { id: 'chk-1', taskId: 't-1', title: 'Bước 1', isDone: false, position: 0, convertedTaskId: null },
          ]);
        }
        if (url === '/api/org/tasks/t-1/checklist' && method === 'POST') {
          const body = JSON.parse(String(init?.body));
          return json(201, {
            ok: true,
            item: { id: 'chk-2', taskId: 't-1', title: body.title, isDone: false, position: body.position ?? 1 },
            checklistDone: 0,
            checklistTotal: 2,
            progress: 0,
          });
        }
        if (url === '/api/org/tasks/t-1/checklist/chk-2' && method === 'PATCH') {
          const body = JSON.parse(String(init?.body));
          return json(200, {
            ok: true,
            item: { id: 'chk-2', taskId: 't-1', title: body.title ?? 'Bước 2', isDone: Boolean(body.isDone), position: 1 },
            checklistDone: 1,
            checklistTotal: 2,
            progress: 50,
          });
        }
        if (url === '/api/org/tasks/t-1/checklist/chk-2' && method === 'DELETE') {
          return json(200, {
            ok: true,
            id: 'chk-2',
            checklistDone: 0,
            checklistTotal: 1,
            progress: 0,
          });
        }
        if (url === '/api/org/tasks/t-1/checklist/chk-1/convert' && method === 'POST') {
          return json(201, {
            ok: true,
            item: { id: 'chk-1', taskId: 't-1', title: 'Bước 1', isDone: true, position: 0, convertedTaskId: 'sub-1' },
            subtask: {
              id: 'sub-1',
              code: 'CV-3001',
              title: 'Bước 1',
              assigneeId: 'u-2',
              assigneeName: 'Lê Hoàng Nam',
              dueDate: '2099-11-30',
              status: 'Cần làm',
              priority: 'HIGH',
              parentTaskId: 't-1',
              what: 'Bước 1',
              who: 'u-2',
            },
            checklistDone: 1,
            checklistTotal: 1,
            progress: 100,
          });
        }
        if (url === '/api/org/tasks/t-1/subtasks' && method === 'GET') {
          return json(200, [
            {
              id: 'sub-1',
              code: 'CV-3001',
              title: 'Bước 1',
              assigneeId: 'u-2',
              assigneeName: 'Lê Hoàng Nam',
              dueDate: '2020-01-01',
              status: 'Quá hạn',
              priority: 'NORMAL',
              parentTaskId: 't-1',
            },
          ]);
        }
        return json(404, { code: 'NOT_FOUND' });
      }),
    );

    const list = await listTaskChecklist('t-1');
    expect(list).toEqual([
      { id: 'chk-1', taskId: 't-1', title: 'Bước 1', isDone: false, position: 0, convertedTaskId: null },
    ]);

    await expect(addTaskChecklistItem('t-1', '   ')).rejects.toThrow();
    expect(calls.filter((c) => c.init.method === 'POST')).toHaveLength(0);

    const added = await addTaskChecklistItem('t-1', '  Bước 2  ', 1);
    expect(added.item.title).toBe('Bước 2');
    expect(JSON.parse(String(callsTo('/api/org/tasks/t-1/checklist')[1]?.init.body))).toEqual({
      title: 'Bước 2',
      position: 1,
    });

    const updated = await updateTaskChecklistItem('t-1', 'chk-2', { isDone: true, title: 'Bước 2 cập nhật' });
    expect(updated.progress).toBe(50);
    expect(callsTo('/api/org/tasks/t-1/checklist/chk-2')[0]?.init.method).toBe('PATCH');

    const deleted = await deleteTaskChecklistItem('t-1', 'chk-2');
    expect(deleted).toEqual({ ok: true, id: 'chk-2', checklistDone: 0, checklistTotal: 1, progress: 0 });
    expect(callsTo('/api/org/tasks/t-1/checklist/chk-2')[1]?.init.method).toBe('DELETE');

    const converted = await convertChecklistItemToSubtask('t-1', 'chk-1', {
      assigneeId: 'u-2',
      assigneeName: 'Lê Hoàng Nam',
      dueDate: '2099-11-30',
      priority: 'Ưu tiên cao',
    });
    expect(JSON.parse(String(callsTo('/api/org/tasks/t-1/checklist/chk-1/convert')[0]?.init.body))).toEqual({
      assigneeId: 'u-2',
      assigneeName: 'Lê Hoàng Nam',
      dueDate: '2099-11-30',
      priority: 'HIGH',
    });
    expect(converted.subtask).toMatchObject({
      id: 'sub-1',
      status: 'Cần làm',
      priority: 'Ưu tiên cao',
      parentTaskId: 't-1',
      isOverdue: false,
    });
    expect(JSON.stringify(converted.subtask)).not.toMatch(/WHO|WHAT|WHEN|WHERE/i);

    const subtasks = await listTaskSubtasks('t-1');
    expect(subtasks).toHaveLength(1);
    expect(subtasks[0]).toMatchObject({
      id: 'sub-1',
      status: 'Đang làm',
      isOverdue: true,
      priority: 'Trung bình',
      parentTaskId: 't-1',
    });
  });

  it('persists checklists in StoredTaskExtras and recalculates isOverdue in applyStatusPatch', () => {
    window.localStorage.clear();
    expect(loadTaskExtras().checklists).toEqual({});

    saveTaskExtras((prev) => ({
      ...prev,
      checklists: {
        't-1': [{ id: 'c-1', taskId: 't-1', title: 'Kiểm tra hợp đồng', isDone: true, position: 0 }],
      },
    }));
    expect(loadTaskExtras().checklists['t-1']).toHaveLength(1);

    const overduePatchedDone = applyStatusPatch(
      {
        id: 't-over',
        code: 'CV-9001',
        title: 'Việc trễ hạn',
        assigneeName: 'Minh Khôi',
        dueDate: '2020-01-01',
        status: 'Đang làm',
        isOverdue: true,
      },
      'Hoàn thành',
    );
    expect(overduePatchedDone.status).toBe('Hoàn thành');
    expect(overduePatchedDone.isOverdue).toBe(false);

    const overdueReopened = applyStatusPatch(overduePatchedDone, 'Đang làm');
    expect(overdueReopened.status).toBe('Đang làm');
    expect(overdueReopened.isOverdue).toBe(true);
  });

  it('supports Phase 3 dependencies, company tags, recurrence update, and tag/blocked filters', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        calls.push({ url, init: init ?? {} });

        if (url === '/api/org/tasks?blocked=true&tagId=tag-1' && method === 'GET') {
          return json(200, {
            items: [
              {
                id: 't-blocked',
                code: 'CV-4001',
                title: 'Việc bị chặn',
                assigneeId: 'u-1',
                assigneeName: 'Nguyễn Minh Tuấn',
                dueDate: '2099-12-15',
                status: 'Đang làm',
                blockedByCount: 1,
                tags: [{ id: 'tag-1', name: 'Khẩn', color: 'red' }],
                recurrenceRule: 'MONTHLY',
                recurrenceEndDate: '2027-06-30',
              },
            ],
            total: 1,
            page: 1,
            pageSize: 20,
          });
        }
        if (url === '/api/org/tasks/t-blocked' && method === 'PATCH') {
          const body = JSON.parse(String(init?.body));
          return json(200, {
            ok: true,
            task: {
              id: 't-blocked',
              code: 'CV-4001',
              title: 'Việc bị chặn',
              assigneeId: 'u-1',
              assigneeName: 'Nguyễn Minh Tuấn',
              dueDate: '2099-12-15',
              status: 'Đang làm',
              recurrenceRule: body.recurrenceRule,
              recurrenceEndDate: body.recurrenceEndDate ?? null,
              version: 3,
            },
          });
        }
        if (url === '/api/org/tasks/t-blocked/dependencies' && method === 'GET') {
          return json(200, {
            blockedBy: [
              {
                id: 'edge-1',
                taskId: 't-blocked',
                dependsOnTaskId: 't-pre',
                dependsOnTask: { id: 't-pre', code: 'CV-4000', title: 'Chốt thiết kế', status: 'Quá hạn' },
              },
            ],
            blocking: [
              {
                id: 'edge-2',
                taskId: 't-next',
                dependsOnTaskId: 't-blocked',
                task: { id: 't-next', code: 'CV-4002', title: 'Nghiệm thu', status: 'Cần làm' },
              },
            ],
          });
        }
        if (url === '/api/org/tasks/t-blocked/dependencies' && method === 'POST') {
          return json(201, {
            ok: true,
            dependency: {
              id: 'edge-3',
              taskId: 't-blocked',
              dependsOnTaskId: 't-pre-2',
              dependsOnTask: { id: 't-pre-2', code: 'CV-4003', title: 'Duyệt ngân sách', status: 'Đang làm' },
            },
          });
        }
        if (url === '/api/org/tasks/t-blocked/dependencies/t-pre' && method === 'DELETE') {
          return json(200, { ok: true, taskId: 't-blocked', dependsOnTaskId: 't-pre' });
        }
        if (url === '/api/org/tags' && method === 'GET') {
          return json(200, [{ id: 'tag-1', name: 'Khẩn', color: 'red' }]);
        }
        if (url === '/api/org/tags' && method === 'POST') {
          const body = JSON.parse(String(init?.body));
          return json(201, { ok: true, tag: { id: 'tag-2', name: body.name, color: body.color } });
        }
        if (url === '/api/org/tags/tag-2' && method === 'PATCH') {
          const body = JSON.parse(String(init?.body));
          return json(200, {
            ok: true,
            tag: { id: 'tag-2', name: body.name ?? 'Nội bộ', color: body.color ?? 'purple' },
          });
        }
        if (url === '/api/org/tags/tag-2' && method === 'DELETE') {
          return json(200, { ok: true, id: 'tag-2' });
        }
        if (url === '/api/org/tasks/t-blocked/tags' && method === 'PUT') {
          return json(200, {
            ok: true,
            task: {
              id: 't-blocked',
              code: 'CV-4001',
              title: 'Việc bị chặn',
              assigneeId: 'u-1',
              assigneeName: 'Nguyễn Minh Tuấn',
              dueDate: '2099-12-15',
              status: 'Đang làm',
              tags: [{ id: 'tag-1', name: 'Khẩn', color: 'red' }],
            },
          });
        }
        return json(404, { code: 'NOT_FOUND' });
      }),
    );

    expect(formatRecurrenceLabel('WEEKLY')).toBe('Lặp hằng tuần');
    expect(formatRecurrenceLabel(null)).toBeNull();
    expect(getTagBadgeVariant('amber')).toBe('orange');
    expect(getTagBadgeVariant('blue')).toBe('blue');

    const filtered = await listTasks({ tagId: 'tag-1', blocked: true });
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.blockedByCount).toBe(1);

    const patched = await updateTask('t-blocked', {
      recurrenceRule: 'WEEKLY',
      recurrenceEndDate: '2027-01-31',
      version: 2,
    });
    expect(patched.recurrenceRule).toBe('WEEKLY');
    expect(patched.version).toBe(3);

    const deps = await listTaskDependencies('t-blocked');
    expect(deps.blockedBy[0]?.dependsOnTask?.status).toBe('Đang làm');
    expect(deps.blocking[0]?.task?.status).toBe('Cần làm');
    expect(deps.activeBlockerCount).toBe(1);

    const addedDep = await addTaskDependency('t-blocked', 't-pre-2');
    expect(addedDep.dependency.dependsOnTaskId).toBe('t-pre-2');
    await removeTaskDependency('t-blocked', 't-pre');

    const allTags = await listTags();
    expect(allTags).toEqual([{ id: 'tag-1', name: 'Khẩn', color: 'red' }]);
    const createdTag = await createTag({ name: '  Khách hàng  ', color: 'blue' });
    expect(createdTag.tag).toEqual({ id: 'tag-2', name: 'Khách hàng', color: 'blue' });
    const updatedTag = await updateTag('tag-2', { color: 'purple' });
    expect(updatedTag.tag.color).toBe('purple');
    await deleteTag('tag-2');

    const attached = await setTaskTags('t-blocked', ['tag-1']);
    expect(attached.task.tags).toEqual([{ id: 'tag-1', name: 'Khẩn', color: 'red' }]);
  });
});

describe('notificationsAdapter', () => {
  it('reads the caller notifications with their status intact', async () => {
    const items = await listNotifications();
    expect(items).toHaveLength(1);
    expect(formatNotifyStatus(items[0].status)).toBe('Đã gửi');
  });

  it('never shows a raw delivery status to the user', () => {
    expect(formatNotifyStatus('PENDING')).toBe('Chờ gửi');
    expect(formatNotifyStatus('SENT')).toBe('Đã gửi');
    expect(formatNotifyStatus('FAILED')).toBe('Gửi lỗi');
    expect(formatNotifyStatus('DEAD')).toBe('Gửi lỗi');
  });

  it('labels every role in Vietnamese', () => {
    expect(formatRole('DIRECTOR')).toBe('Giám đốc');
    expect(formatRole('MANAGER')).toBe('Quản lý');
    expect(formatRole('EMPLOYEE')).toBe('Nhân viên');
  });

  it('pauses polling while the tab is hidden and resumes when it is visible again', async () => {
    hidden = true;
    vi.useFakeTimers();
    const onUpdate = vi.fn();

    const stop = startPolling(onUpdate, 1000);
    await vi.advanceTimersByTimeAsync(3000);
    expect(callsTo('/api/notifications')).toHaveLength(0);
    expect(onUpdate).not.toHaveBeenCalled();

    hidden = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(callsTo('/api/notifications').length).toBeGreaterThan(0);
    expect(onUpdate).toHaveBeenCalled();

    stop();
    const seen = callsTo('/api/notifications').length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(callsTo('/api/notifications')).toHaveLength(seen);
  });

  it('counts unread notifications based on server readAt state', () => {
    expect(
      countUnread([
        {
          id: 'n-1',
          channel: 'EMAIL',
          recipient: 'a@b.vn',
          recipientId: 'u-1',
          payload: null,
          status: 'SENT',
          attempts: 1,
          readAt: null,
          createdAt: '2026-11-14T00:00:00.000Z',
        },
        {
          id: 'n-2',
          channel: 'EMAIL',
          recipient: 'a@b.vn',
          recipientId: 'u-1',
          payload: null,
          status: 'SENT',
          attempts: 1,
          readAt: '2026-11-14T01:00:00.000Z',
          createdAt: '2026-11-14T00:00:00.000Z',
        },
      ]),
    ).toBe(1);
  });
});
