import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ConvertChecklistItemSchema,
  CreateChecklistItemSchema,
  UpdateChecklistItemSchema,
} from '@qsystem/contracts';
import type { ScopeViewer } from '../../../prisma/prisma.service';
import {
  TASK_ENRICH_INCLUDE,
  serializeEnrichedTask,
  taskError,
} from '../domain/task.rules';
import { TaskRepository } from '../infrastructure/task.repository';
import { TaskAccessHelper } from './task-access.helper';

@Injectable()
export class TaskChecklistService {
  constructor(
    @Inject(TaskRepository) private readonly repo: TaskRepository,
    @Inject(TaskAccessHelper) private readonly access: TaskAccessHelper,
  ) {}

  private client(viewer: ScopeViewer) {
    return this.repo.scoped(viewer);
  }

  async listTaskChecklist(viewer: ScopeViewer, taskId: string) {
    await this.access.assertTaskVisible(viewer, taskId);
    return this.client(viewer).taskChecklistItem.findMany({
      where: { taskId },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async addTaskChecklistItem(viewer: ScopeViewer, taskId: string, raw: unknown) {
    await this.access.assertTaskWritable(viewer, taskId);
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
      const stats = await this.access.recalculateChecklistProgressTx(tx, taskId);
      return { ok: true as const, item, ...stats };
    });
  }

  async updateTaskChecklistItem(
    viewer: ScopeViewer,
    taskId: string,
    itemId: string,
    raw: unknown,
  ) {
    await this.access.assertTaskWritable(viewer, taskId);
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
      const stats = await this.access.recalculateChecklistProgressTx(tx, taskId);
      return { ok: true as const, item, ...stats };
    });
  }

  async deleteTaskChecklistItem(viewer: ScopeViewer, taskId: string, itemId: string) {
    await this.access.assertTaskWritable(viewer, taskId);
    return this.repo.runAsUser(viewer, async (tx) => {
      const existing = await tx.taskChecklistItem.findUnique({
        where: { id: itemId },
        include: { task: true },
      });
      if (!existing || existing.taskId !== taskId) {
        throw taskError('NOT_FOUND', 'Checklist item not found', HttpStatus.NOT_FOUND);
      }
      await tx.taskChecklistItem.delete({ where: { id: itemId } });
      const stats = await this.access.recalculateChecklistProgressTx(tx, taskId);
      return { ok: true as const, id: itemId, ...stats };
    });
  }

  async convertChecklistItemToSubtask<TTask extends { id: string }>(
    viewer: ScopeViewer,
    taskId: string,
    itemId: string,
    raw: unknown,
    createSubtask: (
      viewer: ScopeViewer,
      payload: Record<string, unknown>,
    ) => Promise<{ task: TTask }>,
  ) {
    const parentTask = await this.access.assertTaskWritable(viewer, taskId);
    const parsed = ConvertChecklistItemSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        {
          code: 'INVALID_INPUT',
          message: 'Invalid subtask conversion payload',
          details: parsed.error.issues,
        },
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
      throw taskError(
        'CONFLICT',
        'Checklist item was already converted to a subtask',
        HttpStatus.CONFLICT,
      );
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
    const createdSubtask = await createSubtask(viewer, {
      title: existingItem.title,
      what: existingItem.title,
      who: assigneeId ?? parentTask.who,
      when: dueDate,
      where: parentTask.where,
      dueDate,
      status: 'Cần làm',
      priority:
        parsed.data.priority ?? (parentTask.priority as 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT'),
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
      const nextStats = await this.access.recalculateChecklistProgressTx(tx, taskId);
      return { item: updatedItem, ...nextStats };
    });
    return { ok: true as const, item, subtask: createdSubtask.task, ...stats };
  }

  async listTaskSubtasks(viewer: ScopeViewer, taskId: string) {
    await this.access.assertTaskVisible(viewer, taskId);
    const rows = await this.client(viewer).task.findMany({
      where: { parentTaskId: taskId },
      include: TASK_ENRICH_INCLUDE,
      orderBy: [{ createdAt: 'asc' }],
    });
    return rows.map((r) => serializeEnrichedTask(r));
  }
}
