import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AddTaskDependencySchema,
  ConvertChecklistItemSchema,
  CreateChecklistItemSchema,
  CreateTaskSchema,
  SetTaskTagsSchema,
  TaskQuerySchema,
  UpdateChecklistItemSchema,
  UpdateTaskSchema,
} from '@qsystem/contracts';
import { AuditService } from '../../../common/audit.service';
import { buildCursorPage, parseCursorOrThrow } from '../../../infrastructure/http/pagination.util';
import { OutboxService } from '../../../infrastructure/queue/outbox.service';
import { isAllowed } from '../../../prisma/prisma-scope.extension';
import type { ScopeViewer } from '../../../prisma/prisma.service';
import { presignUrl, PRESIGN_EXPIRES_SECONDS, s3ConfigFromEnv } from '../../../storage/sigv4';
import {
  TASK_ENRICH_INCLUDE,
  assertIsoDate,
  canAdvanceTaskStatus,
  computeNextRecurrenceIsoDate,
  serializeEnrichedTask,
  taskError,
  todayIsoDate,
  type EnrichedPrismaTask,
} from '../domain/task.rules';
import { TaskRepository } from '../infrastructure/task.repository';

@Injectable()
export class TaskService {
  constructor(
    @Inject(TaskRepository) private readonly repo: TaskRepository,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  private client(viewer: ScopeViewer) {
    return this.repo.scoped(viewer);
  }

  private async assertTaskVisible(viewer: ScopeViewer, taskId: string) {
    const task = await this.repo.findById(viewer, taskId);
    if (!task) throw taskError('NOT_FOUND', 'Task not found', HttpStatus.NOT_FOUND);
    return task;
  }

  private async assertTaskWritable(viewer: ScopeViewer, taskId: string) {
    const task = await this.assertTaskVisible(viewer, taskId);
    if (task.flow === 'DIRECT' && viewer.role === 'MANAGER') {
      await this.audit.writeAudit({
        actorId: viewer.id,
        action: 'FLOW2_BLOCKED',
        entity: 'TASK',
        entityId: taskId,
      });
      throw taskError(
        'FLOW2_MONITOR_ONLY',
        'Direct-flow tasks are monitor-only for managers',
        HttpStatus.FORBIDDEN,
      );
    }
    if (viewer.role === 'EMPLOYEE' && task.assigneeId && task.assigneeId !== viewer.id) {
      throw taskError(
        'FORBIDDEN',
        'Employees may only modify tasks assigned to them',
        HttpStatus.FORBIDDEN,
      );
    }
    return task;
  }

  private async assertValidParentTask(
    viewer: ScopeViewer,
    taskId: string | null,
    parentTaskId: string | null | undefined,
  ): Promise<void> {
    if (!parentTaskId) return;
    if (taskId && parentTaskId === taskId) {
      throw taskError('HIERARCHY_CYCLE', 'Task cannot be its own parent', HttpStatus.CONFLICT);
    }
    const parent = await this.client(viewer).task.findUnique({
      where: { id: parentTaskId },
      select: {
        id: true,
        parentTaskId: true,
        ownerId: true,
        assigneeId: true,
        departmentId: true,
      },
    });
    if (!parent) {
      throw taskError('NOT_FOUND', 'Parent task not found', HttpStatus.NOT_FOUND);
    }
    if (!taskId) return;

    const hasCycle = await this.repo.checkParentCycle(taskId, parentTaskId);
    if (hasCycle) {
      throw taskError('HIERARCHY_CYCLE', 'Task hierarchy cycle detected', HttpStatus.CONFLICT);
    }
  }

  private async recalculateChecklistProgressTx(tx: Prisma.TransactionClient, taskId: string) {
    const items = await tx.taskChecklistItem.findMany({
      where: { taskId },
      select: { isDone: true },
    });
    const checklistTotal = items.length;
    const checklistDone = items.filter((i) => i.isDone).length;
    const progress = checklistTotal > 0 ? Math.round((checklistDone / checklistTotal) * 100) : 0;
    await tx.task.update({
      where: { id: taskId },
      data: { progress, version: { increment: 1 } },
    });
    return { checklistDone, checklistTotal, progress };
  }

  async listTasks(viewer: ScopeViewer, rawQuery: Record<string, unknown>) {
    const parsed = TaskQuerySchema.safeParse(rawQuery ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid task query', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    const {
      status,
      overdue,
      blocked,
      departmentId,
      ownerId,
      assigneeId,
      projectId,
      workPackageId,
      parentTaskId,
      tagId,
      tagIds,
      q,
      cursor,
      limit,
      page,
      pageSize,
    } = parsed.data;
    const trimmedQ = q?.trim();
    const filterOverdue = overdue === true || status === 'Quá hạn';
    const workflowStatus = status && status !== 'Quá hạn' ? status : undefined;
    const mergedTagIds = Array.from(
      new Set([...(tagId ? [tagId] : []), ...(tagIds ?? [])]),
    );

    const where: Prisma.TaskWhereInput = {
      ...(filterOverdue
        ? {
            status: workflowStatus ?? { not: 'Hoàn thành' },
            dueDate: { lt: todayIsoDate() },
          }
        : workflowStatus
          ? { status: workflowStatus }
          : {}),
      ...(blocked === true
        ? {
            blockedBy: {
              some: {
                dependsOnTask: { status: { not: 'Hoàn thành' } },
              },
            },
          }
        : {}),
      ...(departmentId ? { departmentId } : {}),
      ...(ownerId ? { ownerId } : {}),
      ...(assigneeId ? { assigneeId } : {}),
      ...(projectId ? { projectId } : {}),
      ...(workPackageId ? { workPackageId } : {}),
      ...(parentTaskId !== undefined
        ? { parentTaskId: parentTaskId === 'root' ? null : parentTaskId }
        : {}),
      ...(mergedTagIds.length > 0 ? { taskTags: { some: { tagId: { in: mergedTagIds } } } } : {}),
      ...(trimmedQ
        ? {
            OR: [
              { code: { contains: trimmedQ, mode: 'insensitive' } },
              { title: { contains: trimmedQ, mode: 'insensitive' } },
              { what: { contains: trimmedQ, mode: 'insensitive' } },
              { assigneeName: { contains: trimmedQ, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    if (cursor !== undefined || limit !== undefined) {
      const effectiveLimit = limit ?? pageSize;
      const decoded = parseCursorOrThrow(cursor);
      const { rowsPlusOne, total } = await this.repo.findManyCursor(
        viewer,
        where,
        decoded?.id ?? null,
        effectiveLimit,
      );
      const cursorPage = buildCursorPage(rowsPlusOne, effectiveLimit, (row) => row.createdAt);
      return {
        items: cursorPage.items.map((row) => serializeEnrichedTask(row)),
        total,
        page,
        pageSize: effectiveLimit,
        pageInfo: cursorPage.pageInfo,
      };
    }

    const { rows, total } = await this.repo.findManyOffset(viewer, where, page, pageSize);
    return {
      items: rows.map((row) => serializeEnrichedTask(row)),
      total,
      page,
      pageSize,
    };
  }

  async createTask(viewer: ScopeViewer, raw: unknown) {
    const parsed = CreateTaskSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid task payload', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    const body = parsed.data;
    const candidateUserId = body.assigneeId ?? body.who;
    if (!body.parentTaskId) {
      if (viewer.role === 'EMPLOYEE') {
        throw taskError(
          'FORBIDDEN',
          'Ngoại trừ Giám đốc, nhân viên không có quyền tự tạo công việc cho bản thân',
          HttpStatus.FORBIDDEN,
        );
      }
      if (viewer.role === 'MANAGER' && (!candidateUserId || candidateUserId === viewer.id)) {
        throw taskError(
          'FORBIDDEN',
          'Ngoại trừ Giám đốc, quản lý không thể tự tạo công việc cho bản thân',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const matchedAssignee = candidateUserId
      ? await this.client(viewer).user.findUnique({
          where: { id: candidateUserId },
          select: { id: true, name: true, email: true, departmentId: true },
        })
      : null;
    if (!body.parentTaskId && viewer.role === 'MANAGER' && matchedAssignee?.id === viewer.id) {
      throw taskError(
        'FORBIDDEN',
        'Ngoại trừ Giám đốc, quản lý không thể tự tạo công việc cho bản thân',
        HttpStatus.FORBIDDEN,
      );
    }

    assertIsoDate(body.dueDate);
    assertIsoDate(body.recurrenceEndDate);
    await this.assertValidParentTask(viewer, null, body.parentTaskId);
    const ownerId = viewer.id;
    const departmentId =
      body.departmentId !== undefined
        ? body.departmentId
        : (matchedAssignee?.departmentId ??
            (viewer.managedDepartmentIds[0] ?? viewer.departmentId ?? null));

    if (
      viewer.role === 'MANAGER' &&
      departmentId &&
      !viewer.managedDepartmentIds.includes(departmentId)
    ) {
      throw taskError('FORBIDDEN', 'Cannot assign task outside managed departments', HttpStatus.FORBIDDEN);
    }
    if (viewer.role === 'EMPLOYEE' && departmentId && departmentId !== viewer.departmentId) {
      throw taskError('FORBIDDEN', 'Cannot assign task outside your department', HttpStatus.FORBIDDEN);
    }
    let resolvedProjectId = body.projectId ?? null;
    if (body.workPackageId) {
      const workPackage = await this.client(viewer).workPackage.findUnique({
        where: { id: body.workPackageId },
        select: { id: true, managerId: true, projectId: true },
      });
      if (!workPackage) throw taskError('NOT_FOUND', 'Work package not found', HttpStatus.NOT_FOUND);
      if (viewer.role === 'MANAGER' && workPackage.managerId !== viewer.id) {
        throw taskError('FORBIDDEN', 'Only the package manager may assign package tasks', HttpStatus.FORBIDDEN);
      }
      if (viewer.role === 'EMPLOYEE') {
        throw taskError('FORBIDDEN', 'Employees cannot assign package tasks', HttpStatus.FORBIDDEN);
      }
      if (resolvedProjectId && workPackage.projectId !== resolvedProjectId) {
        throw taskError('INVALID_INPUT', 'Work package does not belong to selected project', HttpStatus.BAD_REQUEST);
      }
      resolvedProjectId = resolvedProjectId ?? workPackage.projectId;
    }
    if (!resolvedProjectId) {
      throw taskError('PROJECT_REQUIRED', 'Công việc bắt buộc phải thuộc một dự án', HttpStatus.BAD_REQUEST);
    }
    const matchedProject = await this.client(viewer).project.findUnique({
      where: { id: resolvedProjectId },
      select: { id: true },
    });
    if (!matchedProject) {
      throw taskError('NOT_FOUND', 'Project not found', HttpStatus.NOT_FOUND);
    }
    if (body.assignmentMode === 'PACKAGE_TO_MANAGER' && viewer.role !== 'DIRECTOR') {
      throw taskError('FORBIDDEN', 'Only DIRECTOR may assign work packages', HttpStatus.FORBIDDEN);
    }
    if (!isAllowed('task', viewer, { ownerId, departmentId })) {
      throw taskError('FORBIDDEN', 'Insufficient permission to create task in scope', HttpStatus.FORBIDDEN);
    }

    const departmentManager =
      body.assignmentMode === 'TASK_TO_EMPLOYEE' && matchedAssignee?.departmentId
        ? await this.client(viewer).user.findFirst({
            where: { departmentId: matchedAssignee.departmentId, role: 'MANAGER' },
            select: { id: true },
          })
        : null;

    const code = await this.repo.nextTaskCode();
    const uniqueTagIds = body.tagIds ? Array.from(new Set(body.tagIds)) : [];
    try {
      const createdRow = await this.repo.runAsUser(viewer, async (tx) => {
        const created = await tx.task.create({
          data: {
            code,
            title: body.title?.trim() || body.what,
            what: body.what,
            who: body.who,
            when: body.when,
            where: body.where,
            status: body.status ?? 'Cần làm',
            completedAt: body.status === 'Hoàn thành' ? new Date() : null,
            priority: body.priority ?? 'NORMAL',
            flow: body.flow ?? null,
            dueDate: body.dueDate?.trim() || body.when,
            assigneeId: body.assigneeId ?? matchedAssignee?.id ?? null,
            assigneeName: body.assigneeName?.trim() || matchedAssignee?.name || body.who,
            ownerId,
            departmentId,
            tenantId: null,
            projectId: resolvedProjectId,
            workPackageId: body.workPackageId ?? null,
            assignmentMode: body.assignmentMode ?? 'TASK_TO_EMPLOYEE',
            progress: body.progress ?? 0,
            parentTaskId: body.parentTaskId ?? null,
            recurrenceRule: body.recurrenceRule ?? null,
            recurrenceEndDate: body.recurrenceEndDate ?? null,
            ...(uniqueTagIds.length > 0
              ? {
                  taskTags: {
                    create: uniqueTagIds.map((tagId) => ({ tagId })),
                  },
                }
              : {}),
          },
          include: TASK_ENRICH_INCLUDE,
        });

        await this.audit.writeAuditInTx(tx, {
          actorId: viewer.id,
          action: 'CREATE',
          entity: 'Task',
          entityId: created.id,
          newData: {
            code: created.code,
            title: created.title,
            status: created.status,
            priority: created.priority,
            ownerId: created.ownerId,
            departmentId: created.departmentId,
          },
        });

        await this.outbox.publishInTx(tx, 'TaskCreated.v1', {
          aggregateType: 'Task',
          aggregateId: created.id,
          actorId: viewer.id,
          payload: {
            taskId: created.id,
            taskCode: created.code,
            title: created.title,
            status: created.status,
            priority: created.priority,
            ownerId: created.ownerId,
            assigneeId: created.assigneeId,
            assigneeEmail: matchedAssignee?.email ?? null,
            departmentId: created.departmentId,
            projectId: created.projectId,
            assignmentMode: created.assignmentMode,
          },
        });

        if (created.assigneeId) {
          await this.outbox.publishInTx(tx, 'TaskAssigned.v1', {
            aggregateType: 'Task',
            aggregateId: created.id,
            actorId: viewer.id,
            payload: {
              taskId: created.id,
              taskCode: created.code,
              title: created.title,
              assigneeId: created.assigneeId,
              assigneeEmail: matchedAssignee?.email ?? null,
              assigneeName: created.assigneeName,
              assignedById: viewer.id,
              departmentId: created.departmentId,
              managerId: departmentManager?.id ?? null,
              assignmentMode: created.assignmentMode,
              isReassignment: false,
            },
          });
        }

        return created;
      });

      const task = serializeEnrichedTask(createdRow);
      return { ok: true as const, task };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
        throw taskError('BAD_REQUEST', 'Unknown departmentId or ownerId', HttpStatus.BAD_REQUEST);
      }
      throw err;
    }
  }

  async updateTask(viewer: ScopeViewer, id: string, raw: unknown) {
    const parsed = UpdateTaskSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid task update payload', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    const body = parsed.data;
    assertIsoDate(body.dueDate);
    assertIsoDate(body.recurrenceEndDate);
    const existing = await this.repo.findById(viewer, id);
    if (!existing) {
      if (viewer.role === 'DIRECTOR') {
        throw taskError('NOT_FOUND', 'Task not found', HttpStatus.NOT_FOUND);
      }
      throw taskError('FORBIDDEN', 'Insufficient permission', HttpStatus.FORBIDDEN);
    }
    if (body.parentTaskId !== undefined) {
      await this.assertValidParentTask(viewer, id, body.parentTaskId);
    }

    const nextDepartmentId = body.departmentId !== undefined ? body.departmentId : existing.departmentId;
    const nextAssigneeId = body.assigneeId !== undefined ? body.assigneeId : existing.assigneeId;
    const nextAssignee = nextAssigneeId
      ? await this.client(viewer).user.findUnique({
          where: { id: nextAssigneeId },
          select: { id: true, name: true, email: true, departmentId: true },
        })
      : null;
    if (nextAssigneeId && !nextAssignee) {
      throw taskError('BAD_REQUEST', 'Unknown assignee', HttpStatus.BAD_REQUEST);
    }
    if (viewer.role === 'EMPLOYEE' && body.assigneeId !== undefined && body.assigneeId !== existing.assigneeId) {
      throw taskError('FORBIDDEN', 'Employees cannot reassign tasks', HttpStatus.FORBIDDEN);
    }
    if (viewer.role === 'MANAGER' && nextAssignee?.departmentId && !viewer.managedDepartmentIds.includes(nextAssignee.departmentId)) {
      throw taskError('FORBIDDEN', 'Cannot assign task outside managed departments', HttpStatus.FORBIDDEN);
    }
    if (existing.flow === 'DIRECT' && viewer.role === 'MANAGER') {
      throw taskError('FLOW2_MONITOR_ONLY', 'Direct-flow tasks are monitor-only for managers', HttpStatus.FORBIDDEN);
    }
    if (body.flow !== undefined && body.flow !== existing.flow && viewer.role !== 'DIRECTOR') {
      throw taskError('FORBIDDEN', 'Only DIRECTOR may change task flow', HttpStatus.FORBIDDEN);
    }
    if (body.status !== undefined && !canAdvanceTaskStatus(existing.status, body.status)) {
      throw taskError('INVALID_TRANSITION', 'Task status transition is not allowed', HttpStatus.CONFLICT);
    }
    if (
      viewer.role === 'MANAGER' &&
      nextDepartmentId &&
      !viewer.managedDepartmentIds.includes(nextDepartmentId)
    ) {
      throw taskError('FORBIDDEN', 'Cannot move task outside managed departments', HttpStatus.FORBIDDEN);
    }
    if (viewer.role === 'EMPLOYEE' && nextDepartmentId !== existing.departmentId) {
      throw taskError('FORBIDDEN', 'Employees cannot reassign task departments', HttpStatus.FORBIDDEN);
    }
    if (body.projectId === null) {
      throw taskError('PROJECT_REQUIRED', 'Công việc bắt buộc phải thuộc một dự án', HttpStatus.BAD_REQUEST);
    }
    if (body.projectId !== undefined) {
      const matchedProject = await this.client(viewer).project.findUnique({
        where: { id: body.projectId },
        select: { id: true },
      });
      if (!matchedProject) {
        throw taskError('NOT_FOUND', 'Project not found', HttpStatus.NOT_FOUND);
      }
    }
    if (
      body.progress !== undefined &&
      viewer.role === 'EMPLOYEE' &&
      nextAssigneeId !== viewer.id
    ) {
      throw taskError('FORBIDDEN', 'Employees may only update progress on their own tasks', HttpStatus.FORBIDDEN);
    }

    try {
      const uniqueTagIds = body.tagIds !== undefined ? Array.from(new Set(body.tagIds)) : undefined;
      if (uniqueTagIds && uniqueTagIds.length > 0) {
        const foundTags = await this.client(viewer).tag.count({
          where: { id: { in: uniqueTagIds } },
        });
        if (foundTags !== uniqueTagIds.length) {
          throw taskError('BAD_REQUEST', 'One or more tagIds do not exist', HttpStatus.BAD_REQUEST);
        }
      }
      const initialRow = await this.repo.runAsUser(viewer, async (tx) => {
        const claimed = await tx.task.updateMany({
          where: { id, version: body.version ?? existing.version },
          data: {
            ...(body.title !== undefined ? { title: body.title } : {}),
            ...(body.what !== undefined ? { what: body.what } : {}),
            ...(body.who !== undefined ? { who: body.who } : {}),
            ...(body.when !== undefined ? { when: body.when } : {}),
            ...(body.where !== undefined ? { where: body.where } : {}),
            ...(body.status !== undefined
              ? {
                  status: body.status,
                  completedAt:
                    body.status === 'Hoàn thành'
                      ? (existing.status === 'Hoàn thành' ? existing.completedAt ?? new Date() : new Date())
                      : null,
                }
              : {}),
            ...(body.priority !== undefined ? { priority: body.priority } : {}),
            ...(body.flow !== undefined ? { flow: body.flow } : {}),
            ...(body.dueDate !== undefined ? { dueDate: body.dueDate } : {}),
            ...(body.assigneeId !== undefined ? { assigneeId: body.assigneeId } : {}),
            ...(body.assigneeName !== undefined
              ? { assigneeName: body.assigneeName }
              : nextAssignee
                ? { assigneeName: nextAssignee.name }
                : {}),
            ...(body.departmentId !== undefined ? { departmentId: body.departmentId } : {}),
            ...(body.projectId !== undefined ? { projectId: body.projectId } : {}),
            ...(body.workPackageId !== undefined ? { workPackageId: body.workPackageId } : {}),
            ...(body.assignmentMode !== undefined ? { assignmentMode: body.assignmentMode } : {}),
            ...(body.progress !== undefined ? { progress: body.progress } : {}),
            ...(body.parentTaskId !== undefined ? { parentTaskId: body.parentTaskId } : {}),
            ...(body.recurrenceRule !== undefined ? { recurrenceRule: body.recurrenceRule } : {}),
            ...(body.recurrenceEndDate !== undefined ? { recurrenceEndDate: body.recurrenceEndDate } : {}),
            version: { increment: 1 },
          },
        });
        if (claimed.count === 0) {
          throw taskError('CONFLICT', 'Task was changed by another user', HttpStatus.CONFLICT);
        }
        if (uniqueTagIds !== undefined) {
          await tx.taskTag.deleteMany({ where: { taskId: id } });
          if (uniqueTagIds.length > 0) {
            await tx.taskTag.createMany({
              data: uniqueTagIds.map((tagId) => ({ taskId: id, tagId })),
              skipDuplicates: true,
            });
          }
        }
        const updated = await tx.task.findUniqueOrThrow({
          where: { id },
          include: TASK_ENRICH_INCLUDE,
        });

        await this.audit.writeAuditInTx(tx, {
          actorId: viewer.id,
          action: 'UPDATE',
          entity: 'Task',
          entityId: updated.id,
          oldData: {
            status: existing.status,
            priority: existing.priority,
            departmentId: existing.departmentId,
            assigneeId: existing.assigneeId,
          },
          newData: {
            status: updated.status,
            priority: updated.priority,
            departmentId: updated.departmentId,
            assigneeId: updated.assigneeId,
          },
        });

        if (updated.assigneeId && updated.assigneeId !== existing.assigneeId) {
          await this.outbox.publishInTx(tx, 'TaskAssigned.v1', {
            aggregateType: 'Task',
            aggregateId: updated.id,
            actorId: viewer.id,
            payload: {
              taskId: updated.id,
              taskCode: updated.code,
              title: updated.title,
              assigneeId: updated.assigneeId,
              assigneeEmail: nextAssignee?.email ?? null,
              assigneeName: updated.assigneeName,
              assignedById: viewer.id,
              departmentId: updated.departmentId,
              assignmentMode: updated.assignmentMode,
              isReassignment: true,
            },
          });
        }

        if (updated.status !== existing.status) {
          await this.outbox.publishInTx(tx, 'TaskStatusChanged.v1', {
            aggregateType: 'Task',
            aggregateId: updated.id,
            actorId: viewer.id,
            payload: {
              taskId: updated.id,
              taskCode: updated.code,
              title: updated.title,
              previousStatus: existing.status,
              nextStatus: updated.status,
              changedById: viewer.id,
              assigneeId: updated.assigneeId,
              departmentId: updated.departmentId,
            },
          });
        }

        return updated;
      });

      let spawnedNextTask: ReturnType<typeof serializeEnrichedTask> | null = null;
      let finalRow = initialRow;
      if (existing.status !== 'Hoàn thành' && initialRow.status === 'Hoàn thành') {
        spawnedNextTask = await this.maybeSpawnNextRecurringTask(viewer, initialRow);
        if (spawnedNextTask) {
          finalRow = await this.repo.findByIdEnriched(viewer, id);
        }
      }
      const task = serializeEnrichedTask(finalRow);
      return { ok: true as const, task, spawnedNextTask };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
        throw taskError('BAD_REQUEST', 'Unknown departmentId', HttpStatus.BAD_REQUEST);
      }
      throw err;
    }
  }

  async listTaskComments(viewer: ScopeViewer, taskId: string) {
    await this.assertTaskVisible(viewer, taskId);
    return this.client(viewer).taskComment.findMany({
      where: { taskId },
      orderBy: { createdAt: 'asc' },
      include: { author: { select: { id: true, name: true } } },
    });
  }

  async addTaskComment(viewer: ScopeViewer, taskId: string, raw: unknown) {
    await this.assertTaskVisible(viewer, taskId);
    const text = typeof (raw as { text?: unknown })?.text === 'string'
      ? (raw as { text: string }).text.trim()
      : '';
    if (!text) throw taskError('INVALID_INPUT', 'Comment text is required', HttpStatus.BAD_REQUEST);
    const comment = await this.client(viewer).taskComment.create({
      data: { taskId, authorId: viewer.id, text },
      include: { author: { select: { id: true, name: true } } },
    });
    await this.client(viewer).taskHistory.create({
      data: { taskId, actorId: viewer.id, text: `${viewer.id} đã thêm bình luận mới` },
    });
    return comment;
  }

  async listTaskHistory(viewer: ScopeViewer, taskId: string) {
    await this.assertTaskVisible(viewer, taskId);
    return this.client(viewer).taskHistory.findMany({
      where: { taskId },
      orderBy: { createdAt: 'asc' },
      include: { actor: { select: { id: true, name: true } } },
    });
  }

  async addTaskHistory(viewer: ScopeViewer, taskId: string, raw: unknown) {
    await this.assertTaskVisible(viewer, taskId);
    const text = typeof (raw as { text?: unknown })?.text === 'string'
      ? (raw as { text: string }).text.trim()
      : '';
    if (!text) throw taskError('INVALID_INPUT', 'History text is required', HttpStatus.BAD_REQUEST);
    return this.client(viewer).taskHistory.create({ data: { taskId, actorId: viewer.id, text } });
  }

  async addTaskAttachment(viewer: ScopeViewer, taskId: string, raw: unknown) {
    await this.assertTaskVisible(viewer, taskId);
    const body = raw as { name?: unknown; storageKey?: unknown; size?: unknown; mimeType?: unknown };
    if (typeof body.name !== 'string' || typeof body.storageKey !== 'string') {
      throw taskError('INVALID_INPUT', 'Attachment name and storageKey are required', HttpStatus.BAD_REQUEST);
    }
    const attachment = await this.client(viewer).taskAttachment.create({
      data: {
        taskId,
        uploaderId: viewer.id,
        name: body.name.trim(),
        storageKey: body.storageKey,
        size: typeof body.size === 'number' ? body.size : null,
        mimeType: typeof body.mimeType === 'string' ? body.mimeType : null,
      },
    });
    await this.client(viewer).taskHistory.create({
      data: { taskId, actorId: viewer.id, text: `${viewer.id} đã đính kèm ${body.name.trim()}` },
    });
    return attachment;
  }

  async listTaskAttachments(viewer: ScopeViewer, taskId: string) {
    await this.assertTaskVisible(viewer, taskId);
    return this.client(viewer).taskAttachment.findMany({ where: { taskId }, orderBy: { createdAt: 'asc' } });
  }

  async getTaskAttachmentDownload(viewer: ScopeViewer, taskId: string, attachmentId: string) {
    await this.assertTaskVisible(viewer, taskId);
    const attachment = await this.client(viewer).taskAttachment.findUnique({ where: { id: attachmentId } });
    if (!attachment || attachment.taskId !== taskId) {
      throw taskError('NOT_FOUND', 'Attachment not found', HttpStatus.NOT_FOUND);
    }
    return {
      id: attachment.id,
      name: attachment.name,
      storageKey: attachment.storageKey,
      url: presignUrl(s3ConfigFromEnv(), 'GET', 'qsystem-docs', attachment.storageKey, PRESIGN_EXPIRES_SECONDS, {
        'response-content-disposition': `attachment; filename="${attachment.name.replace(/"/g, '')}"`,
      }),
      expiresInSeconds: PRESIGN_EXPIRES_SECONDS,
    };
  }

  async deleteTaskAttachment(viewer: ScopeViewer, taskId: string, attachmentId: string) {
    await this.assertTaskVisible(viewer, taskId);
    const attachment = await this.client(viewer).taskAttachment.findUnique({ where: { id: attachmentId } });
    if (!attachment || attachment.taskId !== taskId) {
      throw taskError('NOT_FOUND', 'Attachment not found', HttpStatus.NOT_FOUND);
    }
    await this.client(viewer).taskAttachment.delete({ where: { id: attachmentId } });
    await this.client(viewer).taskHistory.create({
      data: { taskId, actorId: viewer.id, text: `${viewer.id} đã xóa đính kèm ${attachment.name}` },
    });
    return { ok: true as const, id: attachmentId };
  }

  async listTaskChecklist(viewer: ScopeViewer, taskId: string) {
    await this.assertTaskVisible(viewer, taskId);
    return this.client(viewer).taskChecklistItem.findMany({
      where: { taskId },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async addTaskChecklistItem(viewer: ScopeViewer, taskId: string, raw: unknown) {
    await this.assertTaskWritable(viewer, taskId);
    const parsed = CreateChecklistItemSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid checklist item', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    return this.repo.runAsUser(viewer, async (tx) => {
      const agg = await tx.taskChecklistItem.aggregate({
        where: { taskId },
        _max: { position: true },
      });
      const nextPos = (agg._max.position ?? -1) + 1;
      const item = await tx.taskChecklistItem.create({
        data: {
          taskId,
          title: parsed.data.title,
          position: parsed.data.position ?? nextPos,
          isDone: false,
        },
      });
      const stats = await this.recalculateChecklistProgressTx(tx, taskId);
      return { ok: true as const, item, ...stats };
    });
  }

  async updateTaskChecklistItem(
    viewer: ScopeViewer,
    taskId: string,
    itemId: string,
    raw: unknown,
  ) {
    await this.assertTaskWritable(viewer, taskId);
    const parsed = UpdateChecklistItemSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid checklist update', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    return this.repo.runAsUser(viewer, async (tx) => {
      const existing = await tx.taskChecklistItem.findUnique({
        where: { id: itemId },
        include: { task: true },
      });
      if (!existing || existing.taskId !== taskId) {
        throw taskError('NOT_FOUND', 'Checklist item not found', HttpStatus.NOT_FOUND);
      }
      const item = await tx.taskChecklistItem.update({
        where: { id: itemId },
        data: {
          ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
          ...(parsed.data.isDone !== undefined ? { isDone: parsed.data.isDone } : {}),
          ...(parsed.data.position !== undefined ? { position: parsed.data.position } : {}),
        },
      });
      const stats = await this.recalculateChecklistProgressTx(tx, taskId);
      return { ok: true as const, item, ...stats };
    });
  }

  async deleteTaskChecklistItem(viewer: ScopeViewer, taskId: string, itemId: string) {
    await this.assertTaskWritable(viewer, taskId);
    return this.repo.runAsUser(viewer, async (tx) => {
      const existing = await tx.taskChecklistItem.findUnique({
        where: { id: itemId },
        include: { task: true },
      });
      if (!existing || existing.taskId !== taskId) {
        throw taskError('NOT_FOUND', 'Checklist item not found', HttpStatus.NOT_FOUND);
      }
      await tx.taskChecklistItem.delete({ where: { id: itemId } });
      const stats = await this.recalculateChecklistProgressTx(tx, taskId);
      return { ok: true as const, id: itemId, ...stats };
    });
  }

  async convertChecklistItemToSubtask(
    viewer: ScopeViewer,
    taskId: string,
    itemId: string,
    raw: unknown,
  ) {
    const parentTask = await this.assertTaskWritable(viewer, taskId);
    const parsed = ConvertChecklistItemSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid subtask conversion payload', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    const existingItem = await this.client(viewer).taskChecklistItem.findUnique({
      where: { id: itemId },
      include: { task: true },
    });
    if (!existingItem || existingItem.taskId !== taskId) {
      throw taskError('NOT_FOUND', 'Checklist item not found', HttpStatus.NOT_FOUND);
    }
    if (existingItem.convertedTaskId) {
      throw taskError('CONFLICT', 'Checklist item was already converted to a subtask', HttpStatus.CONFLICT);
    }
    let inheritedWorkPackageId: string | undefined;
    if (parentTask.workPackageId && viewer.role !== 'EMPLOYEE') {
      if (viewer.role === 'DIRECTOR') {
        inheritedWorkPackageId = parentTask.workPackageId;
      } else {
        const pkg = await this.client(viewer).workPackage.findUnique({
          where: { id: parentTask.workPackageId },
          select: { id: true, managerId: true, assignedById: true },
        });
        if (pkg && pkg.managerId === viewer.id) {
          inheritedWorkPackageId = parentTask.workPackageId;
        }
      }
    }
    const dueDate = parsed.data.dueDate?.trim() || parentTask.dueDate;
    const assigneeId = parsed.data.assigneeId ?? parentTask.assigneeId ?? undefined;
    const createdSubtask = await this.createTask(viewer, {
      title: existingItem.title,
      what: existingItem.title,
      who: assigneeId ?? parentTask.who,
      when: dueDate,
      where: parentTask.where,
      dueDate,
      status: 'Cần làm',
      priority: parsed.data.priority ?? (parentTask.priority as 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT'),
      ...(assigneeId ? { assigneeId } : {}),
      ...(parsed.data.assigneeName ? { assigneeName: parsed.data.assigneeName } : {}),
      departmentId: parentTask.departmentId,
      ...(parentTask.projectId ? { projectId: parentTask.projectId } : {}),
      ...(inheritedWorkPackageId ? { workPackageId: inheritedWorkPackageId } : {}),
      parentTaskId: taskId,
    });
    const { item, ...stats } = await this.repo.runAsUser(viewer, async (tx) => {
      const updatedItem = await tx.taskChecklistItem.update({
        where: { id: itemId },
        data: { isDone: true, convertedTaskId: createdSubtask.task.id },
      });
      const nextStats = await this.recalculateChecklistProgressTx(tx, taskId);
      return { item: updatedItem, ...nextStats };
    });
    return { ok: true as const, item, subtask: createdSubtask.task, ...stats };
  }

  async listTaskSubtasks(viewer: ScopeViewer, taskId: string) {
    await this.assertTaskVisible(viewer, taskId);
    const rows = await this.client(viewer).task.findMany({
      where: { parentTaskId: taskId },
      include: TASK_ENRICH_INCLUDE,
      orderBy: [{ createdAt: 'asc' }],
    });
    return rows.map((r) => serializeEnrichedTask(r));
  }

  async listTaskDependencies(viewer: ScopeViewer, taskId: string) {
    await this.assertTaskVisible(viewer, taskId);
    const [blockedBy, blocking] = await Promise.all([
      this.client(viewer).taskDependency.findMany({
        where: { taskId },
        orderBy: { createdAt: 'asc' },
        include: {
          dependsOnTask: {
            select: {
              id: true,
              code: true,
              title: true,
              status: true,
              dueDate: true,
              assigneeName: true,
            },
          },
        },
      }),
      this.client(viewer).taskDependency.findMany({
        where: { dependsOnTaskId: taskId },
        orderBy: { createdAt: 'asc' },
        include: {
          task: {
            select: {
              id: true,
              code: true,
              title: true,
              status: true,
              dueDate: true,
              assigneeName: true,
            },
          },
        },
      }),
    ]);
    const activeBlockerCount = blockedBy.filter(
      (dep) => dep.dependsOnTask && dep.dependsOnTask.status !== 'Hoàn thành',
    ).length;
    return { blockedBy, blocking, activeBlockerCount };
  }

  async addTaskDependency(viewer: ScopeViewer, taskId: string, raw: unknown) {
    const parsed = AddTaskDependencySchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid dependency payload', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    const { dependsOnTaskId } = parsed.data;
    if (taskId === dependsOnTaskId) {
      throw taskError('DEPENDENCY_CYCLE', 'Task cannot depend on itself', HttpStatus.CONFLICT);
    }
    await this.assertTaskWritable(viewer, taskId);
    const blockerTask = await this.assertTaskVisible(viewer, dependsOnTaskId);

    const hasCycle = await this.repo.checkDependencyCycle(taskId, dependsOnTaskId);
    if (hasCycle) {
      throw taskError('DEPENDENCY_CYCLE', 'Circular task dependency detected', HttpStatus.CONFLICT);
    }

    try {
      const dependency = await this.client(viewer).taskDependency.create({
        data: { taskId, dependsOnTaskId },
        include: {
          dependsOnTask: {
            select: {
              id: true,
              code: true,
              title: true,
              status: true,
              dueDate: true,
              assigneeName: true,
            },
          },
        },
      });
      await this.client(viewer).taskHistory.create({
        data: {
          taskId,
          actorId: viewer.id,
          text: `${viewer.id} đã thêm phụ thuộc vào ${blockerTask.code}`,
        },
      });
      return { ok: true as const, dependency };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw taskError('CONFLICT', 'Dependency already exists', HttpStatus.CONFLICT);
      }
      throw err;
    }
  }

  async removeTaskDependency(viewer: ScopeViewer, taskId: string, dependsOnTaskId: string) {
    await this.assertTaskWritable(viewer, taskId);
    const deleted = await this.client(viewer).taskDependency.deleteMany({
      where: { taskId, dependsOnTaskId },
    });
    if (deleted.count === 0) {
      throw taskError('NOT_FOUND', 'Dependency not found', HttpStatus.NOT_FOUND);
    }
    return { ok: true as const, taskId, dependsOnTaskId };
  }

  async setTaskTags(viewer: ScopeViewer, taskId: string, raw: unknown) {
    await this.assertTaskWritable(viewer, taskId);
    const parsed = SetTaskTagsSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid tagIds payload', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    const uniqueTagIds = Array.from(new Set(parsed.data.tagIds));
    const updatedRow = await this.repo.runAsUser(viewer, async (tx) => {
      if (uniqueTagIds.length > 0) {
        const foundCount = await tx.tag.count({
          where: { id: { in: uniqueTagIds } },
        });
        if (foundCount !== uniqueTagIds.length) {
          throw taskError('BAD_REQUEST', 'One or more tagIds do not exist', HttpStatus.BAD_REQUEST);
        }
      }
      await tx.taskTag.deleteMany({ where: { taskId } });
      if (uniqueTagIds.length > 0) {
        await tx.taskTag.createMany({
          data: uniqueTagIds.map((tagId) => ({ taskId, tagId })),
          skipDuplicates: true,
        });
      }
      await tx.task.update({
        where: { id: taskId },
        data: { version: { increment: 1 } },
      });
      return tx.task.findUniqueOrThrow({
        where: { id: taskId },
        include: TASK_ENRICH_INCLUDE,
      });
    });
    return { ok: true as const, task: serializeEnrichedTask(updatedRow) };
  }

  private async maybeSpawnNextRecurringTask(
    viewer: ScopeViewer,
    completedRow: EnrichedPrismaTask,
  ) {
    if (!completedRow.recurrenceRule || completedRow.nextSpawnedTaskId) {
      return null;
    }
    const nextDueDate = computeNextRecurrenceIsoDate(
      completedRow.dueDate,
      completedRow.recurrenceRule,
    );
    if (!nextDueDate) return null;
    if (
      completedRow.recurrenceEndDate &&
      nextDueDate > completedRow.recurrenceEndDate.trim()
    ) {
      return null;
    }

    const checklistTemplate = await this.client(viewer).taskChecklistItem.findMany({
      where: { taskId: completedRow.id },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    });
    const tagIds = completedRow.taskTags.map((tt) => tt.tag.id);
    const nextCode = await this.repo.nextTaskCode();

    try {
      const spawnedRow = await this.repo.withIdentity(viewer.id, async (tx) => {
        const fresh = await tx.task.findUnique({
          where: { id: completedRow.id },
          select: { nextSpawnedTaskId: true },
        });
        if (!fresh || fresh.nextSpawnedTaskId) {
          return null;
        }
        const created = await tx.task.create({
          data: {
            code: nextCode,
            title: completedRow.title,
            what: completedRow.what,
            who: completedRow.who,
            when: nextDueDate,
            where: completedRow.where,
            status: 'Cần làm',
            priority: completedRow.priority,
            flow: completedRow.flow,
            dueDate: nextDueDate,
            assigneeId: completedRow.assigneeId,
            assigneeName: completedRow.assigneeName,
            ownerId: completedRow.ownerId,
            departmentId: completedRow.departmentId,
            tenantId: completedRow.tenantId,
            projectId: completedRow.projectId,
            workPackageId: completedRow.workPackageId,
            assignmentMode: completedRow.assignmentMode,
            progress: 0,
            parentTaskId: completedRow.parentTaskId,
            recurrenceRule: completedRow.recurrenceRule,
            recurrenceEndDate: completedRow.recurrenceEndDate,
            recurrenceSourceId: completedRow.recurrenceSourceId ?? completedRow.id,
            ...(checklistTemplate.length > 0
              ? {
                  checklistItems: {
                    create: checklistTemplate.map((item, idx) => ({
                      title: item.title,
                      position: idx,
                      isDone: false,
                      convertedTaskId: null,
                    })),
                  },
                }
              : {}),
            ...(tagIds.length > 0
              ? {
                  taskTags: {
                    create: tagIds.map((tagId) => ({ tagId })),
                  },
                }
              : {}),
          },
          include: TASK_ENRICH_INCLUDE,
        });
        const linked = await tx.task.updateMany({
          where: { id: completedRow.id, nextSpawnedTaskId: null },
          data: { nextSpawnedTaskId: created.id },
        });
        if (linked.count === 0) {
          throw new Error('RECURRENCE_ALREADY_SPAWNED');
        }
        return created;
      });
      return spawnedRow ? serializeEnrichedTask(spawnedRow) : null;
    } catch (err) {
      if (err instanceof Error && err.message === 'RECURRENCE_ALREADY_SPAWNED') {
        return null;
      }
      throw err;
    }
  }

  async runDueRecurringTasks(viewer: ScopeViewer) {
    if (viewer.role === 'EMPLOYEE') {
      throw taskError('FORBIDDEN', 'Only DIRECTOR or MANAGER may run due recurring tasks', HttpStatus.FORBIDDEN);
    }
    const candidates = await this.client(viewer).task.findMany({
      where: {
        recurrenceRule: { not: null },
        nextSpawnedTaskId: null,
        dueDate: { lte: todayIsoDate() },
      },
      include: TASK_ENRICH_INCLUDE,
    });
    const spawned = [];
    for (const row of candidates) {
      const next = await this.maybeSpawnNextRecurringTask(viewer, row);
      if (next) spawned.push(next);
    }
    return { ok: true as const, spawnedCount: spawned.length, spawned };
  }
}
