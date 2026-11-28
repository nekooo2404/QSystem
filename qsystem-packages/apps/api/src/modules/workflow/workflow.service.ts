import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../../common/audit.service';
import { PrismaService, type ScopeViewer } from '../../prisma/prisma.service';

function error(code: string, message: string, status: HttpStatus): HttpException {
  return new HttpException({ code, message }, status);
}

/**
 * Workflow domain module: manages approval delegations and cross-module
 * approval authority checks (e.g. acting approver when a manager is on leave).
 */
@Injectable()
export class WorkflowService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private client(viewer: ScopeViewer) {
    return this.prisma.forUser(viewer);
  }

  async listDelegations(viewer: ScopeViewer) {
    return this.client(viewer).approvalDelegation.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        from: { select: { id: true, name: true, email: true } },
        to: { select: { id: true, name: true, email: true } },
      },
    });
  }

  async createDelegation(viewer: ScopeViewer, raw: unknown) {
    if (viewer.role === 'EMPLOYEE') {
      throw error('FORBIDDEN', 'Only DIRECTOR or MANAGER may create approval delegations', HttpStatus.FORBIDDEN);
    }
    const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const toUserId = typeof payload.toUserId === 'string' ? payload.toUserId.trim() : '';
    const startsAtRaw = typeof payload.startsAt === 'string' ? payload.startsAt : '';
    const endsAtRaw = typeof payload.endsAt === 'string' ? payload.endsAt : '';
    const moduleScope = typeof payload.moduleScope === 'string' && payload.moduleScope.trim()
      ? payload.moduleScope.trim()
      : null;

    if (!toUserId || Number.isNaN(Date.parse(startsAtRaw)) || Number.isNaN(Date.parse(endsAtRaw))) {
      throw error('INVALID_INPUT', 'toUserId, startsAt, and endsAt are required', HttpStatus.BAD_REQUEST);
    }
    const startsAt = new Date(startsAtRaw);
    const endsAt = new Date(endsAtRaw);
    if (endsAt <= startsAt) {
      throw error('INVALID_INPUT', 'endsAt must be after startsAt', HttpStatus.BAD_REQUEST);
    }
    if (toUserId === viewer.id) {
      throw error('INVALID_INPUT', 'Cannot delegate approvals to yourself', HttpStatus.BAD_REQUEST);
    }

    const created = await this.prisma.runAsUser(viewer, async (tx) => {
      const row = await tx.approvalDelegation.create({
        data: {
          fromUserId: viewer.id,
          toUserId,
          startsAt,
          endsAt,
          moduleScope,
          tenantId: null,
        },
        include: {
          from: { select: { id: true, name: true, email: true } },
          to: { select: { id: true, name: true, email: true } },
        },
      });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'ApprovalDelegation',
        entityId: row.id,
        newData: { toUserId, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), moduleScope },
      });
      return row;
    });
    return { ok: true as const, delegation: created };
  }

  async deleteDelegation(viewer: ScopeViewer, id: string) {
    const existing = await this.client(viewer).approvalDelegation.findUnique({ where: { id } });
    if (!existing) {
      throw error('NOT_FOUND', 'Approval delegation not found', HttpStatus.NOT_FOUND);
    }
    if (viewer.role !== 'DIRECTOR' && existing.fromUserId !== viewer.id) {
      throw error('FORBIDDEN', 'Only the delegator or DIRECTOR may revoke this delegation', HttpStatus.FORBIDDEN);
    }
    await this.prisma.runAsUser(viewer, async (tx) => {
      await tx.approvalDelegation.delete({ where: { id } });
      await this.audit.writeAuditInTx(tx, {
        actorId: viewer.id,
        action: 'DELETE',
        entity: 'ApprovalDelegation',
        entityId: id,
        oldData: { fromUserId: existing.fromUserId, toUserId: existing.toUserId },
      });
    });
    return { ok: true as const, id };
  }

  /** Check whether `userId` holds an active approval delegation for a module. */
  async hasActiveDelegation(viewer: ScopeViewer, moduleScope?: string): Promise<boolean> {
    const now = new Date();
    const hit = await this.client(viewer).approvalDelegation.findFirst({
      where: {
        toUserId: viewer.id,
        startsAt: { lte: now },
        endsAt: { gte: now },
        ...(moduleScope
          ? { OR: [{ moduleScope: null }, { moduleScope }] }
          : {}),
      },
      select: { id: true },
    });
    return Boolean(hit);
  }
}
