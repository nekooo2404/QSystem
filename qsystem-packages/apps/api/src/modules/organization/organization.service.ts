import { HttpException, HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { CreateUserSchema } from '@qsystem/contracts';
import { AuditService } from '../../common/audit.service';
import { AbilitiesFactory } from '../../common/abilities.factory';
import { PrismaService, type ScopeViewer } from '../../prisma/prisma.service';
import { SsoHrmSyncService } from '../../iam/sso-hrm-sync.service';

function error(code: string, message: string, status: HttpStatus): HttpException {
  return new HttpException({ code, message }, status);
}

@Injectable()
export class OrganizationService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
    @Optional() @Inject(SsoHrmSyncService) private readonly ssoHrmSync?: SsoHrmSyncService,
  ) {}

  private client(viewer: ScopeViewer) {
    return this.prisma.forUser({
      id: viewer.id,
      role: viewer.role,
      managedDepartmentIds: viewer.managedDepartmentIds,
      departmentId: viewer.departmentId,
    });
  }

  async listDepartments(viewer: ScopeViewer) {
    return this.client(viewer).department.findMany({ orderBy: { name: 'asc' } });
  }

  async createDepartment(
    viewer: ScopeViewer,
    body: { name: string; managerId?: string; parentId?: string },
  ) {
    if (viewer.role !== 'DIRECTOR') {
      throw error('FORBIDDEN', 'Only DIRECTOR may create departments', HttpStatus.FORBIDDEN);
    }
    if (!body.name) throw error('INVALID_INPUT', 'name is required', HttpStatus.BAD_REQUEST);
    const created = await this.prisma.runAsUser(viewer.id, async (tx) => {
      const dept = await tx.department.create({
        data: {
          name: body.name,
          managerId: body.managerId ?? null,
          parentId: body.parentId ?? null,
          tenantId: null,
        },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'Department',
        entityId: dept.id,
        newData: {
          name: dept.name,
          managerId: dept.managerId,
          parentId: dept.parentId,
        },
      });
      return dept;
    });
    if (created.managerId) this.abilities.invalidateViewer(created.managerId);
    return created;
  }

  async updateDepartment(
    viewer: ScopeViewer,
    id: string,
    body: { name?: string; managerId?: string; parentId?: string },
  ) {
    if (viewer.role === 'EMPLOYEE') {
      throw error('FORBIDDEN', 'Insufficient permission', HttpStatus.FORBIDDEN);
    }
    if (body.parentId === id) {
      throw error('INVALID_INPUT', 'A department cannot be its own parent', HttpStatus.BAD_REQUEST);
    }
    if (viewer.role === 'MANAGER' && body.managerId !== undefined) {
      throw error('FORBIDDEN', 'Only DIRECTOR may reassign the department manager', HttpStatus.FORBIDDEN);
    }
    const visible = await this.client(viewer).department.findUnique({ where: { id } });
    if (!visible) {
      if (viewer.role === 'DIRECTOR') {
        const exists = await this.prisma.withIdentity(viewer.id, (tx) =>
          tx.department.findUnique({ where: { id }, select: { id: true } }),
        );
        if (!exists) {
          throw error('NOT_FOUND', 'Department not found', HttpStatus.NOT_FOUND);
        }
      }
      throw error('FORBIDDEN', 'Insufficient permission', HttpStatus.FORBIDDEN);
    }
    if (body.parentId) {
      let cursor: string | null = body.parentId;
      const visited = new Set<string>([id]);
      for (let hop = 0; hop < 50 && cursor; hop++) {
        if (visited.has(cursor)) {
          throw error('INVALID_INPUT', 'Department parent hierarchy cannot contain a cycle', HttpStatus.BAD_REQUEST);
        }
        visited.add(cursor);
        const parentRow: { parentId: string | null } | null = await this.prisma.withIdentity(
          viewer.id,
          (tx) =>
            tx.department.findUnique({
              where: { id: cursor as string },
              select: { parentId: true },
            }),
        );
        cursor = parentRow?.parentId ?? null;
      }
    }
    const updated = await this.prisma.runAsUser(viewer.id, async (tx) => {
      const next = await tx.department.update({
        where: { id },
        data: {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.managerId !== undefined ? { managerId: body.managerId } : {}),
          ...(body.parentId !== undefined ? { parentId: body.parentId } : {}),
        },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'UPDATE',
        entity: 'Department',
        entityId: id,
        oldData: {
          name: visible.name,
          managerId: visible.managerId,
          parentId: visible.parentId,
        },
        newData: {
          name: next.name,
          managerId: next.managerId,
          parentId: next.parentId,
        },
      });
      return next;
    });
    if (visible.managerId) this.abilities.invalidateViewer(visible.managerId);
    if (updated.managerId) this.abilities.invalidateViewer(updated.managerId);
    return updated;
  }

  async listUsers(viewer: ScopeViewer) {
    const client = viewer.role === 'HR' ? this.prisma.forIdentity(viewer.id) : this.client(viewer);
    const rows = await client.user.findMany({
      orderBy: { email: 'asc' },
      select: {
        id: true,
        email: true,
        name: true,
        jobTitle: true,
        role: true,
        departmentId: true,
        reportsToId: true,
      },
    });
    return rows.map((row) => ({
      ...row,
      base_salary: 0,
      bonus: 0,
    }));
  }

  async updateUser(
    viewer: ScopeViewer,
    id: string,
    body: {
      role?: ScopeViewer['role'];
      status?: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
      jobTitle?: string | null;
      departmentId?: string | null;
      reportsToId?: string | null;
    },
  ) {
    if (viewer.role !== 'DIRECTOR') {
      throw error('FORBIDDEN', 'Only DIRECTOR may update users', HttpStatus.FORBIDDEN);
    }
    if (body.reportsToId === id) {
      throw error('INVALID_INPUT', 'User cannot report to themselves', HttpStatus.BAD_REQUEST);
    }
    if (body.reportsToId) {
      let cursor: string | null = body.reportsToId;
      const visited = new Set<string>([id]);
      for (let hop = 0; hop < 50 && cursor; hop++) {
        if (visited.has(cursor)) {
          throw error('INVALID_INPUT', 'Reporting hierarchy cannot contain a cycle', HttpStatus.BAD_REQUEST);
        }
        visited.add(cursor);
        const mgrRow: { reportsToId: string | null } | null = await this.prisma.withIdentity(
          viewer.id,
          (tx) =>
            tx.user.findUnique({
              where: { id: cursor as string },
              select: { reportsToId: true },
            }),
        );
        cursor = mgrRow?.reportsToId ?? null;
      }
    }
    try {
      const { existing, updated } = await this.prisma.runAsUser(viewer.id, async (tx) => {
        const current = await tx.user.findUnique({
          where: { id },
          select: {
            id: true,
            email: true,
            name: true,
            jobTitle: true,
            role: true,
            status: true,
            departmentId: true,
            reportsToId: true,
          },
        });
        if (!current) {
          throw error('NOT_FOUND', 'User not found', HttpStatus.NOT_FOUND);
        }
        if (current.role === 'DIRECTOR' && body.role !== undefined && body.role !== 'DIRECTOR') {
          const directorCount = await tx.user.count({ where: { role: 'DIRECTOR' } });
          if (directorCount <= 1) {
            throw error('BAD_REQUEST', 'Cannot demote the last DIRECTOR', HttpStatus.BAD_REQUEST);
          }
        }
        const nextRow = await tx.user.update({
          where: { id },
          data: {
            ...(body.role !== undefined ? { role: body.role } : {}),
            ...(body.status !== undefined
              ? {
                  status: body.status,
                  suspendedAt: body.status === 'SUSPENDED' ? new Date() : null,
                  deactivatedAt: body.status === 'DEACTIVATED' ? new Date() : null,
                }
              : {}),
            ...(body.jobTitle !== undefined ? { jobTitle: body.jobTitle?.trim() || null } : {}),
            ...(body.departmentId !== undefined ? { departmentId: body.departmentId } : {}),
            ...(body.reportsToId !== undefined ? { reportsToId: body.reportsToId } : {}),
          },
          select: {
            id: true,
            email: true,
            name: true,
            jobTitle: true,
            role: true,
            status: true,
            departmentId: true,
            reportsToId: true,
          },
        });
        await this.audit.writeAuditInTx(tx, {
          actorId: viewer.id,
          action: 'UPDATE',
          entity: 'User',
          entityId: id,
          oldData: {
            role: current.role,
            status: current.status,
            jobTitle: current.jobTitle,
            departmentId: current.departmentId,
            reportsToId: current.reportsToId,
          },
          newData: {
            role: nextRow.role,
            status: nextRow.status,
            jobTitle: nextRow.jobTitle,
            departmentId: nextRow.departmentId,
            reportsToId: nextRow.reportsToId,
          },
        });
        return { existing: current, updated: nextRow };
      });
      this.abilities.invalidateViewer(id);
      if (body.role !== undefined && body.role !== existing.role) {
        await this.prisma.withIdentity(id, (tx) =>
          tx.refreshToken.updateMany({
            where: { userId: id, revokedAt: null },
            data: { revokedAt: new Date() },
          }),
        );
      }
      if (body.status !== undefined && body.status !== existing.status) {
        this.ssoHrmSync?.pushUserEventAsync(
          id,
          updated.status === 'ACTIVE' ? 'USER_ENABLED' : 'USER_DISABLED',
        );
      }
      return updated;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
        throw error('BAD_REQUEST', 'Unknown departmentId or reportsToId', HttpStatus.BAD_REQUEST);
      }
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
        throw error('NOT_FOUND', 'User not found', HttpStatus.NOT_FOUND);
      }
      throw err;
    }
  }

  async createUser(viewer: ScopeViewer, raw: unknown) {
    const parsed = CreateUserSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid user payload', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    const body = parsed.data;
    if (viewer.role === 'EMPLOYEE') {
      throw error('FORBIDDEN', 'Only DIRECTOR or MANAGER may create users', HttpStatus.FORBIDDEN);
    }
    if (viewer.role === 'MANAGER') {
      if (body.role !== 'EMPLOYEE') {
        throw error('FORBIDDEN', 'MANAGER may only create EMPLOYEE users', HttpStatus.FORBIDDEN);
      }
      if (!body.departmentId || !viewer.managedDepartmentIds.includes(body.departmentId)) {
        throw error('FORBIDDEN', 'MANAGER may only create users inside managed departments', HttpStatus.FORBIDDEN);
      }
    }

    const email = body.email.trim().toLowerCase();
    const passwordHash = await argon2.hash(body.password);
    try {
      const created = await this.prisma.runAsUser(viewer.id, async (tx) => {
        const user = await tx.user.create({
          data: {
            email,
            name: body.name.trim(),
            passwordHash,
            role: body.role,
            jobTitle: body.jobTitle ?? null,
            departmentId: body.departmentId ?? null,
            reportsToId: body.reportsToId ?? (viewer.role === 'MANAGER' ? viewer.id : null),
            tenantId: null,
          },
          select: {
            id: true,
            email: true,
            name: true,
            jobTitle: true,
            role: true,
            departmentId: true,
            reportsToId: true,
          },
        });
        await this.audit.writeAuditInTx(tx, {
          actorId: viewer.id,
          action: 'CREATE',
          entity: 'User',
          entityId: user.id,
          newData: {
            email: user.email,
            role: user.role,
            departmentId: user.departmentId,
            ...(body.jobTitle ? { jobTitle: body.jobTitle } : {}),
          },
        });
        return user;
      });
      this.ssoHrmSync?.pushUserEventAsync(created.id, 'USER_CREATED');
      return {
        ...created,
        ...(created.jobTitle ? { jobTitle: created.jobTitle } : {}),
      };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw error('CONFLICT', 'Email is already registered', HttpStatus.CONFLICT);
      }
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
        throw error('BAD_REQUEST', 'Unknown departmentId or reportsToId', HttpStatus.BAD_REQUEST);
      }
      throw err;
    }
  }
}
