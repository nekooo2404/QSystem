import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CreateTagSchema, UpdateTagSchema } from '@qsystem/contracts';
import { AuditService } from '../../../common/audit.service';
import { PrismaService, type ScopeViewer } from '../../../prisma/prisma.service';
import { taskError } from '../domain/task.rules';

@Injectable()
export class TagService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private client(viewer: ScopeViewer) {
    return this.prisma.forUser(viewer);
  }

  async listTags(viewer: ScopeViewer) {
    const rows = await this.client(viewer).tag.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { taskTags: true } } },
    });
    return rows.map(({ _count, ...tag }) => ({
      ...tag,
      taskCount: _count.taskTags,
    }));
  }

  async createTag(viewer: ScopeViewer, raw: unknown) {
    if (viewer.role === 'EMPLOYEE') {
      throw taskError('FORBIDDEN', 'Only DIRECTOR or MANAGER may create company tags', HttpStatus.FORBIDDEN);
    }
    const parsed = CreateTagSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid tag payload', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    const existing = await this.client(viewer).tag.findFirst({
      where: { name: { equals: parsed.data.name, mode: 'insensitive' } },
      select: { id: true },
    });
    if (existing) {
      throw taskError('CONFLICT', 'Tag name already exists', HttpStatus.CONFLICT);
    }
    try {
      const tag = await this.prisma.runAsUser(viewer, async (tx) => {
        const created = await tx.tag.create({
          data: {
            name: parsed.data.name,
            color: parsed.data.color,
            createdById: viewer.id,
            tenantId: null,
          },
        });
        await this.audit.writeAuditInTx(tx, {
          actorId: viewer.id,
          action: 'CREATE',
          entity: 'Tag',
          entityId: created.id,
          newData: { name: created.name, color: created.color },
        });
        return created;
      });
      return { ok: true as const, tag };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw taskError('CONFLICT', 'Tag name already exists', HttpStatus.CONFLICT);
      }
      throw err;
    }
  }

  async updateTag(viewer: ScopeViewer, id: string, raw: unknown) {
    if (viewer.role === 'EMPLOYEE') {
      throw taskError('FORBIDDEN', 'Only DIRECTOR or MANAGER may update company tags', HttpStatus.FORBIDDEN);
    }
    const parsed = UpdateTagSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid tag update payload', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    const current = await this.client(viewer).tag.findUnique({ where: { id } });
    if (!current) {
      throw taskError('NOT_FOUND', 'Tag not found', HttpStatus.NOT_FOUND);
    }
    if (parsed.data.name !== undefined) {
      const dup = await this.client(viewer).tag.findFirst({
        where: {
          id: { not: id },
          name: { equals: parsed.data.name, mode: 'insensitive' },
        },
        select: { id: true },
      });
      if (dup) {
        throw taskError('CONFLICT', 'Tag name already exists', HttpStatus.CONFLICT);
      }
    }
    try {
      const tag = await this.prisma.runAsUser(viewer, async (tx) => {
        const updated = await tx.tag.update({
          where: { id },
          data: {
            ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
            ...(parsed.data.color !== undefined ? { color: parsed.data.color } : {}),
          },
        });
        await this.audit.writeAuditInTx(tx, {
          actorId: viewer.id,
          action: 'UPDATE',
          entity: 'Tag',
          entityId: updated.id,
          oldData: { name: current.name, color: current.color },
          newData: { name: updated.name, color: updated.color },
        });
        return updated;
      });
      return { ok: true as const, tag };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw taskError('CONFLICT', 'Tag name already exists', HttpStatus.CONFLICT);
      }
      throw err;
    }
  }

  async deleteTag(viewer: ScopeViewer, id: string) {
    if (viewer.role === 'EMPLOYEE') {
      throw taskError('FORBIDDEN', 'Only DIRECTOR or MANAGER may delete company tags', HttpStatus.FORBIDDEN);
    }
    const current = await this.client(viewer).tag.findUnique({ where: { id } });
    if (!current) {
      throw taskError('NOT_FOUND', 'Tag not found', HttpStatus.NOT_FOUND);
    }
    await this.prisma.runAsUser(viewer, async (tx) => {
      await tx.tag.delete({ where: { id } });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'DELETE',
        entity: 'Tag',
        entityId: id,
        oldData: { name: current.name },
      });
    });
    return { ok: true as const, id };
  }
}
