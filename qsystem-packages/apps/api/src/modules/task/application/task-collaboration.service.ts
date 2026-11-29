import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { ScopeViewer } from '../../../prisma/prisma.service';
import { presignUrl, PRESIGN_EXPIRES_SECONDS, s3ConfigFromEnv } from '../../../storage';
import { taskError } from '../domain/task.rules';
import { TaskRepository } from '../infrastructure/task.repository';
import { TaskAccessHelper } from './task-access.helper';

@Injectable()
export class TaskCollaborationService {
  constructor(
    @Inject(TaskRepository) private readonly repo: TaskRepository,
    @Inject(TaskAccessHelper) private readonly access: TaskAccessHelper,
  ) {}

  private client(viewer: ScopeViewer) {
    return this.repo.scoped(viewer);
  }

  async listTaskComments(viewer: ScopeViewer, taskId: string) {
    await this.access.assertTaskVisible(viewer, taskId);
    return this.client(viewer).taskComment.findMany({
      where: { taskId },
      orderBy: { createdAt: 'asc' },
      include: { author: { select: { id: true, name: true } } },
    });
  }

  async addTaskComment(viewer: ScopeViewer, taskId: string, raw: unknown) {
    await this.access.assertTaskVisible(viewer, taskId);
    const text =
      typeof (raw as { text?: unknown })?.text === 'string'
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
    await this.access.assertTaskVisible(viewer, taskId);
    return this.client(viewer).taskHistory.findMany({
      where: { taskId },
      orderBy: { createdAt: 'asc' },
      include: { actor: { select: { id: true, name: true } } },
    });
  }

  async addTaskHistory(viewer: ScopeViewer, taskId: string, raw: unknown) {
    await this.access.assertTaskVisible(viewer, taskId);
    const text =
      typeof (raw as { text?: unknown })?.text === 'string'
        ? (raw as { text: string }).text.trim()
        : '';
    if (!text) throw taskError('INVALID_INPUT', 'History text is required', HttpStatus.BAD_REQUEST);
    return this.client(viewer).taskHistory.create({ data: { taskId, actorId: viewer.id, text } });
  }

  async addTaskAttachment(viewer: ScopeViewer, taskId: string, raw: unknown) {
    await this.access.assertTaskVisible(viewer, taskId);
    const body = raw as { name?: unknown; storageKey?: unknown; size?: unknown; mimeType?: unknown };
    if (typeof body.name !== 'string' || typeof body.storageKey !== 'string') {
      throw taskError(
        'INVALID_INPUT',
        'Attachment name and storageKey are required',
        HttpStatus.BAD_REQUEST,
      );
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
    await this.access.assertTaskVisible(viewer, taskId);
    return this.client(viewer).taskAttachment.findMany({
      where: { taskId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async getTaskAttachmentDownload(viewer: ScopeViewer, taskId: string, attachmentId: string) {
    await this.access.assertTaskVisible(viewer, taskId);
    const attachment = await this.client(viewer).taskAttachment.findUnique({
      where: { id: attachmentId },
    });
    if (!attachment || attachment.taskId !== taskId) {
      throw taskError('NOT_FOUND', 'Attachment not found', HttpStatus.NOT_FOUND);
    }
    return {
      id: attachment.id,
      name: attachment.name,
      storageKey: attachment.storageKey,
      url: presignUrl(
        s3ConfigFromEnv(),
        'GET',
        'qsystem-docs',
        attachment.storageKey,
        PRESIGN_EXPIRES_SECONDS,
        {
          'response-content-disposition': `attachment; filename="${attachment.name.replace(/"/g, '')}"`,
        },
      ),
      expiresInSeconds: PRESIGN_EXPIRES_SECONDS,
    };
  }

  async deleteTaskAttachment(viewer: ScopeViewer, taskId: string, attachmentId: string) {
    await this.access.assertTaskVisible(viewer, taskId);
    const attachment = await this.client(viewer).taskAttachment.findUnique({
      where: { id: attachmentId },
    });
    if (!attachment || attachment.taskId !== taskId) {
      throw taskError('NOT_FOUND', 'Attachment not found', HttpStatus.NOT_FOUND);
    }
    await this.client(viewer).taskAttachment.delete({ where: { id: attachmentId } });
    await this.client(viewer).taskHistory.create({
      data: { taskId, actorId: viewer.id, text: `${viewer.id} đã xóa đính kèm ${attachment.name}` },
    });
    return { ok: true as const, id: attachmentId };
  }
}
