import { z } from 'zod';
import { RoleSchema } from './auth';

/**
 * POST /org/departments body. Mirrors OrgService.createDepartment
 * (`name` required — empty → 400 INVALID_INPUT).
 */
export const CreateDepartmentSchema = z.object({
  name: z.string().min(1),
  managerId: z.string().optional(),
  parentId: z.string().optional(),
});
export type CreateDepartmentInput = z.infer<typeof CreateDepartmentSchema>;

/** PATCH /org/departments/:id body — all fields optional. */
export const UpdateDepartmentSchema = z.object({
  name: z.string().min(1).optional(),
  managerId: z.string().optional(),
  parentId: z.string().optional(),
});
export type UpdateDepartmentInput = z.infer<typeof UpdateDepartmentSchema>;

/** PATCH /org/users/:id body — all optional, ids nullable (clear assignment). */
export const UpdateUserSchema = z.object({
  role: RoleSchema.optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'DEACTIVATED']).optional(),
  jobTitle: z.string().trim().max(120).nullable().optional(),
  departmentId: z.string().nullable().optional(),
  reportsToId: z.string().nullable().optional(),
});
export type UpdateUserInput = z.infer<typeof UpdateUserSchema>;

/** POST /org/users body — create user within authorized org scope. */
export const CreateUserSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1),
  password: z.string().min(8),
  role: RoleSchema.default('EMPLOYEE'),
  jobTitle: z.string().trim().max(120).optional(),
  departmentId: z.string().min(1).nullable().optional(),
  reportsToId: z.string().min(1).nullable().optional(),
});
export type CreateUserInput = z.infer<typeof CreateUserSchema>;

export const TaskStatusSchema = z.enum(['Cần làm', 'Đang làm', 'Chờ duyệt', 'Hoàn thành']);
export type TaskStatusDto = z.infer<typeof TaskStatusSchema>;

/** Query filter schema retaining legacy 'Quá hạn' alias for dynamic overdue filtering. */
export const TaskStatusFilterSchema = z.enum([
  'Cần làm',
  'Đang làm',
  'Chờ duyệt',
  'Hoàn thành',
  'Quá hạn',
]);
export type TaskStatusFilterDto = z.infer<typeof TaskStatusFilterSchema>;

export const TaskRecurrenceRuleSchema = z.enum(['DAILY', 'WEEKLY', 'MONTHLY']);
export type TaskRecurrenceRule = z.infer<typeof TaskRecurrenceRuleSchema>;

export const TagColorSchema = z.enum(['blue', 'green', 'amber', 'red', 'purple', 'neutral']);
export type TagColor = z.infer<typeof TagColorSchema>;

export const TaskPrioritySchema = z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']);
export type TaskPriorityDto = z.infer<typeof TaskPrioritySchema>;

export const TaskAssignmentModeSchema = z.enum(['PACKAGE_TO_MANAGER', 'TASK_TO_EMPLOYEE']);
export type TaskAssignmentMode = z.infer<typeof TaskAssignmentModeSchema>;

export const WorkPackageStatusSchema = z.enum(['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED', 'OVERDUE']);
export type WorkPackageStatus = z.infer<typeof WorkPackageStatusSchema>;

/**
 * TASK payload — preserves the SensorsInterceptor 4W guard (what/who/when/where
 * required non-empty; missing or '' -> 422 TASK_4W_INCOMPLETE) and adds typed
 * fields for PostgreSQL task persistence.
 */
export const TaskPayload4WSchema = z
  .object({
    what: z.string().min(1),
    who: z.string().min(1),
    when: z.string().min(1),
    where: z.string().min(1),
    flow: z.string().optional(),
    action: z.string().optional(),
    version: z.coerce.number().int().min(1).optional(),
  })
  .passthrough();
export type TaskPayload4W = z.infer<typeof TaskPayload4WSchema>;

export const CreateTaskSchema = TaskPayload4WSchema.extend({
  title: z.string().min(1).optional(),
  status: TaskStatusSchema.optional(),
  priority: TaskPrioritySchema.optional(),
  dueDate: z.string().min(1).optional(),
  assigneeId: z.string().min(1).optional(),
  assigneeName: z.string().min(1).optional(),
  departmentId: z.string().nullable().optional(),
  projectId: z.string().min(1).optional(),
  workPackageId: z.string().min(1).optional(),
  assignmentMode: TaskAssignmentModeSchema.optional(),
  progress: z.number().int().min(0).max(100).optional(),
  parentTaskId: z.string().min(1).nullable().optional(),
  recurrenceRule: TaskRecurrenceRuleSchema.nullable().optional(),
  recurrenceEndDate: z.string().min(1).nullable().optional(),
  tagIds: z.array(z.string().min(1)).max(20).optional(),
});
export type CreateTaskInput = z.infer<typeof CreateTaskSchema>;

