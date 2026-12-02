import {
  CallHandler,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { from, mergeMap, type Observable } from 'rxjs';
import { TaskPayload4WSchema } from '@qsystem/contracts';
import { AbilitiesFactory } from '../common/abilities.factory';
import { filterSalaryList } from './field-filter.util';
import { PrismaService } from '../prisma/prisma.service';

function error(code: string, message: string, status: HttpStatus): HttpException {
  return new HttpException({ code, message }, status);
}

const FOUR_W = ['what', 'who', 'when', 'where'] as const;

function isTaskCollectionPath(cleanPath: string): boolean {
  return cleanPath === '/org/tasks' || cleanPath === '/api/v1/tasks';
}

function extractTaskPatchId(cleanPath: string): string | null {
  if (cleanPath.startsWith('/org/tasks/')) {
    return cleanPath.split('/')[3] || 'unknown';
  }
  if (cleanPath.startsWith('/api/v1/tasks/')) {
    return cleanPath.split('/')[4] || 'unknown';
  }
  return null;
}

function isUsersCollectionPath(cleanPath: string): boolean {
  return cleanPath === '/org/users' || cleanPath === '/api/v1/users';
}

@Injectable()
export class SensorsInterceptor implements NestInterceptor {
  constructor(
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const req = context.switchToHttp().getRequest<{
      user?: { id: string; role: Parameters<AbilitiesFactory['resolveViewer']>[0]['role'] };
      body?: Record<string, unknown>;
      method: string;
      path: string;
    }>();
    const viewer = req.user;
    const cleanPath = req.path.replace(/\/+$/, '') || '/';

    // 4W guard on TASK creation endpoints (/org/tasks and /api/v1/tasks).
    if (isTaskCollectionPath(cleanPath) && req.method === 'POST') {
      const parsed = TaskPayload4WSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        const missing = FOUR_W.filter(
          (key) => (req.body ?? {})[key] === undefined || (req.body ?? {})[key] === '',
        );
        throw error(
          'TASK_4W_INCOMPLETE',
          `TASK payload incomplete: missing ${missing.length > 0 ? missing.join(', ') : 'valid what/who/when/where'}`,
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
    }

    // LDP guard: a MANAGER touching a DIRECT-flow TASK is monitor-only —
    // block the write, stamp an audit row, 403 coded.
    const taskPatchId = req.method === 'PATCH' ? extractTaskPatchId(cleanPath) : null;
    if (taskPatchId) {
      const body = (req.body ?? {}) as { flow?: unknown; action?: unknown };
      if (viewer?.role === 'MANAGER' && body.flow === 'DIRECT') {
        await this.prisma.withIdentity(viewer.id, (tx) =>
          tx.auditLog.create({
            data: {
              actorId: viewer.id,
              action: 'FLOW2_BLOCKED',
              entity: 'TASK',
              entityId: taskPatchId,
              tenantId: null,
            },
          }),
        );
        throw error(
          'FLOW2_MONITOR_ONLY',
          'LDP monitors direct-flow TASKs; modification is blocked',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    return next.handle().pipe(
      mergeMap((data) => {
        if (viewer && req.method === 'GET' && isUsersCollectionPath(cleanPath)) {
          const ability = this.abilities.createFor({
            id: viewer.id,
            role: viewer.role,
            managedDepartmentIds: [],
          });
          return from(
            Promise.resolve(
              filterSalaryList(
                (data ?? []) as Record<string, unknown>[],
                ability.can('read', 'salary'),
              ),
            ),
          );
        }
        return from(Promise.resolve(data));
      }),
    );
  }
}
