import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AuditService } from '../../../common/audit.service';
import type { ScopeViewer } from '../../../prisma/prisma.service';
import { taskError } from '../domain/task.rules';
import { TaskRepository } from '../infrastructure/task.repository';

@Injectable()
export class TaskAccessHelper {
  constructor(
    @Inject(TaskRepository) private readonly repo: TaskRepository,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async assertTaskVisible(viewer: ScopeViewer, taskId: string) {
    const task = await this.repo.findById(viewer, taskId);
    if (!task) throw taskError('NOT_FOUND', 'Task not found', HttpStatus.NOT_FOUND);
    return task;
  }

  async assertTaskWritable(viewer: ScopeViewer, taskId: string) {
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
    if (viewer.role !== 'DIRECTOR' && viewer.role !== 'MANAGER' && task.assigneeId && task.assigneeId !== viewer.id) {
      throw taskError(
        'FORBIDDEN',
        'Employees may only modify tasks assigned to them',
        HttpStatus.FORBIDDEN,
      );
    }
    return task;
  }

  async recalculateChecklistProgressTx(tx: Prisma.TransactionClient, taskId: string) {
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
}
