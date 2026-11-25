import { describe, expect, it } from 'vitest';
import {
  AddTaskDependencySchema,
  ChangePasswordSchema,
  ApiErrorSchema,
  ConvertChecklistItemSchema,
  CreateChecklistItemSchema,
  CreateSocialCommentSchema,
  CreateSocialPostSchema,
  CreateTagSchema,
  CreateTaskSchema,
  LoginSchema,
  MeResponseSchema,
  NotifyPayloadSchema,
  NotifyStatusSchema,
  SearchQuerySchema,
  SetTaskTagsSchema,
  SocialFeedQuerySchema,
  TagColorSchema,
  TaskPayload4WSchema,
  TaskQuerySchema,
  TaskRecurrenceRuleSchema,
  TaskStatusFilterSchema,
  TaskStatusSchema,
  UpdateChecklistItemSchema,
  UpdateTagSchema,
  UpdateTaskSchema,
  openApiComponents,
} from '../src/index';

/**
 * TDD RED (step 1): src/ schemas do not exist yet — this suite must FAIL
 * (unresolved import) until src/auth.ts, org.ts, notify.ts, search.ts and
 * index.ts are implemented (step 2 → GREEN).
 *
 * Behavioral-equivalence note (R2): the boundary cases below mirror the
 * api runtime rules (ValidationPipe + class-validator on iam DTOs, 4W guard
 * in SensorsInterceptor). After the api refactor (DTO classes `implements`
 * contract types, decorators untouched) the api suites rls/iam/sensors must
 * still pass unchanged — that is the runtime proof of equivalence.
 */
