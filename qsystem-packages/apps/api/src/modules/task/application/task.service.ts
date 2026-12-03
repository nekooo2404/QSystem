import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CreateTaskSchema,
  TaskQuerySchema,
  UpdateTaskSchema,
} from '@qsystem/contracts';
import { AuditService } from '../../../common/audit.service';
import { buildCursorPage, parseCursorOrThrow } from '../../../infrastructure/http/pagination.util';
import { OutboxService } from '../../../infrastructure/queue/outbox.service';
import { isAllowed } from '../../../prisma/prisma-scope.extension';
import type { ScopeViewer } from '../../../prisma/prisma.service';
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
import { TaskAccessHelper } from './task-access.helper';
import { TaskChecklistService } from './task-checklist.service';
import { TaskCollaborationService } from './task-collaboration.service';
import { TaskDependencyService } from './task-dependency.service';

@Injectable()
export class TaskService {
  constructor(
    @Inject(TaskRepository) private readonly repo: TaskRepository,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(TaskAccessHelper) private readonly access: TaskAccessHelper,
    @Inject(TaskCollaborationService) private readonly collaboration: TaskCollaborationService,
    @Inject(TaskChecklistService) private readonly checklist: TaskChecklistService,
    @Inject(TaskDependencyService) private readonly dependencies: TaskDependencyService,
  ) {}

  private client(viewer: ScopeViewer) {
    return this.repo.scoped(viewer);
  }

