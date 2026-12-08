import { Inject, Injectable } from '@nestjs/common';
import { SsoPrismaService } from '../prisma/sso-prisma.service';

@Injectable()
export class SsoAuditService {
  constructor(@Inject(SsoPrismaService) private readonly prisma: SsoPrismaService) {}

  async record(entry: {
    actorUserId?: string | null;
    action: string;
    targetType?: string;
    targetId?: string;
    ipAddress?: string;
    userAgent?: string;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    try {
      await this.prisma.ssoAuditLog.create({
        data: {
          actorUserId: entry.actorUserId ?? null,
          action: entry.action,
          targetType: entry.targetType ?? null,
          targetId: entry.targetId ?? null,
          ipAddress: entry.ipAddress ?? null,
          userAgent: entry.userAgent ?? null,
          metadata: (entry.metadata ?? undefined) as object | undefined,
        },
      });
    } catch {
      // Never fail primary auth flow on audit write error
    }
  }
}