describe('contracts', () => {
  it('LoginInput từ chối email sai định dạng', () => {
    // Mirrors @IsEmail() on LoginDto.email (invalid → 400).
    expect(
      LoginSchema.safeParse({ email: 'not-an-email', password: 'secret123' }).success,
    ).toBe(false);
    // Mirrors @MinLength(1) on LoginDto.password (empty → 400).
    expect(LoginSchema.safeParse({ email: 'a@b.co', password: '' }).success).toBe(false);
    expect(
      LoginSchema.safeParse({ email: 'a@b.co', password: 'secret123' }).success,
    ).toBe(true);
  });

  it('ChangePasswordSchema khớp rule PATCH /me/password (old min 1, new min 8)', () => {
    expect(
      ChangePasswordSchema.safeParse({ oldPassword: '', newPassword: 'newsecret1' }).success,
    ).toBe(false);
    expect(
      ChangePasswordSchema.safeParse({ oldPassword: 'old1', newPassword: 'short' }).success,
    ).toBe(false);
    expect(
      ChangePasswordSchema.safeParse({ oldPassword: 'old1', newPassword: 'newsecret1' })
        .success,
    ).toBe(true);
  });

  it('ApiError đúng shape {code,message,details}', () => {
    expect(ApiErrorSchema.safeParse({ code: 'E', message: 'm' }).success).toBe(true);
    expect(
      ApiErrorSchema.safeParse({ code: 'E', message: 'm', details: { a: 1 } }).success,
    ).toBe(true);
    expect(ApiErrorSchema.safeParse({ message: 'm' }).success).toBe(false);
  });

  it('MeResponse đủ 6 fields đúng types', () => {
    const base = {
      id: 'u1',
      email: 'a@b.co',
      name: 'A',
      role: 'MANAGER',
      departmentId: 'd1',
      managedDepartmentIds: ['d1'],
    };
    expect(MeResponseSchema.safeParse(base).success).toBe(true);
    // departmentId nullable; managed list may be empty (verbatim R2 shape).
    expect(
      MeResponseSchema.safeParse({ ...base, departmentId: null, managedDepartmentIds: [] })
        .success,
    ).toBe(true);
    const { role: _omitted, ...missing } = base;
    expect(MeResponseSchema.safeParse(missing).success).toBe(false);
    expect(MeResponseSchema.safeParse({ ...base, role: 'BOSS' }).success).toBe(false);
  });

  it('NotifyPayload/SearchQuery defaults đúng', () => {
    expect(
      NotifyPayloadSchema.safeParse({ channel: 'EMAIL', recipient: 'a@b.co' }).success,
    ).toBe(true);
    expect(
      NotifyPayloadSchema.safeParse({ channel: 'SMS', recipient: 'x' }).success,
    ).toBe(false);
    const q = SearchQuerySchema.parse({ q: 'hello' });
    expect(q.limit).toBe(20);
    expect(q.offset).toBe(0);
  });

  it('NotifyStatus chấp nhận đúng 4 giá trị DB (PENDING/SENT/FAILED/DEAD)', () => {
    // Mirrors schema.prisma NotifStatus (PENDING|SENT|FAILED|DEAD) — the API
    // GET /notifications returns these verbatim; QUEUED never exists in DB.
    for (const status of ['PENDING', 'SENT', 'FAILED', 'DEAD']) {
      expect(NotifyStatusSchema.safeParse(status).success).toBe(true);
    }
    expect(NotifyStatusSchema.safeParse('QUEUED').success).toBe(false);
    expect(NotifyStatusSchema.safeParse('nope').success).toBe(false);
  });

  it('4W payload thiếu field bị từ chối', () => {
    // Missing `where` → rejected (SensorsInterceptor returns 422 TASK_4W_INCOMPLETE).
    expect(
      TaskPayload4WSchema.safeParse({ what: 'a', who: 'b', when: 'c' }).success,
    ).toBe(false);
    // Empty string counts as missing in the 4W guard (`=== ''` check).
    expect(
      TaskPayload4WSchema.safeParse({ what: 'a', who: 'b', when: 'c', where: '' }).success,
    ).toBe(false);
    // flow/action pass through untouched (LDP layer reads them, R6 stub).
    const ok = TaskPayload4WSchema.safeParse({
      what: 'a',
      who: 'b',
      when: 'c',
      where: 'd',
      flow: 'DIRECT',
      action: 'read',
    });
    expect(ok.success).toBe(true);
  });

  it('index re-export mọi schema + openApiComponents liệt kê đủ', () => {
    for (const key of [
      'LoginInput',
      'ChangePasswordInput',
      'MeResponse',
      'ApiError',
      'CreateDepartmentInput',
      'UpdateDepartmentInput',
      'UpdateUserInput',
      'TaskPayload4W',
      'NotifyPayload',
      'SearchQuery',
      'SearchResult',
    ]) {
      expect(openApiComponents.schemas).toHaveProperty(key);
    }
  });

  it('QSocial schemas validate post creation, comments, and feed filters', () => {
    expect(CreateSocialPostSchema.safeParse({ content: '   ' }).success).toBe(false);
    const created = CreateSocialPostSchema.parse({ content: 'Chào buổi sáng cả công ty' });
    expect(created.category).toBe('SHARING');

    expect(CreateSocialPostSchema.safeParse({ content: 'Hi', category: 'INVALID' }).success).toBe(false);
    expect(CreateSocialCommentSchema.safeParse({ content: '' }).success).toBe(false);
    expect(CreateSocialCommentSchema.safeParse({ content: 'Đồng ý với đề xuất này' }).success).toBe(true);

    const feedQuery = SocialFeedQuerySchema.parse({ pinnedOnly: 'true', page: '2' });
    expect(feedQuery.pinnedOnly).toBe(true);
    expect(feedQuery.page).toBe(2);
    expect(feedQuery.pageSize).toBe(20);
  });

  it('QTask Phase 1 schemas validate 4-state workflow, checklists, dependencies, tags, and recurrence', () => {
    for (const status of ['Cần làm', 'Đang làm', 'Chờ duyệt', 'Hoàn thành']) {
      expect(TaskStatusSchema.safeParse(status).success).toBe(true);
    }
    expect(TaskStatusSchema.safeParse('Quá hạn').success).toBe(false);
    expect(TaskStatusFilterSchema.safeParse('Quá hạn').success).toBe(true);

    for (const rule of ['DAILY', 'WEEKLY', 'MONTHLY']) {
      expect(TaskRecurrenceRuleSchema.safeParse(rule).success).toBe(true);
    }
    expect(TaskRecurrenceRuleSchema.safeParse('YEARLY').success).toBe(false);

    for (const color of ['blue', 'green', 'amber', 'red', 'purple', 'neutral']) {
      expect(TagColorSchema.safeParse(color).success).toBe(true);
    }

    const createdTask = CreateTaskSchema.parse({
      what: 'Báo cáo tuần',
      who: 'u1',
      when: '2026-11-30',
      where: 'QTask',
      status: 'Cần làm',
      parentTaskId: 'parent-1',
      recurrenceRule: 'WEEKLY',
      recurrenceEndDate: '2026-12-31',
      tagIds: ['tag-1', 'tag-2'],
    });
    expect(createdTask.status).toBe('Cần làm');
    expect(createdTask.parentTaskId).toBe('parent-1');
    expect(createdTask.recurrenceRule).toBe('WEEKLY');

    const updatedTask = UpdateTaskSchema.parse({
      status: 'Cần làm',
      parentTaskId: null,
      recurrenceRule: null,
      recurrenceEndDate: null,
      tagIds: [],
      version: '2',
    });
    expect(updatedTask.parentTaskId).toBeNull();
    expect(updatedTask.version).toBe(2);
    expect(UpdateTaskSchema.safeParse({ status: 'Đang làm', version: 'bad' }).success).toBe(false);
    expect(UpdateTaskSchema.safeParse({ status: 'Đang làm', version: null }).success).toBe(false);

    const query = TaskQuerySchema.parse({
      status: 'Quá hạn',
      overdue: 'true',
      blocked: 'true',
      tagId: 'tag-1',
      parentTaskId: 'root',
    });
    expect(query.overdue).toBe(true);
    expect(query.blocked).toBe(true);
    expect(query.tagId).toBe('tag-1');

    expect(CreateChecklistItemSchema.safeParse({ title: '   ' }).success).toBe(false);
    expect(CreateChecklistItemSchema.parse({ title: 'Kiểm tra chứng từ' }).title).toBe('Kiểm tra chứng từ');
    expect(UpdateChecklistItemSchema.parse({ isDone: true, position: 2 }).isDone).toBe(true);
    expect(ConvertChecklistItemSchema.parse({ assigneeId: 'u2', dueDate: '2026-12-01' }).dueDate).toBe('2026-12-01');

    expect(AddTaskDependencySchema.safeParse({ dependsOnTaskId: '' }).success).toBe(false);
    expect(AddTaskDependencySchema.parse({ dependsOnTaskId: 'task-a' }).dependsOnTaskId).toBe('task-a');

    expect(CreateTagSchema.safeParse({ name: '   ' }).success).toBe(false);
    const createdTag = CreateTagSchema.parse({ name: '  Khẩn cấp  ' });
    expect(createdTag.name).toBe('Khẩn cấp');
    expect(createdTag.color).toBe('blue');
    expect(UpdateTagSchema.parse({ color: 'red' }).color).toBe('red');
    expect(SetTaskTagsSchema.parse({ tagIds: ['t1', 't2'] }).tagIds).toEqual(['t1', 't2']);
  });
});
