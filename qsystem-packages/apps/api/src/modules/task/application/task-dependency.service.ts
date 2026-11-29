import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AddTaskDependencySchema, SetTaskTagsSchema } from '@qsystem/contracts';
import type { ScopeViewer } from '../../../prisma/prisma.service';
import {
  TASK_ENRICH_INCLUDE,
  serializeEnrichedTask,
  taskError,
} from '../domain/task.rules';
import { TaskRepository } from '../infrastructure/task.repository';
import { TaskAccessHelper } from './task-access.helper';

@Injectable()
export class TaskDependencyService {
  constructor(
    @Inject(TaskRepository) private readonly repo: TaskRepository,
    @Inject(TaskAccessHelper) private readonly access: TaskAccessHelper,
  ) {}

  private client(viewer: ScopeViewer) {
    return this.repo.scoped(viewer);
  }

  async listTaskDependencies(viewer: ScopeViewer, taskId: string) {
    await this.access.assertTaskVisible(viewer, taskId);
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
    await this.access.assertTaskWritable(viewer, taskId);
    const blockerTask = await this.access.assertTaskVisible(viewer, dependsOnTaskId);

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
    await this.access.assertTaskWritable(viewer, taskId);
    const deleted = await this.client(viewer).taskDependency.deleteMany({
      where: { taskId, dependsOnTaskId },
    });
    if (deleted.count === 0) {
      throw taskError('NOT_FOUND', 'Dependency not found', HttpStatus.NOT_FOUND);
    }
    return { ok: true as const, taskId, dependsOnTaskId };
  }

  async setTaskTags(viewer: ScopeViewer, taskId: string, raw: unknown) {
    await this.access.assertTaskWritable(viewer, taskId);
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
}