  /** A scoped lookup cannot distinguish another department's user from a missing user. */
  private assertAccessibleAssignee(
    viewer: ScopeViewer,
    assignee: { id: string; departmentId: string | null } | null,
  ): void {
    if (!assignee) {
      if (viewer.role === 'DIRECTOR') {
        throw taskError('BAD_REQUEST', 'Unknown assignee', HttpStatus.BAD_REQUEST);
      }
      throw taskError('FORBIDDEN', 'Insufficient permission to assign this user', HttpStatus.FORBIDDEN);
    }
    if (
      viewer.role === 'MANAGER' && assignee.id !== viewer.id &&
      (!assignee.departmentId || !viewer.managedDepartmentIds.includes(assignee.departmentId))
    ) {
      throw taskError('FORBIDDEN', 'Cannot assign task outside managed departments', HttpStatus.FORBIDDEN);
    }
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
          select: { id: true, name: true, email: true, departmentId: true, status: true },
        })
      : null;
    if (body.assigneeId || matchedAssignee) {
      this.assertAccessibleAssignee(viewer, matchedAssignee);
      if (matchedAssignee?.status !== 'ACTIVE') {
        throw taskError('INVALID_INPUT', 'Người nhận không còn hoạt động', HttpStatus.BAD_REQUEST);
      }
    }
    if (!body.parentTaskId && viewer.role === 'MANAGER' && matchedAssignee?.id === viewer.id) {
      throw taskError(
        'FORBIDDEN',
        'Ngoại trừ Giám đốc, quản lý không thể tự tạo công việc cho bản thân',
        HttpStatus.FORBIDDEN,
      );
    }

    assertIsoDate(body.dueDate);
    assertIsoDate(body.startDate);
    assertIsoDate(body.recurrenceEndDate);
    if (body.startDate && body.startDate > (body.dueDate ?? body.when)) {
      throw taskError('INVALID_INPUT', 'Ngày bắt đầu phải trước hoặc bằng hạn chót', HttpStatus.BAD_REQUEST);
    }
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
            startDate: body.startDate ?? null,
            estimatedHours: body.estimatedHours ?? null,
            assigneeId: body.assigneeId ?? matchedAssignee?.id ?? null,
            assigneeName: body.assigneeName?.trim() || matchedAssignee?.name || body.who,
            ownerId,
            departmentId,
            tenantId: viewer.tenantId ?? null,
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
    assertIsoDate(body.startDate);
    assertIsoDate(body.recurrenceEndDate);
    const existing = await this.repo.findById(viewer, id);
    if (!existing) {
      if (viewer.role === 'DIRECTOR') {
        throw taskError('NOT_FOUND', 'Task not found', HttpStatus.NOT_FOUND);
      }
      throw taskError('FORBIDDEN', 'Insufficient permission', HttpStatus.FORBIDDEN);
    }
    const starts = body.startDate === undefined ? existing.startDate : body.startDate;
    if (starts && starts > (body.dueDate ?? existing.dueDate)) {
      throw taskError('INVALID_INPUT', 'Ngày bắt đầu phải trước hoặc bằng hạn chót', HttpStatus.BAD_REQUEST);
    }
    if (body.parentTaskId !== undefined) {
      await this.assertValidParentTask(viewer, id, body.parentTaskId);
    }

    const nextDepartmentId = body.departmentId !== undefined ? body.departmentId : existing.departmentId;
    const nextAssigneeId = body.assigneeId !== undefined ? body.assigneeId : existing.assigneeId;
    if (viewer.role === 'EMPLOYEE' && body.assigneeId !== undefined && body.assigneeId !== existing.assigneeId) {
      throw taskError('FORBIDDEN', 'Employees cannot reassign tasks', HttpStatus.FORBIDDEN);
    }
    if (existing.flow === 'DIRECT' && viewer.role === 'MANAGER') {
      throw taskError('FLOW2_MONITOR_ONLY', 'Direct-flow tasks are monitor-only for managers', HttpStatus.FORBIDDEN);
    }
    const nextAssignee = nextAssigneeId
      ? await this.client(viewer).user.findUnique({
          where: { id: nextAssigneeId },
          select: { id: true, name: true, email: true, departmentId: true, status: true },
        })
      : null;
    if (nextAssigneeId) {
      this.assertAccessibleAssignee(viewer, nextAssignee);
    }
    if (nextAssigneeId && body.assigneeId !== undefined && body.assigneeId !== existing.assigneeId && nextAssignee?.status !== 'ACTIVE') {
      throw taskError('BAD_REQUEST', 'Người nhận không còn hoạt động', HttpStatus.BAD_REQUEST);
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
    if ((body.startDate !== undefined || body.estimatedHours !== undefined || body.workPackageId !== undefined) && !['DIRECTOR','MANAGER'].includes(viewer.role)) {
      throw taskError('FORBIDDEN','Chỉ người quản lý được lập lịch và phân giai đoạn',HttpStatus.FORBIDDEN);
    }
    const nextPackageId = body.workPackageId === undefined ? existing.workPackageId : body.workPackageId;
    if (nextPackageId && (body.workPackageId !== undefined || body.projectId !== undefined)) {
      const pkg = await this.client(viewer).workPackage.findUnique({where:{id:nextPackageId},select:{projectId:true,managerId:true}});
      if (!pkg || pkg.projectId !== (body.projectId ?? existing.projectId)) throw taskError('INVALID_INPUT','Giai đoạn không thuộc dự án',HttpStatus.BAD_REQUEST);
      if (viewer.role === 'MANAGER' && pkg.managerId !== viewer.id) throw taskError('FORBIDDEN','Không quản lý giai đoạn này',HttpStatus.FORBIDDEN);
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
            ...(body.startDate !== undefined ? { startDate: body.startDate } : {}),
            ...(body.estimatedHours !== undefined ? { estimatedHours: body.estimatedHours } : {}),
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

  listTaskComments(viewer: ScopeViewer, taskId: string) {
    return this.collaboration.listTaskComments(viewer, taskId);
  }

  addTaskComment(viewer: ScopeViewer, taskId: string, raw: unknown) {
    return this.collaboration.addTaskComment(viewer, taskId, raw);
  }

  listTaskHistory(viewer: ScopeViewer, taskId: string) {
    return this.collaboration.listTaskHistory(viewer, taskId);
  }

  addTaskHistory(viewer: ScopeViewer, taskId: string, raw: unknown) {
    return this.collaboration.addTaskHistory(viewer, taskId, raw);
  }

  addTaskAttachment(viewer: ScopeViewer, taskId: string, raw: unknown) {
    return this.collaboration.addTaskAttachment(viewer, taskId, raw);
  }

  listTaskAttachments(viewer: ScopeViewer, taskId: string) {
    return this.collaboration.listTaskAttachments(viewer, taskId);
  }

  getTaskAttachmentDownload(viewer: ScopeViewer, taskId: string, attachmentId: string) {
    return this.collaboration.getTaskAttachmentDownload(viewer, taskId, attachmentId);
  }

  deleteTaskAttachment(viewer: ScopeViewer, taskId: string, attachmentId: string) {
    return this.collaboration.deleteTaskAttachment(viewer, taskId, attachmentId);
  }

  listTaskChecklist(viewer: ScopeViewer, taskId: string) {
    return this.checklist.listTaskChecklist(viewer, taskId);
  }

  addTaskChecklistItem(viewer: ScopeViewer, taskId: string, raw: unknown) {
    return this.checklist.addTaskChecklistItem(viewer, taskId, raw);
  }

  updateTaskChecklistItem(viewer: ScopeViewer, taskId: string, itemId: string, raw: unknown) {
    return this.checklist.updateTaskChecklistItem(viewer, taskId, itemId, raw);
  }

  deleteTaskChecklistItem(viewer: ScopeViewer, taskId: string, itemId: string) {
    return this.checklist.deleteTaskChecklistItem(viewer, taskId, itemId);
  }

  convertChecklistItemToSubtask(viewer: ScopeViewer, taskId: string, itemId: string, raw: unknown) {
    return this.checklist.convertChecklistItemToSubtask(viewer, taskId, itemId, raw, (v, payload) =>
      this.createTask(v, payload),
    );
  }

  listTaskSubtasks(viewer: ScopeViewer, taskId: string) {
    return this.checklist.listTaskSubtasks(viewer, taskId);
  }

  listTaskDependencies(viewer: ScopeViewer, taskId: string) {
    return this.dependencies.listTaskDependencies(viewer, taskId);
  }

  addTaskDependency(viewer: ScopeViewer, taskId: string, raw: unknown) {
    return this.dependencies.addTaskDependency(viewer, taskId, raw);
  }

  removeTaskDependency(viewer: ScopeViewer, taskId: string, dependsOnTaskId: string) {
    return this.dependencies.removeTaskDependency(viewer, taskId, dependsOnTaskId);
  }

  setTaskTags(viewer: ScopeViewer, taskId: string, raw: unknown) {
    return this.dependencies.setTaskTags(viewer, taskId, raw);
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

  async getWorkflowGraph(
    viewer: ScopeViewer,
    query: { projectId?: string; departmentId?: string; status?: string },
  ) {
    return this.dependencies.getWorkflowGraph(viewer, query);
  }
}