export const UpdateTaskSchema = z
  .object({
    title: z.string().min(1).optional(),
    what: z.string().min(1).optional(),
    who: z.string().min(1).optional(),
    when: z.string().min(1).optional(),
    where: z.string().min(1).optional(),
    status: TaskStatusSchema.optional(),
    priority: TaskPrioritySchema.optional(),
    dueDate: z.string().min(1).optional(),
    assigneeId: z.string().nullable().optional(),
    assigneeName: z.string().min(1).optional(),
    departmentId: z.string().nullable().optional(),
    projectId: z.string().min(1).nullable().optional(),
    workPackageId: z.string().min(1).nullable().optional(),
    assignmentMode: TaskAssignmentModeSchema.optional(),
    progress: z.number().int().min(0).max(100).optional(),
    parentTaskId: z.string().min(1).nullable().optional(),
    recurrenceRule: TaskRecurrenceRuleSchema.nullable().optional(),
    recurrenceEndDate: z.string().min(1).nullable().optional(),
    tagIds: z.array(z.string().min(1)).max(20).optional(),
    version: z.coerce.number().int().min(1).optional(),
    flow: z.string().optional(),
    action: z.string().optional(),
  })
  .passthrough();
export type UpdateTaskInput = z.infer<typeof UpdateTaskSchema>;

function optionalBooleanParam() {
  return z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .transform((v) => v === true || v === 'true' || v === '1')
    .optional();
}

export const TaskQuerySchema = z.object({
  status: TaskStatusFilterSchema.optional(),
  overdue: optionalBooleanParam(),
  blocked: optionalBooleanParam(),
  departmentId: z.string().min(1).optional(),
  ownerId: z.string().min(1).optional(),
  assigneeId: z.string().min(1).optional(),
  projectId: z.string().min(1).optional(),
  workPackageId: z.string().min(1).optional(),
  parentTaskId: z.string().min(1).optional(),
  tagId: z.string().min(1).optional(),
  tagIds: z
    .union([z.string().min(1), z.array(z.string().min(1))])
    .transform((v) =>
      (Array.isArray(v) ? v : v.split(','))
        .map((item) => item.trim())
        .filter(Boolean),
    )
    .optional(),
  q: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type TaskQueryInput = z.infer<typeof TaskQuerySchema>;

export const CreateChecklistItemSchema = z.object({
  title: z.string().trim().min(1).max(300),
  position: z.number().int().min(0).optional(),
});
export type CreateChecklistItemInput = z.infer<typeof CreateChecklistItemSchema>;

export const UpdateChecklistItemSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  isDone: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
});
export type UpdateChecklistItemInput = z.infer<typeof UpdateChecklistItemSchema>;

export const ConvertChecklistItemSchema = z.object({
  assigneeId: z.string().min(1).optional(),
  assigneeName: z.string().trim().min(1).optional(),
  dueDate: z.string().min(1).optional(),
  priority: TaskPrioritySchema.optional(),
});
export type ConvertChecklistItemInput = z.infer<typeof ConvertChecklistItemSchema>;

export const AddTaskDependencySchema = z.object({
  dependsOnTaskId: z.string().trim().min(1),
});
export type AddTaskDependencyInput = z.infer<typeof AddTaskDependencySchema>;

export const CreateTagSchema = z.object({
  name: z.string().trim().min(1).max(48),
  color: TagColorSchema.default('blue'),
});
export type CreateTagInput = z.infer<typeof CreateTagSchema>;

export const UpdateTagSchema = z.object({
  name: z.string().trim().min(1).max(48).optional(),
  color: TagColorSchema.optional(),
});
export type UpdateTagInput = z.infer<typeof UpdateTagSchema>;

export const SetTaskTagsSchema = z.object({
  tagIds: z.array(z.string().min(1)).max(20),
});
export type SetTaskTagsInput = z.infer<typeof SetTaskTagsSchema>;

export const CreateWorkPackageSchema = z.object({
  projectId: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  managerId: z.string().min(1),
  dueDate: z.string().min(1).optional(),
});
export type CreateWorkPackageInput = z.infer<typeof CreateWorkPackageSchema>;

export const CreateProjectSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
});
export type CreateProjectInput = z.infer<typeof CreateProjectSchema>;

export const UpdateProjectSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
});
export type UpdateProjectInput = z.infer<typeof UpdateProjectSchema>;

export const UpdateWorkPackageSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  managerId: z.string().min(1).optional(),
  dueDate: z.string().min(1).optional(),
  status: WorkPackageStatusSchema.optional(),
  progress: z.number().int().min(0).max(100).optional(),
});
export type UpdateWorkPackageInput = z.infer<typeof UpdateWorkPackageSchema>;
