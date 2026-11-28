import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService, type ScopeViewer } from '../../../prisma/prisma.service';
import { TASK_ENRICH_INCLUDE, type EnrichedPrismaTask } from '../domain/task.rules';

@Injectable()
export class TaskRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  scoped(viewer: ScopeViewer) {
    return this.prisma.forUser({
      id: viewer.id,
      role: viewer.role,
      managedDepartmentIds: viewer.managedDepartmentIds,
      departmentId: viewer.departmentId,
    });
  }

  async findManyOffset(
    viewer: ScopeViewer,
    where: Prisma.TaskWhereInput,
    page: number,
    pageSize: number,
  ): Promise<{ rows: EnrichedPrismaTask[]; total: number }> {
    return this.prisma.runAsUser(viewer, async (tx) => {
      const [rows, total] = await Promise.all([
        tx.task.findMany({
          where,
          include: TASK_ENRICH_INCLUDE,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        tx.task.count({ where }),
      ]);
      return { rows, total };
    });
  }

  async findManyCursor(
    viewer: ScopeViewer,
    where: Prisma.TaskWhereInput,
    cursorId: string | null,
    limit: number,
  ): Promise<{ rowsPlusOne: EnrichedPrismaTask[]; total: number }> {
    return this.prisma.runAsUser(viewer, async (tx) => {
      const [rowsPlusOne, total] = await Promise.all([
        tx.task.findMany({
          where,
          include: TASK_ENRICH_INCLUDE,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: limit + 1,
          ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
        }),
        tx.task.count({ where }),
      ]);
      return { rowsPlusOne, total };
    });
  }

  async findById(viewer: ScopeViewer, id: string) {
    return this.scoped(viewer).task.findUnique({ where: { id } });
  }

  async findByIdEnriched(viewer: ScopeViewer, id: string): Promise<EnrichedPrismaTask> {
    return this.scoped(viewer).task.findUniqueOrThrow({
      where: { id },
      include: TASK_ENRICH_INCLUDE,
    });
  }

  async nextTaskCode(): Promise<string> {
    return this.prisma.nextTaskCode();
  }

  async checkParentCycle(taskId: string | null, parentTaskId: string): Promise<boolean> {
    return this.prisma.checkParentCycle(taskId, parentTaskId);
  }

  async checkDependencyCycle(taskId: string, dependsOnTaskId: string): Promise<boolean> {
    return this.prisma.checkDependencyCycle(taskId, dependsOnTaskId);
  }

  runAsUser<T>(viewer: ScopeViewer, fn: (tx: PrismaService) => Promise<T>): Promise<T> {
    return this.prisma.runAsUser(viewer, fn as never);
  }

  withIdentity<T>(userId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.withIdentity(userId, fn);
  }
}
