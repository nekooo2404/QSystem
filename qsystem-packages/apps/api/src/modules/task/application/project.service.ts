import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  CreateProjectSchema,
  CreateWorkPackageSchema,
  UpdateProjectSchema,
  UpdateWorkPackageSchema,
} from '@qsystem/contracts';
import { AuditService } from '../../../common/audit.service';
import { OutboxService } from '../../../infrastructure/queue/outbox.service';
import { PrismaService, type ScopeViewer } from '../../../prisma/prisma.service';
import { taskError } from '../domain/task.rules';

@Injectable()
export class ProjectService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  private client(viewer: ScopeViewer) {
    return this.prisma.forUser(viewer);
  }

  async listWorkPackages(viewer: ScopeViewer, projectId?: string) {
    return this.client(viewer).workPackage.findMany({
      where: projectId ? { projectId } : undefined,
      orderBy: { createdAt: 'desc' },
      include: { project: { select: { id: true, name: true } } },
    });
  }

  async listProjects(viewer: ScopeViewer) {
    const rows = await this.client(viewer).project.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        workPackages: true,
        tasks: {
          select: { id: true, status: true, assigneeName: true, dueDate: true },
        },
      },
    });
    return rows.map(({ budgetVnd, ...project }) => ({
      ...project, ...(viewer.role === 'DIRECTOR' || project.ownerId === viewer.id ? { budgetVnd } : {}),
    }));
  }

  async createProject(viewer: ScopeViewer, raw: unknown) {
    const parsed = CreateProjectSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid project payload', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    if (viewer.role !== 'DIRECTOR') {
      throw taskError('FORBIDDEN', 'Only DIRECTOR may create projects', HttpStatus.FORBIDDEN);
    }
    return this.prisma.runAsUser(viewer, async (tx) => {
      const created = await tx.project.create({
        data: {
          name: parsed.data.name.trim(),
          description: parsed.data.description?.trim() || null,
          methodology: parsed.data.methodology,
          archived: parsed.data.archived,
          milestones: parsed.data.milestones,
          budgetVnd: parsed.data.budgetVnd,
          ownerId: viewer.id,
          tenantId: viewer.tenantId ?? null,
        },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'Project',
        entityId: created.id,
        newData: { name: created.name },
      });
      return created;
    });
  }

  private assertProjectWrite(viewer: ScopeViewer, existing: { id: string; ownerId: string } | null) {
    if (!existing) throw taskError('NOT_FOUND', 'Project not found', HttpStatus.NOT_FOUND);
    if (viewer.role !== 'DIRECTOR' && !(viewer.role === 'MANAGER' && existing.ownerId === viewer.id)) {
      throw taskError('FORBIDDEN','Chỉ giám đốc hoặc quản lý sở hữu dự án được chỉnh sửa',HttpStatus.FORBIDDEN);
    }
  }

  async updateProject(viewer: ScopeViewer, id: string, raw: unknown) {
    const parsed = UpdateProjectSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid project update payload', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    const existing = await this.client(viewer).project.findUnique({ where: { id } });
    this.assertProjectWrite(viewer, existing);
    const body = parsed.data;
    const expectedVersion = body.version ?? existing!.version;
    return this.prisma.runAsUser(viewer, async (tx) => {
      const claimed = await tx.project.updateMany({
        where: { id, version: expectedVersion },
        data: {
          ...(body.name !== undefined ? { name: body.name.trim() } : {}),
          ...(body.description !== undefined ? { description: body.description?.trim() || null } : {}),
          ...(body.methodology !== undefined ? { methodology: body.methodology } : {}),
          ...(body.archived !== undefined ? { archived: body.archived } : {}),
          ...(body.milestones !== undefined ? { milestones: body.milestones } : {}),
          ...(body.budgetVnd !== undefined ? { budgetVnd: body.budgetVnd } : {}),
          version: { increment: 1 },
        },
      });
      if (claimed.count === 0) {
        throw taskError('VERSION_CONFLICT', 'Project was modified by another user', HttpStatus.CONFLICT);
      }
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id, action: 'UPDATE', entity: 'Project', entityId: id,
        newData: { fields: Object.keys(body).filter(key => key !== 'version') },
      });
      return tx.project.findUniqueOrThrow({ where: { id } });
    });
  }

  async deleteProject(viewer: ScopeViewer, id: string) {
    const existing = await this.client(viewer).project.findUnique({ where: { id } });
    this.assertProjectWrite(viewer, existing);
    if (viewer.role !== 'DIRECTOR') {
      throw taskError('FORBIDDEN', 'Only DIRECTOR may delete projects', HttpStatus.FORBIDDEN);
    }
    await this.prisma.runAsUser(viewer, async (tx) => {
      await tx.project.delete({ where: { id } });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'DELETE',
        entity: 'Project',
        entityId: id,
        oldData: { name: existing!.name },
      });
    });
    return { ok: true as const, id };
  }

  async createWorkPackage(viewer: ScopeViewer, raw: unknown) {
    const parsed = CreateWorkPackageSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid work package payload', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    if (viewer.role !== 'DIRECTOR') {
      throw taskError('FORBIDDEN', 'Only DIRECTOR may assign work packages', HttpStatus.FORBIDDEN);
    }
    const body = parsed.data;
    if (!await this.client(viewer).project.findUnique({where:{id:body.projectId},select:{id:true}})) throw taskError('NOT_FOUND','Không tìm thấy dự án',HttpStatus.NOT_FOUND);
    const manager = await this.client(viewer).user.findUnique({
      where: { id: body.managerId },
      select: { id: true, role: true },
    });
    if (!manager || manager.role !== 'MANAGER') {
      throw taskError('BAD_REQUEST', 'Work packages must be assigned to a MANAGER', HttpStatus.BAD_REQUEST);
    }

    return this.prisma.runAsUser(viewer, async (tx) => {
      const workPackage = await tx.workPackage.create({
        data: {
          projectId: body.projectId,
          name: body.name.trim(),
          description: body.description?.trim() || null,
          managerId: body.managerId,
          assignedById: viewer.id,
          tenantId: viewer.tenantId ?? null,
          dueDate: body.dueDate ?? null,
        },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'WorkPackage',
        entityId: workPackage.id,
        newData: { name: workPackage.name, projectId: workPackage.projectId, managerId: workPackage.managerId },
      });
      await this.outbox.publishInTx(tx, 'WorkPackageAssigned.v1', {
        aggregateType: 'WorkPackage',
        aggregateId: workPackage.id,
        actorId: viewer.id,
        payload: {
          workPackageId: workPackage.id,
          projectId: workPackage.projectId,
          name: workPackage.name,
          managerId: manager.id,
          assignedById: viewer.id,
        },
      });
      return workPackage;
    });
  }

  async updateWorkPackage(viewer: ScopeViewer, id: string, raw: unknown) {
    const parsed = UpdateWorkPackageSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid work package update', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    const existing = await this.client(viewer).workPackage.findUnique({ where: { id } });
    if (!existing) throw taskError('NOT_FOUND', 'Work package not found', HttpStatus.NOT_FOUND);
    if (viewer.role !== 'DIRECTOR' && !(viewer.role === 'MANAGER' && existing.managerId === viewer.id)) {
      throw taskError('FORBIDDEN', 'Insufficient permission for work package', HttpStatus.FORBIDDEN);
    }
    const { version, ...updateFields } = parsed.data;
    const expectedVersion = version ?? existing.version;
    return this.prisma.runAsUser(viewer, async (tx) => {
      const claimed = await tx.workPackage.updateMany({
        where: { id, version: expectedVersion },
        data: {
          ...updateFields,
          version: { increment: 1 },
        },
      });
      if (claimed.count === 0) {
        throw taskError('VERSION_CONFLICT', 'Work package was modified by another user', HttpStatus.CONFLICT);
      }
      return tx.workPackage.findUniqueOrThrow({ where: { id } });
    });
  }
}
