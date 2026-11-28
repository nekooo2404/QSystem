import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface AuditWriteInput {
  actorId: string;
  action: string;
  entity: string;
  entityId?: string | null;
  oldData?: unknown;
  newData?: unknown;
}

/**
 * Audit service: the single writer for `audit_logs`.
 *
 * Supports both standalone `writeAudit` (inside `withIdentity(actorId, ...)`)
 * and transactional `writeAuditInTx(tx, input)` so critical business mutations
 * and their audit records commit atomically in the same database transaction.
 */
@Injectable()
export class AuditService {
  // Explicit token — esbuild (vitest) does not emit decorator metadata.
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async writeAuditInTx(
    tx: Pick<Prisma.TransactionClient, 'auditLog'>,
    input: AuditWriteInput,
  ): Promise<void> {
    await tx.auditLog.create({
      data: {
        actorId: input.actorId,
        action: input.action,
        entity: input.entity,
        ...(input.entityId ? { entityId: input.entityId } : {}),
        ...(input.oldData !== undefined ? { oldData: input.oldData as object } : {}),
        ...(input.newData !== undefined ? { newData: input.newData as object } : {}),
        tenantId: null,
      },
    });
  }

  async writeAudit(input: AuditWriteInput): Promise<void> {
    await this.prisma.withIdentity(input.actorId, async (tx) => {
      await this.writeAuditInTx(tx, input);
    });
  }
}
