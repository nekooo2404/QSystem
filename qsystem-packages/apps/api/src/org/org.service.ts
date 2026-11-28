import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  Prisma,
  type CrmContact as PrismaCrmContact,
  type CrmCustomer as PrismaCrmCustomer,
} from '@prisma/client';
import * as argon2 from 'argon2';
import {
  AddTaskDependencySchema,
  ConvertChecklistItemSchema,
  CreateChecklistItemSchema,
  CreateTagSchema,
  CreateTaskSchema,
  CreateProjectSchema,
  CreateWorkPackageSchema,
  CreateUserSchema,
  SetTaskTagsSchema,
  TaskQuerySchema,
  TaskStatusSchema,
  UpdateChecklistItemSchema,
  UpdateTagSchema,
  UpdateTaskSchema,
  UpdateProjectSchema,
  UpdateWorkPackageSchema,
} from '@qsystem/contracts';
import { AuditService } from '../common/audit.service';
import { isAllowed } from '../prisma/prisma-scope.extension';
import { PrismaService, type ScopeViewer } from '../prisma/prisma.service';
import { presignUrl, PRESIGN_EXPIRES_SECONDS, s3ConfigFromEnv } from '../storage/sigv4';

function error(code: string, message: string, status: HttpStatus): HttpException {
  return new HttpException({ code, message }, status);
}

export type CrmSegment = 'enterprise' | 'individual';
export type CrmStage = 'Mới' | 'Tiềm năng' | 'Đàm phán' | 'Đang chăm sóc';

export interface CrmCustomerRecord {
  id: string;
  code: string;
  name: string;
  email: string;
  industry: string;
  segment: CrmSegment;
  ownerInitials: string;
  ownerName: string;
  ownerTone: 'plum' | 'indigo' | 'slate' | 'teal' | 'cyan';
  stage: CrmStage;
  lastContact: string;
  createdById?: string;
  ownerId?: string;
  departmentId?: string | null;
}

export type CrmOpportunityStage =
  | 'Tiếp cận'
  | 'Khảo sát'
  | 'Báo giá'
  | 'Đàm phán'
  | 'Chốt thành công'
  | 'Thất bại';

export type CrmContactRole =
  | 'Đầu mối chính'
  | 'Đầu mối kỹ thuật'
  | 'Đầu mối thanh toán'
  | 'Liên hệ phụ';

export type CrmContactChannel = 'Điện thoại' | 'Email' | 'Zalo' | 'Gặp trực tiếp';

export interface CrmOpportunityRecord {
  id: string;
  code: string;
  name: string;
  customerId: string;
  customerName: string;
  amountVnd: number;
  expectedCloseIso: string;
  stage: CrmOpportunityStage;
  probability: number;
  ownerName: string;
  ownerInitials: string;
  ownerTone: 'plum' | 'indigo' | 'slate' | 'teal' | 'cyan';
  createdAtIso: string;
  closedAtIso?: string;
  notes: string;
}

export interface CrmContactInteractionRecord {
  id: string;
  dateIso: string;
  channel: CrmContactChannel;
  note: string;
  by: string;
}

export interface CrmContactRecord {
  id: string;
  fullName: string;
  jobTitle: string;
  customerId: string;
  customerName: string;
  phone: string;
  email: string;
  contactRole: CrmContactRole;
  channel: CrmContactChannel;
  lastInteractionIso: string;
  ownerName: string;
  ownerInitials: string;
  ownerTone: 'plum' | 'indigo' | 'slate' | 'teal' | 'cyan';
  interactions: CrmContactInteractionRecord[];
}

const VALID_CRM_STAGES = new Set<CrmStage>(['Mới', 'Tiềm năng', 'Đàm phán', 'Đang chăm sóc']);
const VALID_CRM_OPPORTUNITY_STAGES = new Set<CrmOpportunityStage>([
  'Tiếp cận',
  'Khảo sát',
  'Báo giá',
  'Đàm phán',
  'Chốt thành công',
  'Thất bại',
]);
const VALID_CRM_CONTACT_ROLES = new Set<CrmContactRole>([
  'Đầu mối chính',
  'Đầu mối kỹ thuật',
  'Đầu mối thanh toán',
  'Liên hệ phụ',
]);
const VALID_CRM_CONTACT_CHANNELS = new Set<CrmContactChannel>([
  'Điện thoại',
  'Email',
  'Zalo',
  'Gặp trực tiếp',
]);
const CRM_STAGE_PROBABILITY: Record<CrmOpportunityStage, number> = {
  'Tiếp cận': 20,
  'Khảo sát': 35,
  'Báo giá': 55,
  'Đàm phán': 75,
  'Chốt thành công': 100,
  'Thất bại': 0,
};

function crmInitials(name: string, fallback: string): string {
  const letters = name.trim().replace(/[^a-zA-ZÀ-ỹ0-9]/g, '');
  return (letters.slice(0, 2) || fallback).toUpperCase();
}

function ownerInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'MK';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[parts.length - 2][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatTodayVi(): string {
  const now = new Date();
  return `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
}

function assertIsoDate(value: string | undefined | null): void {
  if (value === undefined || value === null) return;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) {
    throw error('INVALID_INPUT', 'Invalid ISO date (expected YYYY-MM-DD)', HttpStatus.BAD_REQUEST);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (month < 1 || month > 12 || day < 1 || day > maxDay) {
    throw error('INVALID_INPUT', 'Invalid calendar date', HttpStatus.BAD_REQUEST);
  }
}

function todayIsoDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function parseOptionalCrmDate(value: unknown, field = 'date'): Date | null | undefined {
  if (value === undefined || value === null || value === '') return value === null ? null : undefined;
  if (typeof value !== 'string') {
    throw error('INVALID_INPUT', `Invalid ${field}`, HttpStatus.BAD_REQUEST);
  }
  assertIsoDate(value);
  return new Date(`${value}T00:00:00.000Z`);
}

function formatCrmDate(value: Date | null | undefined): string {
  return value ? value.toISOString().slice(0, 10) : '';
}

function readJsonArray<T>(value: Prisma.JsonValue): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function isTaskOverdue(dueDate: string | null | undefined, status: string): boolean {
  if (!dueDate || status === 'Hoàn thành') return false;
  const trimmed = dueDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed < todayIsoDate();
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return parsed < today;
}

const VALID_WORKFLOW_STATUSES = new Set<string>(['Cần làm', 'Đang làm', 'Chờ duyệt', 'Hoàn thành']);

function canAdvanceTaskStatus(_current: string, next: string): boolean {
  return VALID_WORKFLOW_STATUSES.has(next);
}

function computeNextRecurrenceIsoDate(dueDate: string, rule: string): string | null {
  const trimmed = dueDate.trim();
  let year: number;
  let month: number;
  let day: number;
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else {
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) return null;
    year = parsed.getUTCFullYear();
    month = parsed.getUTCMonth() + 1;
    day = parsed.getUTCDate();
  }

  if (rule === 'DAILY' || rule === 'WEEKLY') {
    const delta = rule === 'DAILY' ? 1 : 7;
    const next = new Date(Date.UTC(year, month - 1, day + delta));
    return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`;
  }
  if (rule === 'MONTHLY') {
    const totalMonths = month - 1 + 1;
    const targetYear = year + Math.floor(totalMonths / 12);
    const targetMonth0 = ((totalMonths % 12) + 12) % 12;
    const maxDay = new Date(Date.UTC(targetYear, targetMonth0 + 1, 0)).getUTCDate();
    const clampedDay = Math.min(day, maxDay);
    return `${targetYear}-${String(targetMonth0 + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
  }
  return null;
}

const TASK_ENRICH_INCLUDE = {
  project: {
    select: { id: true, name: true },
  },
  checklistItems: {
    select: { id: true, isDone: true },
    orderBy: [{ position: 'asc' as const }, { createdAt: 'asc' as const }],
  },
  subtasks: {
    select: { id: true, status: true },
  },
  blockedBy: {
    include: {
      dependsOnTask: {
        select: { id: true, code: true, title: true, status: true },
      },
    },
  },
  taskTags: {
    include: {
      tag: {
        select: { id: true, name: true, color: true },
      },
    },
  },
} satisfies Prisma.TaskInclude;

type EnrichedPrismaTask = Prisma.TaskGetPayload<{ include: typeof TASK_ENRICH_INCLUDE }>;

function serializeEnrichedTask(row: EnrichedPrismaTask) {
  const checklistTotal = row.checklistItems.length;
  const checklistDone = row.checklistItems.filter((item) => item.isDone).length;
  const subtaskCount = row.subtasks.length;
  const subtaskDoneCount = row.subtasks.filter((sub) => sub.status === 'Hoàn thành').length;
  const activeBlockers = row.blockedBy.filter(
    (dep) => dep.dependsOnTask && dep.dependsOnTask.status !== 'Hoàn thành',
  );
  const tags = row.taskTags.map((tt) => tt.tag);
  const {
    project: projectRel,
    checklistItems: _ci,
    subtasks: _st,
    blockedBy: _bb,
    taskTags: _tt,
    ...base
  } = row;
  return {
    ...base,
    project: projectRel?.name ?? null,
    isOverdue: isTaskOverdue(base.dueDate, base.status),
    checklistDone,
    checklistTotal,
    subtaskCount,
    subtaskDoneCount,
    blockedByCount: activeBlockers.length,
    dependencies: activeBlockers.map((dep) => dep.dependsOnTask),
    tags,
  };
}

@Injectable()
export class OrgService {
  // NOTE: explicit @Inject — vitest runs through esbuild, which does not emit
  // decorator metadata, so constructor-param DI needs explicit tokens.
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async recordAudit(entry: Parameters<AuditService['writeAudit']>[0]) {
    try {
      await this.audit.writeAudit(entry);
    } catch (auditErr) {
      // eslint-disable-next-line no-console
      console.error('qsystem: audit write failed', entry.entity, entry.entityId, auditErr);
    }
  }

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
    const created = await this.prisma.runAsUser(viewer.id, (tx) =>
      tx.department.create({
        data: {
          name: body.name,
          managerId: body.managerId ?? null,
          parentId: body.parentId ?? null,
          tenantId: null,
        },
      }),
    );
    await this.recordAudit({
      actorId: viewer.id,
      action: 'CREATE',
      entity: 'Department',
      entityId: created.id,
      newData: {
        name: created.name,
        managerId: created.managerId,
        parentId: created.parentId,
      },
    });
    return created;
  }

  async updateDepartment(
    viewer: ScopeViewer,
    id: string,
    body: { name?: string; managerId?: string; parentId?: string },
  ) {
    // DIRECTOR may edit any department; a MANAGER only departments they manage.
    // Non-managers / out-of-scope rows must never leak existence: the pre-check
    // through the scoped client returns null for hidden rows → 403 coded.
    // Truly missing rows stay 404 for DIRECTOR (verified via the unscoped
    // existence check below) but remain 403 for anyone else.
    if (viewer.role === 'EMPLOYEE') {
      throw error('FORBIDDEN', 'Insufficient permission', HttpStatus.FORBIDDEN);
    }
    // A department cannot be its own parent (would create a cycle), and only
    // a DIRECTOR may reassign the manager: the RLS WITH CHECK on
    // departments_managed rejects a manager moving that column themselves.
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
    const updated = await this.prisma.runAsUser(viewer.id, (tx) =>
      tx.department.update({
        where: { id },
        data: {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.managerId !== undefined ? { managerId: body.managerId } : {}),
          ...(body.parentId !== undefined ? { parentId: body.parentId } : {}),
        },
      }),
    );
    // Task 9 audit: department edits are sensitive (flow-2 style). The
    // pre-image is `visible` (the scoped pre-check read). All three mutable
    // fields are captured — a manager reassignment or re-parent is more
    // sensitive than a rename and must not record as a no-op.
    await this.recordAudit({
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
        name: updated.name,
        managerId: updated.managerId,
        parentId: updated.parentId,
      },
    });
    return updated;
  }

  async listUsers(viewer: ScopeViewer) {
    const rows = await this.client(viewer).user.findMany({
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
    // Salary stubs: schema has no salary columns yet — DIRECTOR sees the keys,
    // everyone else gets them stripped by the sensors interceptor. Include the
    // keys here so the interceptor has something to filter (EMPLOYEE rows from
    // other viewers are already hidden by scope; DIRECTOR rows keep both).
    return rows.map((row) => ({
      ...row,
      base_salary: 0,
      bonus: 0,
    }));
  }

  async updateUser(
    viewer: ScopeViewer,
    id: string,
    body: { role?: 'DIRECTOR' | 'MANAGER' | 'EMPLOYEE'; status?: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED'; jobTitle?: string | null; departmentId?: string | null; reportsToId?: string | null },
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
            ...(body.status !== undefined ? {
              status: body.status,
              suspendedAt: body.status === 'SUSPENDED' ? new Date() : null,
              deactivatedAt: body.status === 'DEACTIVATED' ? new Date() : null,
            } : {}),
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
        return { existing: current, updated: nextRow };
      });
      if (body.role !== undefined && body.role !== existing.role) {
        await this.prisma.withIdentity(id, (tx) =>
          tx.refreshToken.updateMany({
            where: { userId: id, revokedAt: null },
            data: { revokedAt: new Date() },
          }),
        );
      }
      await this.recordAudit({
        actorId: viewer.id,
        action: 'UPDATE',
        entity: 'User',
        entityId: id,
        oldData: {
          role: existing.role,
          status: existing.status,
          jobTitle: existing.jobTitle,
          departmentId: existing.departmentId,
          reportsToId: existing.reportsToId,
        },
        newData: {
          role: updated.role,
          status: updated.status,
          jobTitle: updated.jobTitle,
          departmentId: updated.departmentId,
          reportsToId: updated.reportsToId,
        },
      });
      return updated;
    } catch (err) {
      // Only "record not found" is 404; FK violations (unknown departmentId /
      // reportsToId) are bad input, not a missing user.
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
      const created = await this.prisma.runAsUser(viewer.id, (tx) =>
        tx.user.create({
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
        }),
      );
      await this.recordAudit({
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'User',
        entityId: created.id,
        newData: {
          email: created.email,
          role: created.role,
          departmentId: created.departmentId,
          ...(body.jobTitle ? { jobTitle: body.jobTitle } : {}),
        },
      });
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

  async listWorkPackages(viewer: ScopeViewer, projectId?: string) {
    return this.client(viewer).workPackage.findMany({
      where: projectId ? { projectId } : undefined,
      orderBy: { createdAt: 'desc' },
      include: { project: { select: { id: true, name: true } } },
    });
  }

  async listProjects(viewer: ScopeViewer) {
    return this.client(viewer).project.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        workPackages: true,
        tasks: {
          select: { id: true, status: true, assigneeName: true },
        },
      },
    });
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
      throw error('FORBIDDEN', 'Only DIRECTOR may create projects', HttpStatus.FORBIDDEN);
    }
    return this.client(viewer).project.create({
      data: {
        name: parsed.data.name.trim(),
        description: parsed.data.description?.trim() || null,
        ownerId: viewer.id,
        tenantId: null,
      },
    });
  }

  /** DIRECTOR edits any visible project; others may edit only ones they own. */
  private assertProjectWrite(viewer: ScopeViewer, existing: { id: string; ownerId: string } | null) {
    if (!existing) throw error('NOT_FOUND', 'Project not found', HttpStatus.NOT_FOUND);
    if (viewer.role === 'EMPLOYEE' && existing.ownerId !== viewer.id) {
      throw error('FORBIDDEN', 'Insufficient permission for project', HttpStatus.FORBIDDEN);
    }
    if (viewer.role === 'MANAGER' && existing.ownerId !== viewer.id) {
      // A manager may still manage packages they own; project edits stay owner-only.
      throw error('FORBIDDEN', 'Only the project owner may edit this project', HttpStatus.FORBIDDEN);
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
    return this.client(viewer).project.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name.trim() } : {}),
        ...(body.description !== undefined ? { description: body.description?.trim() || null } : {}),
      },
    });
  }

  async deleteProject(viewer: ScopeViewer, id: string) {
    const existing = await this.client(viewer).project.findUnique({ where: { id } });
    this.assertProjectWrite(viewer, existing);
    if (viewer.role !== 'DIRECTOR') {
      throw error('FORBIDDEN', 'Only DIRECTOR may delete projects', HttpStatus.FORBIDDEN);
    }
    await this.client(viewer).project.delete({ where: { id } });
    await this.recordAudit({
      actorId: viewer.id,
      action: 'DELETE',
      entity: 'Project',
      entityId: id,
      oldData: { name: existing!.name },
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
      throw error('FORBIDDEN', 'Only DIRECTOR may assign work packages', HttpStatus.FORBIDDEN);
    }
    const body = parsed.data;
    const manager = await this.client(viewer).user.findUnique({
      where: { id: body.managerId },
      select: { id: true, role: true },
    });
    if (!manager || manager.role !== 'MANAGER') {
      throw error('BAD_REQUEST', 'Work packages must be assigned to a MANAGER', HttpStatus.BAD_REQUEST);
    }
    const workPackage = await this.client(viewer).workPackage.create({
      data: {
        projectId: body.projectId,
        name: body.name.trim(),
        description: body.description?.trim() || null,
        managerId: body.managerId,
        assignedById: viewer.id,
        dueDate: body.dueDate ?? null,
      },
    });
    await this.prisma.notification.create({
      data: {
        channel: 'SOCKET',
        recipient: manager.id,
        recipientId: manager.id,
        payload: { type: 'WORK_PACKAGE_ASSIGNED', workPackageId: workPackage.id, projectId: workPackage.projectId },
        status: 'PENDING',
        tenantId: null,
      },
    });
    return workPackage;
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
    if (!existing) throw error('NOT_FOUND', 'Work package not found', HttpStatus.NOT_FOUND);
    if (viewer.role === 'EMPLOYEE' || (viewer.role === 'MANAGER' && existing.managerId !== viewer.id)) {
      throw error('FORBIDDEN', 'Insufficient permission for work package', HttpStatus.FORBIDDEN);
    }
    return this.client(viewer).workPackage.update({ where: { id }, data: parsed.data });
  }

  async listTaskComments(viewer: ScopeViewer, taskId: string) {
    await this.assertTaskVisible(viewer, taskId);
    return this.client(viewer).taskComment.findMany({
      where: { taskId },
      orderBy: { createdAt: 'asc' },
      include: { author: { select: { id: true, name: true } } },
    });
  }

  async addTaskComment(viewer: ScopeViewer, taskId: string, raw: unknown) {
    await this.assertTaskVisible(viewer, taskId);
    const text = typeof (raw as { text?: unknown })?.text === 'string'
      ? (raw as { text: string }).text.trim()
      : '';
    if (!text) throw error('INVALID_INPUT', 'Comment text is required', HttpStatus.BAD_REQUEST);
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
    await this.assertTaskVisible(viewer, taskId);
    return this.client(viewer).taskHistory.findMany({
      where: { taskId },
      orderBy: { createdAt: 'asc' },
      include: { actor: { select: { id: true, name: true } } },
    });
  }

  async addTaskHistory(viewer: ScopeViewer, taskId: string, raw: unknown) {
    await this.assertTaskVisible(viewer, taskId);
    const text = typeof (raw as { text?: unknown })?.text === 'string'
      ? (raw as { text: string }).text.trim()
      : '';
    if (!text) throw error('INVALID_INPUT', 'History text is required', HttpStatus.BAD_REQUEST);
    return this.client(viewer).taskHistory.create({ data: { taskId, actorId: viewer.id, text } });
  }

  async addTaskAttachment(viewer: ScopeViewer, taskId: string, raw: unknown) {
    await this.assertTaskVisible(viewer, taskId);
    const body = raw as { name?: unknown; storageKey?: unknown; size?: unknown; mimeType?: unknown };
    if (typeof body.name !== 'string' || typeof body.storageKey !== 'string') {
      throw error('INVALID_INPUT', 'Attachment name and storageKey are required', HttpStatus.BAD_REQUEST);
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
    await this.assertTaskVisible(viewer, taskId);
    return this.client(viewer).taskAttachment.findMany({ where: { taskId }, orderBy: { createdAt: 'asc' } });
  }

  async getTaskAttachmentDownload(viewer: ScopeViewer, taskId: string, attachmentId: string) {
    await this.assertTaskVisible(viewer, taskId);
    const attachment = await this.client(viewer).taskAttachment.findUnique({ where: { id: attachmentId } });
    if (!attachment || attachment.taskId !== taskId) {
      throw error('NOT_FOUND', 'Attachment not found', HttpStatus.NOT_FOUND);
    }
    return {
      id: attachment.id,
      name: attachment.name,
      storageKey: attachment.storageKey,
      url: presignUrl(s3ConfigFromEnv(), 'GET', 'qsystem-docs', attachment.storageKey, PRESIGN_EXPIRES_SECONDS, {
        'response-content-disposition': `attachment; filename="${attachment.name.replace(/"/g, '')}"`,
      }),
      expiresInSeconds: PRESIGN_EXPIRES_SECONDS,
    };
  }

  async deleteTaskAttachment(viewer: ScopeViewer, taskId: string, attachmentId: string) {
    await this.assertTaskVisible(viewer, taskId);
    const attachment = await this.client(viewer).taskAttachment.findUnique({ where: { id: attachmentId } });
    if (!attachment || attachment.taskId !== taskId) {
      throw error('NOT_FOUND', 'Attachment not found', HttpStatus.NOT_FOUND);
    }
    await this.client(viewer).taskAttachment.delete({ where: { id: attachmentId } });
    await this.client(viewer).taskHistory.create({
      data: { taskId, actorId: viewer.id, text: `${viewer.id} đã xóa đính kèm ${attachment.name}` },
    });
    return { ok: true as const, id: attachmentId };
  }

  private async assertTaskVisible(viewer: ScopeViewer, taskId: string) {
    const task = await this.client(viewer).task.findUnique({ where: { id: taskId } });
    if (!task) throw error('NOT_FOUND', 'Task not found', HttpStatus.NOT_FOUND);
    return task;
  }

  private async assertTaskWritable(viewer: ScopeViewer, taskId: string) {
    const task = await this.assertTaskVisible(viewer, taskId);
    if (task.flow === 'DIRECT' && viewer.role === 'MANAGER') {
      await this.recordAudit({
        actorId: viewer.id,
        action: 'FLOW2_BLOCKED',
        entity: 'TASK',
        entityId: taskId,
      });
      throw error(
        'FLOW2_MONITOR_ONLY',
        'Direct-flow tasks are monitor-only for managers',
        HttpStatus.FORBIDDEN,
      );
    }
    if (viewer.role === 'EMPLOYEE' && task.assigneeId && task.assigneeId !== viewer.id) {
      throw error(
        'FORBIDDEN',
        'Employees may only modify tasks assigned to them',
        HttpStatus.FORBIDDEN,
      );
    }
    return task;
  }

  private async assertValidParentTask(
    viewer: ScopeViewer,
    taskId: string | null,
    parentTaskId: string | null | undefined,
  ): Promise<void> {
    if (!parentTaskId) return;
    if (taskId && parentTaskId === taskId) {
      throw error('HIERARCHY_CYCLE', 'Task cannot be its own parent', HttpStatus.CONFLICT);
    }
    const parent = await this.client(viewer).task.findUnique({
      where: { id: parentTaskId },
      select: {
        id: true,
        parentTaskId: true,
        ownerId: true,
        assigneeId: true,
        departmentId: true,
      },
    });
    if (!parent) {
      throw error('NOT_FOUND', 'Parent task not found', HttpStatus.NOT_FOUND);
    }
    if (!taskId) return;

    const hasCycle = await this.prisma.checkParentCycle(taskId, parentTaskId);
    if (hasCycle) {
      throw error('HIERARCHY_CYCLE', 'Task hierarchy cycle detected', HttpStatus.CONFLICT);
    }
  }

  private async recalculateChecklistProgressTx(tx: Prisma.TransactionClient, taskId: string) {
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

  async listTaskChecklist(viewer: ScopeViewer, taskId: string) {
    await this.assertTaskVisible(viewer, taskId);
    return this.client(viewer).taskChecklistItem.findMany({
      where: { taskId },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async addTaskChecklistItem(viewer: ScopeViewer, taskId: string, raw: unknown) {
    await this.assertTaskWritable(viewer, taskId);
    const parsed = CreateChecklistItemSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid checklist item', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    return this.prisma.runAsUser(viewer, async (tx) => {
      const agg = await tx.taskChecklistItem.aggregate({
        where: { taskId },
        _max: { position: true },
      });
      const nextPos = (agg._max.position ?? -1) + 1;
      const item = await tx.taskChecklistItem.create({
        data: {
          taskId,
          title: parsed.data.title,
          position: parsed.data.position ?? nextPos,
          isDone: false,
        },
      });
      const stats = await this.recalculateChecklistProgressTx(tx, taskId);
      return { ok: true as const, item, ...stats };
    });
  }

  async updateTaskChecklistItem(
    viewer: ScopeViewer,
    taskId: string,
    itemId: string,
    raw: unknown,
  ) {
    await this.assertTaskWritable(viewer, taskId);
    const parsed = UpdateChecklistItemSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid checklist update', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    return this.prisma.runAsUser(viewer, async (tx) => {
      const existing = await tx.taskChecklistItem.findUnique({
        where: { id: itemId },
        include: { task: true },
      });
      if (!existing || existing.taskId !== taskId) {
        throw error('NOT_FOUND', 'Checklist item not found', HttpStatus.NOT_FOUND);
      }
      const item = await tx.taskChecklistItem.update({
        where: { id: itemId },
        data: {
          ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
          ...(parsed.data.isDone !== undefined ? { isDone: parsed.data.isDone } : {}),
          ...(parsed.data.position !== undefined ? { position: parsed.data.position } : {}),
        },
      });
      const stats = await this.recalculateChecklistProgressTx(tx, taskId);
      return { ok: true as const, item, ...stats };
    });
  }

  async deleteTaskChecklistItem(viewer: ScopeViewer, taskId: string, itemId: string) {
    await this.assertTaskWritable(viewer, taskId);
    return this.prisma.runAsUser(viewer, async (tx) => {
      const existing = await tx.taskChecklistItem.findUnique({
        where: { id: itemId },
        include: { task: true },
      });
      if (!existing || existing.taskId !== taskId) {
        throw error('NOT_FOUND', 'Checklist item not found', HttpStatus.NOT_FOUND);
      }
      await tx.taskChecklistItem.delete({ where: { id: itemId } });
      const stats = await this.recalculateChecklistProgressTx(tx, taskId);
      return { ok: true as const, id: itemId, ...stats };
    });
  }

  async convertChecklistItemToSubtask(
    viewer: ScopeViewer,
    taskId: string,
    itemId: string,
    raw: unknown,
  ) {
    const parentTask = await this.assertTaskWritable(viewer, taskId);
    const parsed = ConvertChecklistItemSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid subtask conversion payload', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    const existingItem = await this.client(viewer).taskChecklistItem.findUnique({
      where: { id: itemId },
      include: { task: true },
    });
    if (!existingItem || existingItem.taskId !== taskId) {
      throw error('NOT_FOUND', 'Checklist item not found', HttpStatus.NOT_FOUND);
    }
    if (existingItem.convertedTaskId) {
      throw error('CONFLICT', 'Checklist item was already converted to a subtask', HttpStatus.CONFLICT);
    }
    let inheritedWorkPackageId: string | undefined;
    if (parentTask.workPackageId && viewer.role !== 'EMPLOYEE') {
      if (viewer.role === 'DIRECTOR') {
        inheritedWorkPackageId = parentTask.workPackageId;
      } else {
        const pkg = await this.client(viewer).workPackage.findUnique({
          where: { id: parentTask.workPackageId },
          select: { id: true, managerId: true, assignedById: true },
        });
        if (pkg && pkg.managerId === viewer.id) {
          inheritedWorkPackageId = parentTask.workPackageId;
        }
      }
    }
    const dueDate = parsed.data.dueDate?.trim() || parentTask.dueDate;
    const assigneeId = parsed.data.assigneeId ?? parentTask.assigneeId ?? undefined;
    const createdSubtask = await this.createTask(viewer, {
      title: existingItem.title,
      what: existingItem.title,
      who: assigneeId ?? parentTask.who,
      when: dueDate,
      where: parentTask.where,
      dueDate,
      status: 'Cần làm',
      priority: parsed.data.priority ?? (parentTask.priority as 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT'),
      ...(assigneeId ? { assigneeId } : {}),
      ...(parsed.data.assigneeName ? { assigneeName: parsed.data.assigneeName } : {}),
      departmentId: parentTask.departmentId,
      ...(parentTask.projectId ? { projectId: parentTask.projectId } : {}),
      ...(inheritedWorkPackageId ? { workPackageId: inheritedWorkPackageId } : {}),
      parentTaskId: taskId,
    });
    const { item, ...stats } = await this.prisma.runAsUser(viewer, async (tx) => {
      const updatedItem = await tx.taskChecklistItem.update({
        where: { id: itemId },
        data: { isDone: true, convertedTaskId: createdSubtask.task.id },
      });
      const nextStats = await this.recalculateChecklistProgressTx(tx, taskId);
      return { item: updatedItem, ...nextStats };
    });
    return { ok: true as const, item, subtask: createdSubtask.task, ...stats };
  }

  async listTaskSubtasks(viewer: ScopeViewer, taskId: string) {
    await this.assertTaskVisible(viewer, taskId);
    const rows = await this.client(viewer).task.findMany({
      where: { parentTaskId: taskId },
      include: TASK_ENRICH_INCLUDE,
      orderBy: [{ createdAt: 'asc' }],
    });
    return rows.map((r) => serializeEnrichedTask(r));
  }

  async listTaskDependencies(viewer: ScopeViewer, taskId: string) {
    await this.assertTaskVisible(viewer, taskId);
    const [blockedBy, blocking] = await Promise.all([
      this.client(viewer).taskDependency.findMany({
        where: { taskId },
        orderBy: { createdAt: 'asc' },
        include: {
          dependsOnTask: {
            select: {
              id: true,
              code: true,
              title: true,
              status: true,
              dueDate: true,
              assigneeName: true,
            },
          },
        },
      }),
      this.client(viewer).taskDependency.findMany({
        where: { dependsOnTaskId: taskId },
        orderBy: { createdAt: 'asc' },
        include: {
          task: {
            select: {
              id: true,
              code: true,
              title: true,
              status: true,
              dueDate: true,
              assigneeName: true,
            },
          },
        },
      }),
    ]);
    const activeBlockerCount = blockedBy.filter(
      (dep) => dep.dependsOnTask && dep.dependsOnTask.status !== 'Hoàn thành',
    ).length;
    return { blockedBy, blocking, activeBlockerCount };
  }

  async addTaskDependency(viewer: ScopeViewer, taskId: string, raw: unknown) {
    const parsed = AddTaskDependencySchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid dependency payload', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    const { dependsOnTaskId } = parsed.data;
    if (taskId === dependsOnTaskId) {
      throw error('DEPENDENCY_CYCLE', 'Task cannot depend on itself', HttpStatus.CONFLICT);
    }
    await this.assertTaskWritable(viewer, taskId);
    const blockerTask = await this.assertTaskVisible(viewer, dependsOnTaskId);

    const hasCycle = await this.prisma.checkDependencyCycle(taskId, dependsOnTaskId);
    if (hasCycle) {
      throw error('DEPENDENCY_CYCLE', 'Circular task dependency detected', HttpStatus.CONFLICT);
    }

    try {
      const dependency = await this.client(viewer).taskDependency.create({
        data: { taskId, dependsOnTaskId },
        include: {
          dependsOnTask: {
            select: {
              id: true,
              code: true,
              title: true,
              status: true,
              dueDate: true,
              assigneeName: true,
            },
          },
        },
      });
      await this.client(viewer).taskHistory.create({
        data: {
          taskId,
          actorId: viewer.id,
          text: `${viewer.id} đã thêm phụ thuộc vào ${blockerTask.code}`,
        },
      });
      return { ok: true as const, dependency };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw error('CONFLICT', 'Dependency already exists', HttpStatus.CONFLICT);
      }
      throw err;
    }
  }

  async removeTaskDependency(viewer: ScopeViewer, taskId: string, dependsOnTaskId: string) {
    await this.assertTaskWritable(viewer, taskId);
    const deleted = await this.client(viewer).taskDependency.deleteMany({
      where: { taskId, dependsOnTaskId },
    });
    if (deleted.count === 0) {
      throw error('NOT_FOUND', 'Dependency not found', HttpStatus.NOT_FOUND);
    }
    return { ok: true as const, taskId, dependsOnTaskId };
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
      throw error('FORBIDDEN', 'Only DIRECTOR or MANAGER may create company tags', HttpStatus.FORBIDDEN);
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
      throw error('CONFLICT', 'Tag name already exists', HttpStatus.CONFLICT);
    }
    try {
      const tag = await this.client(viewer).tag.create({
        data: {
          name: parsed.data.name,
          color: parsed.data.color,
          createdById: viewer.id,
          tenantId: null,
        },
      });
      await this.recordAudit({
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'Tag',
        entityId: tag.id,
        newData: { name: tag.name, color: tag.color },
      });
      return { ok: true as const, tag };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw error('CONFLICT', 'Tag name already exists', HttpStatus.CONFLICT);
      }
      throw err;
    }
  }

  async updateTag(viewer: ScopeViewer, id: string, raw: unknown) {
    if (viewer.role === 'EMPLOYEE') {
      throw error('FORBIDDEN', 'Only DIRECTOR or MANAGER may update company tags', HttpStatus.FORBIDDEN);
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
      throw error('NOT_FOUND', 'Tag not found', HttpStatus.NOT_FOUND);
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
        throw error('CONFLICT', 'Tag name already exists', HttpStatus.CONFLICT);
      }
    }
    try {
      const tag = await this.client(viewer).tag.update({
        where: { id },
        data: {
          ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
          ...(parsed.data.color !== undefined ? { color: parsed.data.color } : {}),
        },
      });
      await this.recordAudit({
        actorId: viewer.id,
        action: 'UPDATE',
        entity: 'Tag',
        entityId: tag.id,
        oldData: { name: current.name, color: current.color },
        newData: { name: tag.name, color: tag.color },
      });
      return { ok: true as const, tag };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw error('CONFLICT', 'Tag name already exists', HttpStatus.CONFLICT);
      }
      throw err;
    }
  }

  async deleteTag(viewer: ScopeViewer, id: string) {
    if (viewer.role === 'EMPLOYEE') {
      throw error('FORBIDDEN', 'Only DIRECTOR or MANAGER may delete company tags', HttpStatus.FORBIDDEN);
    }
    const current = await this.client(viewer).tag.findUnique({ where: { id } });
    if (!current) {
      throw error('NOT_FOUND', 'Tag not found', HttpStatus.NOT_FOUND);
    }
    await this.client(viewer).tag.delete({ where: { id } });
    await this.recordAudit({
      actorId: viewer.id,
      action: 'DELETE',
      entity: 'Tag',
      entityId: id,
      oldData: { name: current.name },
    });
    return { ok: true as const, id };
  }

  async setTaskTags(viewer: ScopeViewer, taskId: string, raw: unknown) {
    await this.assertTaskWritable(viewer, taskId);
    const parsed = SetTaskTagsSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid tagIds payload', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    const uniqueTagIds = Array.from(new Set(parsed.data.tagIds));
    const updatedRow = await this.prisma.runAsUser(viewer, async (tx) => {
      if (uniqueTagIds.length > 0) {
        const foundCount = await tx.tag.count({
          where: { id: { in: uniqueTagIds } },
        });
        if (foundCount !== uniqueTagIds.length) {
          throw error('BAD_REQUEST', 'One or more tagIds do not exist', HttpStatus.BAD_REQUEST);
        }
      }
      await tx.taskTag.deleteMany({ where: { taskId } });
      if (uniqueTagIds.length > 0) {
        await tx.taskTag.createMany({
          data: uniqueTagIds.map((tagId) => ({ taskId, tagId })),
          skipDuplicates: true,
        });
      }
      await tx.task.update({
        where: { id: taskId },
        data: { version: { increment: 1 } },
      });
      return tx.task.findUniqueOrThrow({
        where: { id: taskId },
        include: TASK_ENRICH_INCLUDE,
      });
    });
    return { ok: true as const, task: serializeEnrichedTask(updatedRow) };
  }

  private async maybeSpawnNextRecurringTask(
    viewer: ScopeViewer,
    completedRow: EnrichedPrismaTask,
  ) {
    if (!completedRow.recurrenceRule || completedRow.nextSpawnedTaskId) {
      return null;
    }
    const nextDueDate = computeNextRecurrenceIsoDate(
      completedRow.dueDate,
      completedRow.recurrenceRule,
    );
    if (!nextDueDate) return null;
    if (
      completedRow.recurrenceEndDate &&
      nextDueDate > completedRow.recurrenceEndDate.trim()
    ) {
      return null;
    }

    const checklistTemplate = await this.client(viewer).taskChecklistItem.findMany({
      where: { taskId: completedRow.id },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    });
    const tagIds = completedRow.taskTags.map((tt) => tt.tag.id);
    const nextCode = await this.prisma.nextTaskCode();

    try {
      const spawnedRow = await this.prisma.withIdentity(viewer.id, async (tx) => {
        const fresh = await tx.task.findUnique({
          where: { id: completedRow.id },
          select: { nextSpawnedTaskId: true },
        });
        if (!fresh || fresh.nextSpawnedTaskId) {
          return null;
        }
        const created = await tx.task.create({
          data: {
            code: nextCode,
            title: completedRow.title,
            what: completedRow.what,
            who: completedRow.who,
            when: nextDueDate,
            where: completedRow.where,
            status: 'Cần làm',
            priority: completedRow.priority,
            flow: completedRow.flow,
            dueDate: nextDueDate,
            assigneeId: completedRow.assigneeId,
            assigneeName: completedRow.assigneeName,
            ownerId: completedRow.ownerId,
            departmentId: completedRow.departmentId,
            tenantId: completedRow.tenantId,
            projectId: completedRow.projectId,
            workPackageId: completedRow.workPackageId,
            assignmentMode: completedRow.assignmentMode,
            progress: 0,
            parentTaskId: completedRow.parentTaskId,
            recurrenceRule: completedRow.recurrenceRule,
            recurrenceEndDate: completedRow.recurrenceEndDate,
            recurrenceSourceId: completedRow.recurrenceSourceId ?? completedRow.id,
            ...(checklistTemplate.length > 0
              ? {
                  checklistItems: {
                    create: checklistTemplate.map((item, idx) => ({
                      title: item.title,
                      position: idx,
                      isDone: false,
                      convertedTaskId: null,
                    })),
                  },
                }
              : {}),
            ...(tagIds.length > 0
              ? {
                  taskTags: {
                    create: tagIds.map((tagId) => ({ tagId })),
                  },
                }
              : {}),
          },
          include: TASK_ENRICH_INCLUDE,
        });
        const linked = await tx.task.updateMany({
          where: { id: completedRow.id, nextSpawnedTaskId: null },
          data: { nextSpawnedTaskId: created.id },
        });
        if (linked.count === 0) {
          throw new Error('RECURRENCE_ALREADY_SPAWNED');
        }
        return created;
      });
      return spawnedRow ? serializeEnrichedTask(spawnedRow) : null;
    } catch (err) {
      if (err instanceof Error && err.message === 'RECURRENCE_ALREADY_SPAWNED') {
        return null;
      }
      throw err;
    }
  }

  async runDueRecurringTasks(viewer: ScopeViewer) {
    if (viewer.role === 'EMPLOYEE') {
      throw error('FORBIDDEN', 'Only DIRECTOR or MANAGER may run due recurring tasks', HttpStatus.FORBIDDEN);
    }
    const candidates = await this.client(viewer).task.findMany({
      where: {
        recurrenceRule: { not: null },
        nextSpawnedTaskId: null,
        dueDate: { lte: todayIsoDate() },
      },
      include: TASK_ENRICH_INCLUDE,
    });
    const spawned = [];
    for (const row of candidates) {
      const next = await this.maybeSpawnNextRecurringTask(viewer, row);
      if (next) spawned.push(next);
    }
    return { ok: true as const, spawnedCount: spawned.length, spawned };
  }

  async listLeaves(viewer: ScopeViewer) {
    return this.client(viewer).leaveRequest.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { id: true, name: true, email: true, departmentId: true } },
        reviewer: { select: { id: true, name: true } },
      },
    });
  }

  async createLeave(viewer: ScopeViewer, raw: unknown) {
    const body = raw as { fromDate?: unknown; toDate?: unknown; days?: unknown; reason?: unknown; type?: unknown };
    if (typeof body.fromDate !== 'string' || typeof body.toDate !== 'string' || typeof body.reason !== 'string') {
      throw error('INVALID_INPUT', 'fromDate, toDate and reason are required', HttpStatus.BAD_REQUEST);
    }
    const days = typeof body.days === 'number' && body.days > 0 ? Math.ceil(body.days) : 1;
    const code = `LV-${Date.now()}`;
    return this.client(viewer).leaveRequest.create({
      data: {
        code,
        userId: viewer.id,
        fromDate: body.fromDate,
        toDate: body.toDate,
        days,
        reason: body.reason.trim(),
        type: typeof body.type === 'string' ? body.type : 'Phép năm',
      },
      include: { user: { select: { id: true, name: true, email: true, departmentId: true } } },
    });
  }

  async reviewLeave(viewer: ScopeViewer, id: string, raw: unknown) {
    if (viewer.role === 'EMPLOYEE') throw error('FORBIDDEN', 'Only managers may review leave', HttpStatus.FORBIDDEN);
    const body = raw as { status?: unknown; rejectionReason?: unknown };
    if (body.status !== 'APPROVED' && body.status !== 'REJECTED') {
      throw error('INVALID_INPUT', 'status must be APPROVED or REJECTED', HttpStatus.BAD_REQUEST);
    }
    const existing = await this.client(viewer).leaveRequest.findUnique({ where: { id } });
    if (!existing) throw error('NOT_FOUND', 'Leave request not found', HttpStatus.NOT_FOUND);
    return this.client(viewer).leaveRequest.update({
      where: { id },
      data: {
        status: body.status,
        reviewerId: viewer.id,
        reviewedAt: new Date(),
        rejectionReason: body.status === 'REJECTED' && typeof body.rejectionReason === 'string'
          ? body.rejectionReason.trim()
          : null,
      },
    });
  }

  async listCalendarEvents(viewer: ScopeViewer, from?: string, to?: string) {
    return this.client(viewer).calendarEvent.findMany({
      where: {
        ...(from || to ? { startsAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } } : {}),
      },
      orderBy: { startsAt: 'asc' },
    });
  }

  async createCalendarEvent(viewer: ScopeViewer, raw: unknown) {
    const body = raw as { title?: unknown; startsAt?: unknown; endsAt?: unknown; color?: unknown; description?: unknown };
    if (typeof body.title !== 'string' || typeof body.startsAt !== 'string' || Number.isNaN(Date.parse(body.startsAt))) {
      throw error('INVALID_INPUT', 'title and startsAt are required', HttpStatus.BAD_REQUEST);
    }
    return this.client(viewer).calendarEvent.create({
      data: {
        ownerId: viewer.id,
        title: body.title.trim(),
        startsAt: new Date(body.startsAt),
        endsAt: typeof body.endsAt === 'string' && !Number.isNaN(Date.parse(body.endsAt)) ? new Date(body.endsAt) : null,
        color: typeof body.color === 'string' ? body.color : 'blue',
        description: typeof body.description === 'string' ? body.description.trim() : null,
      },
    });
  }

  async deleteCalendarEvent(viewer: ScopeViewer, id: string) {
    const existing = await this.client(viewer).calendarEvent.findUnique({ where: { id } });
    if (!existing) throw error('NOT_FOUND', 'Calendar event not found', HttpStatus.NOT_FOUND);
    await this.client(viewer).calendarEvent.delete({ where: { id } });
    return { ok: true as const, id };
  }

  async updateCalendarEvent(viewer: ScopeViewer, id: string, raw: unknown) {
    const body = raw as { title?: unknown; startsAt?: unknown; endsAt?: unknown; color?: unknown; description?: unknown };
    const existing = await this.client(viewer).calendarEvent.findUnique({ where: { id } });
    if (!existing) throw error('NOT_FOUND', 'Calendar event not found', HttpStatus.NOT_FOUND);
    return this.client(viewer).calendarEvent.update({
      where: { id },
      data: {
        ...(typeof body.title === 'string' && body.title.trim() ? { title: body.title.trim() } : {}),
        ...(typeof body.startsAt === 'string' && !Number.isNaN(Date.parse(body.startsAt))
          ? { startsAt: new Date(body.startsAt) }
          : {}),
        ...(typeof body.endsAt === 'string' && !Number.isNaN(Date.parse(body.endsAt))
          ? { endsAt: new Date(body.endsAt) }
          : {}),
        ...(typeof body.color === 'string' ? { color: body.color } : {}),
        ...(typeof body.description === 'string' ? { description: body.description.trim() } : {}),
      },
    });
  }

  /** HR attendance — server clock is authoritative; client timestamps ignored. */
  async listAttendance(viewer: ScopeViewer, date?: string) {
    return this.client(viewer).attendanceRecord.findMany({
      where: date ? { date } : undefined,
      orderBy: [{ date: 'desc' }, { checkInAt: 'asc' }],
      include: { user: { select: { id: true, name: true, email: true, departmentId: true } } },
    });
  }

  async attendanceCheckIn(viewer: ScopeViewer) {
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const existing = await this.client(viewer).attendanceRecord.findUnique({
      where: { userId_date: { userId: viewer.id, date } },
    });
    if (existing?.checkInAt) throw error('CONFLICT', 'Already checked in today', HttpStatus.CONFLICT);
    return this.client(viewer).attendanceRecord.upsert({
      where: { userId_date: { userId: viewer.id, date } },
      create: { userId: viewer.id, date, checkInAt: now, status: 'Đúng giờ' },
      update: { checkInAt: now },
      include: { user: { select: { id: true, name: true, email: true, departmentId: true } } },
    });
  }

  async attendanceCheckOut(viewer: ScopeViewer) {
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const existing = await this.client(viewer).attendanceRecord.findUnique({
      where: { userId_date: { userId: viewer.id, date } },
    });
    if (!existing?.checkInAt) throw error('BAD_REQUEST', 'Check in before check out', HttpStatus.BAD_REQUEST);
    if (existing.checkOutAt) throw error('CONFLICT', 'Already checked out today', HttpStatus.CONFLICT);
    return this.client(viewer).attendanceRecord.update({
      where: { id: existing.id },
      data: { checkOutAt: now },
      include: { user: { select: { id: true, name: true, email: true, departmentId: true } } },
    });
  }

  async listTasks(viewer: ScopeViewer, rawQuery: Record<string, unknown>) {
    const parsed = TaskQuerySchema.safeParse(rawQuery ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid task query', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    const {
      status,
      overdue,
      blocked,
      departmentId,
      ownerId,
      assigneeId,
      projectId,
      workPackageId,
      parentTaskId,
      tagId,
      tagIds,
      q,
      page,
      pageSize,
    } = parsed.data;
    const trimmedQ = q?.trim();
    const filterOverdue = overdue === true || status === 'Quá hạn';
    const workflowStatus = status && status !== 'Quá hạn' ? status : undefined;
    const mergedTagIds = Array.from(
      new Set([...(tagId ? [tagId] : []), ...(tagIds ?? [])]),
    );

    const where: Prisma.TaskWhereInput = {
      ...(filterOverdue
        ? {
            status: workflowStatus ?? { not: 'Hoàn thành' },
            dueDate: { lt: todayIsoDate() },
          }
        : workflowStatus
          ? { status: workflowStatus }
          : {}),
      ...(blocked === true
        ? {
            blockedBy: {
              some: {
                dependsOnTask: { status: { not: 'Hoàn thành' } },
              },
            },
          }
        : {}),
      ...(departmentId ? { departmentId } : {}),
      ...(ownerId ? { ownerId } : {}),
      ...(assigneeId ? { assigneeId } : {}),
      ...(projectId ? { projectId } : {}),
      ...(workPackageId ? { workPackageId } : {}),
      ...(parentTaskId !== undefined
        ? { parentTaskId: parentTaskId === 'root' ? null : parentTaskId }
        : {}),
      ...(mergedTagIds.length > 0 ? { taskTags: { some: { tagId: { in: mergedTagIds } } } } : {}),
      ...(trimmedQ
        ? {
            OR: [
              { code: { contains: trimmedQ, mode: 'insensitive' } },
              { title: { contains: trimmedQ, mode: 'insensitive' } },
              { what: { contains: trimmedQ, mode: 'insensitive' } },
              { assigneeName: { contains: trimmedQ, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const client = this.client(viewer);
    const [rows, total] = await Promise.all([
      client.task.findMany({
        where,
        include: TASK_ENRICH_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      client.task.count({ where }),
    ]);

    return {
      items: rows.map((row) => serializeEnrichedTask(row)),
      total,
      page,
      pageSize,
    };
  }

  async createTask(viewer: ScopeViewer, raw: unknown) {
    const parsed = CreateTaskSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid task payload', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    const body = parsed.data;
    const candidateUserId = body.assigneeId ?? body.who;
    if (!body.parentTaskId) {
      if (viewer.role === 'EMPLOYEE') {
        throw error(
          'FORBIDDEN',
          'Ngoại trừ Giám đốc, nhân viên không có quyền tự tạo công việc cho bản thân',
          HttpStatus.FORBIDDEN,
        );
      }
      if (viewer.role === 'MANAGER' && (!candidateUserId || candidateUserId === viewer.id)) {
        throw error(
          'FORBIDDEN',
          'Ngoại trừ Giám đốc, quản lý không thể tự tạo công việc cho bản thân',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const matchedAssignee = candidateUserId
      ? await this.client(viewer).user.findUnique({
          where: { id: candidateUserId },
          select: { id: true, name: true, email: true, departmentId: true },
        })
      : null;
    if (!body.parentTaskId && viewer.role === 'MANAGER' && matchedAssignee?.id === viewer.id) {
      throw error(
        'FORBIDDEN',
        'Ngoại trừ Giám đốc, quản lý không thể tự tạo công việc cho bản thân',
        HttpStatus.FORBIDDEN,
      );
    }

    assertIsoDate(body.dueDate);
    assertIsoDate(body.recurrenceEndDate);
    await this.assertValidParentTask(viewer, null, body.parentTaskId);
    const ownerId = viewer.id;
    const departmentId =
      body.departmentId !== undefined
        ? body.departmentId
        : (matchedAssignee?.departmentId ??
            (viewer.managedDepartmentIds[0] ?? viewer.departmentId ?? null));

    if (
      viewer.role === 'MANAGER' &&
      departmentId &&
      !viewer.managedDepartmentIds.includes(departmentId)
    ) {
      throw error('FORBIDDEN', 'Cannot assign task outside managed departments', HttpStatus.FORBIDDEN);
    }
    if (viewer.role === 'EMPLOYEE' && departmentId && departmentId !== viewer.departmentId) {
      throw error('FORBIDDEN', 'Cannot assign task outside your department', HttpStatus.FORBIDDEN);
    }
    let resolvedProjectId = body.projectId ?? null;
    if (body.workPackageId) {
      const workPackage = await this.client(viewer).workPackage.findUnique({
        where: { id: body.workPackageId },
        select: { id: true, managerId: true, projectId: true },
      });
      if (!workPackage) throw error('NOT_FOUND', 'Work package not found', HttpStatus.NOT_FOUND);
      if (viewer.role === 'MANAGER' && workPackage.managerId !== viewer.id) {
        throw error('FORBIDDEN', 'Only the package manager may assign package tasks', HttpStatus.FORBIDDEN);
      }
      if (viewer.role === 'EMPLOYEE') {
        throw error('FORBIDDEN', 'Employees cannot assign package tasks', HttpStatus.FORBIDDEN);
      }
      if (resolvedProjectId && workPackage.projectId !== resolvedProjectId) {
        throw error('INVALID_INPUT', 'Work package does not belong to selected project', HttpStatus.BAD_REQUEST);
      }
      resolvedProjectId = resolvedProjectId ?? workPackage.projectId;
    }
    if (!resolvedProjectId) {
      throw error('PROJECT_REQUIRED', 'Công việc bắt buộc phải thuộc một dự án', HttpStatus.BAD_REQUEST);
    }
    const matchedProject = await this.client(viewer).project.findUnique({
      where: { id: resolvedProjectId },
      select: { id: true },
    });
    if (!matchedProject) {
      throw error('NOT_FOUND', 'Project not found', HttpStatus.NOT_FOUND);
    }
    if (body.assignmentMode === 'PACKAGE_TO_MANAGER' && viewer.role !== 'DIRECTOR') {
      throw error('FORBIDDEN', 'Only DIRECTOR may assign work packages', HttpStatus.FORBIDDEN);
    }
    if (!isAllowed('task', viewer, { ownerId, departmentId })) {
      throw error('FORBIDDEN', 'Insufficient permission to create task in scope', HttpStatus.FORBIDDEN);
    }

    const code = await this.prisma.nextTaskCode();
    const uniqueTagIds = body.tagIds ? Array.from(new Set(body.tagIds)) : [];
    try {
      const createdRow = await this.client(viewer).task.create({
        data: {
          code,
          title: body.title?.trim() || body.what,
          what: body.what,
          who: body.who,
          when: body.when,
          where: body.where,
          status: body.status ?? 'Cần làm',
          priority: body.priority ?? 'NORMAL',
          flow: body.flow ?? null,
          dueDate: body.dueDate?.trim() || body.when,
          assigneeId: body.assigneeId ?? matchedAssignee?.id ?? null,
          assigneeName: body.assigneeName?.trim() || matchedAssignee?.name || body.who,
          ownerId,
          departmentId,
          tenantId: null,
          projectId: resolvedProjectId,
          workPackageId: body.workPackageId ?? null,
          assignmentMode: body.assignmentMode ?? 'TASK_TO_EMPLOYEE',
          progress: body.progress ?? 0,
          parentTaskId: body.parentTaskId ?? null,
          recurrenceRule: body.recurrenceRule ?? null,
          recurrenceEndDate: body.recurrenceEndDate ?? null,
          ...(uniqueTagIds.length > 0
            ? {
                taskTags: {
                  create: uniqueTagIds.map((tagId) => ({ tagId })),
                },
              }
            : {}),
        },
        include: TASK_ENRICH_INCLUDE,
      });
      const task = serializeEnrichedTask(createdRow);
      if (matchedAssignee && matchedAssignee.id !== viewer.id) {
        await this.prisma.notification.create({
          data: {
            channel: 'SOCKET',
            recipient: matchedAssignee.email,
            recipientId: matchedAssignee.id,
            payload: { type: 'TASK_ASSIGNED', taskId: task.id, taskCode: task.code },
            status: 'PENDING',
            tenantId: null,
          },
        });
      }
      if (body.assignmentMode === 'TASK_TO_EMPLOYEE' && matchedAssignee?.departmentId) {
        const manager = await this.client(viewer).user.findFirst({
          where: { departmentId: matchedAssignee.departmentId, role: 'MANAGER' },
          select: { id: true },
        });
        if (manager && manager.id !== matchedAssignee.id && manager.id !== viewer.id) {
          await this.prisma.notification.create({
            data: {
              channel: 'SOCKET',
              recipient: manager.id,
              recipientId: manager.id,
              payload: { type: 'DIRECT_TASK_ASSIGNED', taskId: task.id, taskCode: task.code },
              status: 'PENDING',
              tenantId: null,
            },
          });
        }
      }
      await this.recordAudit({
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'Task',
        entityId: task.id,
        newData: {
          code: task.code,
          title: task.title,
          status: task.status,
          priority: task.priority,
          ownerId: task.ownerId,
          departmentId: task.departmentId,
        },
      });
      return { ok: true as const, task };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
        throw error('BAD_REQUEST', 'Unknown departmentId or ownerId', HttpStatus.BAD_REQUEST);
      }
      throw err;
    }
  }

  async updateTask(viewer: ScopeViewer, id: string, raw: unknown) {
    const parsed = UpdateTaskSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid task update payload', details: parsed.error.issues },
        HttpStatus.BAD_REQUEST,
      );
    }
    const body = parsed.data;
    assertIsoDate(body.dueDate);
    assertIsoDate(body.recurrenceEndDate);
    const existing = await this.client(viewer).task.findUnique({ where: { id } });
    if (!existing) {
      if (viewer.role === 'DIRECTOR') {
        throw error('NOT_FOUND', 'Task not found', HttpStatus.NOT_FOUND);
      }
      throw error('FORBIDDEN', 'Insufficient permission', HttpStatus.FORBIDDEN);
    }
    if (body.parentTaskId !== undefined) {
      await this.assertValidParentTask(viewer, id, body.parentTaskId);
    }

    const nextDepartmentId = body.departmentId !== undefined ? body.departmentId : existing.departmentId;
    const nextAssigneeId = body.assigneeId !== undefined ? body.assigneeId : existing.assigneeId;
    const nextAssignee = nextAssigneeId
      ? await this.client(viewer).user.findUnique({
          where: { id: nextAssigneeId },
          select: { id: true, name: true, departmentId: true },
        })
      : null;
    if (nextAssigneeId && !nextAssignee) {
      throw error('BAD_REQUEST', 'Unknown assignee', HttpStatus.BAD_REQUEST);
    }
    if (viewer.role === 'EMPLOYEE' && body.assigneeId !== undefined && body.assigneeId !== existing.assigneeId) {
      throw error('FORBIDDEN', 'Employees cannot reassign tasks', HttpStatus.FORBIDDEN);
    }
    if (viewer.role === 'MANAGER' && nextAssignee?.departmentId && !viewer.managedDepartmentIds.includes(nextAssignee.departmentId)) {
      throw error('FORBIDDEN', 'Cannot assign task outside managed departments', HttpStatus.FORBIDDEN);
    }
    if (existing.flow === 'DIRECT' && viewer.role === 'MANAGER') {
      throw error('FLOW2_MONITOR_ONLY', 'Direct-flow tasks are monitor-only for managers', HttpStatus.FORBIDDEN);
    }
    if (body.flow !== undefined && body.flow !== existing.flow && viewer.role !== 'DIRECTOR') {
      throw error('FORBIDDEN', 'Only DIRECTOR may change task flow', HttpStatus.FORBIDDEN);
    }
    if (body.status !== undefined && !canAdvanceTaskStatus(existing.status, body.status)) {
      throw error('INVALID_TRANSITION', 'Task status transition is not allowed', HttpStatus.CONFLICT);
    }
    if (
      viewer.role === 'MANAGER' &&
      nextDepartmentId &&
      !viewer.managedDepartmentIds.includes(nextDepartmentId)
    ) {
      throw error('FORBIDDEN', 'Cannot move task outside managed departments', HttpStatus.FORBIDDEN);
    }
    if (viewer.role === 'EMPLOYEE' && nextDepartmentId !== existing.departmentId) {
      throw error('FORBIDDEN', 'Employees cannot reassign task departments', HttpStatus.FORBIDDEN);
    }
    if (body.projectId === null) {
      throw error('PROJECT_REQUIRED', 'Công việc bắt buộc phải thuộc một dự án', HttpStatus.BAD_REQUEST);
    }
    if (body.projectId !== undefined) {
      const matchedProject = await this.client(viewer).project.findUnique({
        where: { id: body.projectId },
        select: { id: true },
      });
      if (!matchedProject) {
        throw error('NOT_FOUND', 'Project not found', HttpStatus.NOT_FOUND);
      }
    }
    if (
      body.progress !== undefined &&
      viewer.role === 'EMPLOYEE' &&
      nextAssigneeId !== viewer.id
    ) {
      throw error('FORBIDDEN', 'Employees may only update progress on their own tasks', HttpStatus.FORBIDDEN);
    }

    try {
      const uniqueTagIds = body.tagIds !== undefined ? Array.from(new Set(body.tagIds)) : undefined;
      if (uniqueTagIds && uniqueTagIds.length > 0) {
        const foundTags = await this.client(viewer).tag.count({
          where: { id: { in: uniqueTagIds } },
        });
        if (foundTags !== uniqueTagIds.length) {
          throw error('BAD_REQUEST', 'One or more tagIds do not exist', HttpStatus.BAD_REQUEST);
        }
      }
      const initialRow = await this.prisma.runAsUser(viewer, async (tx) => {
        const claimed = await tx.task.updateMany({
          where: { id, version: body.version ?? existing.version },
          data: {
            ...(body.title !== undefined ? { title: body.title } : {}),
            ...(body.what !== undefined ? { what: body.what } : {}),
            ...(body.who !== undefined ? { who: body.who } : {}),
            ...(body.when !== undefined ? { when: body.when } : {}),
            ...(body.where !== undefined ? { where: body.where } : {}),
            ...(body.status !== undefined ? { status: body.status } : {}),
            ...(body.priority !== undefined ? { priority: body.priority } : {}),
            ...(body.flow !== undefined ? { flow: body.flow } : {}),
            ...(body.dueDate !== undefined ? { dueDate: body.dueDate } : {}),
            ...(body.assigneeId !== undefined ? { assigneeId: body.assigneeId } : {}),
            ...(body.assigneeName !== undefined ? { assigneeName: body.assigneeName } : (nextAssignee ? { assigneeName: nextAssignee.name } : {})),
            ...(body.departmentId !== undefined ? { departmentId: body.departmentId } : {}),
            ...(body.projectId !== undefined ? { projectId: body.projectId } : {}),
            ...(body.workPackageId !== undefined ? { workPackageId: body.workPackageId } : {}),
            ...(body.assignmentMode !== undefined ? { assignmentMode: body.assignmentMode } : {}),
            ...(body.progress !== undefined ? { progress: body.progress } : {}),
            ...(body.parentTaskId !== undefined ? { parentTaskId: body.parentTaskId } : {}),
            ...(body.recurrenceRule !== undefined ? { recurrenceRule: body.recurrenceRule } : {}),
            ...(body.recurrenceEndDate !== undefined ? { recurrenceEndDate: body.recurrenceEndDate } : {}),
            version: { increment: 1 },
          },
        });
        if (claimed.count === 0) {
          throw error('CONFLICT', 'Task was changed by another user', HttpStatus.CONFLICT);
        }
        if (uniqueTagIds !== undefined) {
          await tx.taskTag.deleteMany({ where: { taskId: id } });
          if (uniqueTagIds.length > 0) {
            await tx.taskTag.createMany({
              data: uniqueTagIds.map((tagId) => ({ taskId: id, tagId })),
              skipDuplicates: true,
            });
          }
        }
        return tx.task.findUniqueOrThrow({
          where: { id },
          include: TASK_ENRICH_INCLUDE,
        });
      });

      let spawnedNextTask: ReturnType<typeof serializeEnrichedTask> | null = null;
      let finalRow = initialRow;
      if (existing.status !== 'Hoàn thành' && initialRow.status === 'Hoàn thành') {
        spawnedNextTask = await this.maybeSpawnNextRecurringTask(viewer, initialRow);
        if (spawnedNextTask) {
          finalRow = await this.client(viewer).task.findUniqueOrThrow({
            where: { id },
            include: TASK_ENRICH_INCLUDE,
          });
        }
      }
      const task = serializeEnrichedTask(finalRow);
      await this.recordAudit({
        actorId: viewer.id,
        action: 'UPDATE',
        entity: 'Task',
        entityId: task.id,
        oldData: {
          status: existing.status,
          priority: existing.priority,
          departmentId: existing.departmentId,
          assigneeId: existing.assigneeId,
        },
        newData: {
          status: task.status,
          priority: task.priority,
          departmentId: task.departmentId,
          assigneeId: task.assigneeId,
        },
      });
      return { ok: true as const, task, spawnedNextTask };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
        throw error('BAD_REQUEST', 'Unknown departmentId', HttpStatus.BAD_REQUEST);
      }
      throw err;
    }
  }

  private crmRecord(row: PrismaCrmCustomer): CrmCustomerRecord {
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      email: row.email,
      industry: row.industry,
      segment: row.segment as CrmSegment,
      ownerInitials: row.ownerInitials,
      ownerName: row.ownerName,
      ownerTone: 'indigo',
      stage: row.stage as CrmStage,
      lastContact: row.lastContact,
      createdById: row.createdById,
    };
  }

  async listCrmCustomers(viewer: ScopeViewer, query?: { q?: string; segment?: string; stage?: string }) {
    const q = typeof query?.q === 'string' ? query.q.trim().toLowerCase() : '';
    const segment = query?.segment === 'enterprise' || query?.segment === 'individual' ? query.segment : null;
    const stage = typeof query?.stage === 'string' && VALID_CRM_STAGES.has(query.stage as CrmStage) ? query.stage : null;

    const where: Prisma.CrmCustomerWhereInput = {
      ...(segment ? { segment } : {}),
      ...(stage ? { stage } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { email: { contains: q, mode: 'insensitive' } },
              { industry: { contains: q, mode: 'insensitive' } },
              { ownerName: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const client = this.client(viewer);
    const [rows, total] = await Promise.all([
      client.crmCustomer.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
      client.crmCustomer.count({ where }),
    ]);
    return { items: rows.map((row) => this.crmRecord(row)), total };
  }

  async createCrmCustomer(viewer: ScopeViewer, raw: unknown) {
    const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const name = typeof payload.name === 'string' ? payload.name.trim() : '';
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw error('INVALID_INPUT', 'Valid customer name and email are required', HttpStatus.BAD_REQUEST);
    }
    const segment: CrmSegment = payload.segment === 'individual' ? 'individual' : 'enterprise';
    const stage: CrmStage =
      typeof payload.stage === 'string' && VALID_CRM_STAGES.has(payload.stage as CrmStage)
        ? (payload.stage as CrmStage)
        : 'Mới';
    const industry = typeof payload.industry === 'string' && payload.industry.trim() ? payload.industry.trim() : 'Dịch vụ';
    const ownerName = typeof payload.ownerName === 'string' && payload.ownerName.trim() ? payload.ownerName.trim() : 'Minh Khôi';
    const lastContact =
      typeof payload.lastContact === 'string' && payload.lastContact.trim()
        ? payload.lastContact.trim()
        : formatTodayVi();
    const requestedOwnerId = typeof payload.ownerId === 'string' ? payload.ownerId : viewer.id;
    if (viewer.role === 'EMPLOYEE' && requestedOwnerId !== viewer.id) {
      throw error('FORBIDDEN', 'Employees may only own their customers', HttpStatus.FORBIDDEN);
    }
    const owner = await this.client(viewer).user.findUnique({
      where: { id: requestedOwnerId },
      select: { id: true, name: true, departmentId: true },
    });
    if (!owner) throw error('FORBIDDEN', 'Customer owner is outside your scope', HttpStatus.FORBIDDEN);
    const departmentId = typeof payload.departmentId === 'string' ? payload.departmentId : owner.departmentId;
    if (viewer.role === 'MANAGER' && departmentId && !viewer.managedDepartmentIds.includes(departmentId)) {
      throw error('FORBIDDEN', 'Customer department is outside your scope', HttpStatus.FORBIDDEN);
    }
    const verifiedOwnerName = owner.name;
    const record: CrmCustomerRecord = {
      id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      code: crmInitials(name, 'KH'),
      name,
      email,
      industry,
      segment,
       ownerInitials: ownerInitials(verifiedOwnerName),
       ownerName: verifiedOwnerName,
      ownerTone: 'indigo',
      stage,
      lastContact,
       createdById: viewer.id,
       ownerId: requestedOwnerId,
       departmentId,
    };
    try {
      const created = await this.client(viewer).crmCustomer.create({
        data: {
          code: record.code,
          name: record.name,
          email: record.email,
          industry: record.industry,
          segment: record.segment,
          ownerInitials: record.ownerInitials,
          ownerName: record.ownerName,
          ownerId: record.ownerId ?? viewer.id,
          stage: record.stage,
          lastContact: record.lastContact,
          createdById: viewer.id,
          departmentId: record.departmentId,
          tenantId: null,
        },
      });
      await this.recordAudit({
        actorId: viewer.id,
        action: 'CREATE',
        entity: 'CrmCustomer',
        entityId: created.id,
        newData: { name: created.name, email: created.email, stage: created.stage },
      });
      return { ok: true as const, customer: this.crmRecord(created) };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw error('CONFLICT', 'Customer email already exists', HttpStatus.CONFLICT);
      }
      throw err;
    }
  }

  async updateCrmCustomer(viewer: ScopeViewer, id: string, raw: unknown) {
    const existing = await this.client(viewer).crmCustomer.findUnique({ where: { id } });
    if (!existing) {
      throw error('NOT_FOUND', 'Customer not found', HttpStatus.NOT_FOUND);
    }
    const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const nextEmail =
      typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : existing.email;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
      throw error('INVALID_INPUT', 'Invalid email address', HttpStatus.BAD_REQUEST);
    }
    const nextName =
      typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : existing.name;
    const nextOwnerId = typeof payload.ownerId === 'string' ? payload.ownerId : existing.ownerId;
    if (viewer.role === 'EMPLOYEE' && (nextOwnerId !== existing.ownerId || nextOwnerId !== viewer.id)) {
      throw error('FORBIDDEN', 'Employees cannot reassign customer ownership', HttpStatus.FORBIDDEN);
    }
    const owner = await this.client(viewer).user.findUnique({
      where: { id: nextOwnerId },
      select: { id: true, name: true, departmentId: true },
    });
    if (!owner) throw error('FORBIDDEN', 'Customer owner is outside your scope', HttpStatus.FORBIDDEN);
    const nextDepartmentId = typeof payload.departmentId === 'string' ? payload.departmentId : existing.departmentId;
    if (viewer.role === 'MANAGER' && nextDepartmentId && !viewer.managedDepartmentIds.includes(nextDepartmentId)) {
      throw error('FORBIDDEN', 'Customer department is outside your scope', HttpStatus.FORBIDDEN);
    }
    const nextOwner = owner.name;
    const nextStage: CrmStage =
      typeof payload.stage === 'string' && VALID_CRM_STAGES.has(payload.stage as CrmStage)
        ? (payload.stage as CrmStage)
        : (existing.stage as CrmStage);
    if (typeof payload.stage === 'string' && !VALID_CRM_STAGES.has(payload.stage as CrmStage)) {
      throw error('INVALID_INPUT', 'Invalid CRM stage', HttpStatus.BAD_REQUEST);
    }
    try {
      const updated = await this.client(viewer).crmCustomer.update({
        where: { id },
        data: {
          code: crmInitials(nextName, existing.code),
          name: nextName,
          email: nextEmail,
          industry: typeof payload.industry === 'string' && payload.industry.trim() ? payload.industry.trim() : existing.industry,
          segment: payload.segment === 'individual' || payload.segment === 'enterprise' ? payload.segment : existing.segment,
          ownerName: nextOwner,
          ownerInitials: ownerInitials(nextOwner),
          ownerId: nextOwnerId,
          departmentId: nextDepartmentId,
          stage: nextStage,
          lastContact: typeof payload.lastContact === 'string' && payload.lastContact.trim() ? payload.lastContact.trim() : formatTodayVi(),
        },
      });
      await this.recordAudit({
        actorId: viewer.id,
        action: 'UPDATE',
        entity: 'CrmCustomer',
        entityId: id,
        oldData: { stage: existing.stage, ownerName: existing.ownerName },
        newData: { stage: updated.stage, ownerName: updated.ownerName },
      });
      return { ok: true as const, customer: this.crmRecord(updated) };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw error('CONFLICT', 'Customer email already exists', HttpStatus.CONFLICT);
      }
      throw err;
    }
  }

  async deleteCrmCustomer(viewer: ScopeViewer, id: string) {
    const existing = await this.client(viewer).crmCustomer.findUnique({ where: { id } });
    if (!existing) {
      throw error('NOT_FOUND', 'Customer not found', HttpStatus.NOT_FOUND);
    }
    if (viewer.role === 'EMPLOYEE' && existing.createdById !== viewer.id && existing.ownerId !== viewer.id) {
      throw error('FORBIDDEN', 'Only the customer owner may delete this customer', HttpStatus.FORBIDDEN);
    }
    await this.client(viewer).crmCustomer.delete({ where: { id } });
    await this.recordAudit({
      actorId: viewer.id,
      action: 'DELETE',
      entity: 'CrmCustomer',
      entityId: id,
      oldData: { name: existing.name, email: existing.email },
    });
    return { ok: true as const, id };
  }

  private async crmOwner(viewer: ScopeViewer, requestedOwnerId: string | undefined) {
    const ownerId = requestedOwnerId ?? viewer.id;
    if (viewer.role === 'EMPLOYEE' && ownerId !== viewer.id) {
      throw error('FORBIDDEN', 'Employees may only own their CRM records', HttpStatus.FORBIDDEN);
    }
    const owner = await this.client(viewer).user.findUnique({
      where: { id: ownerId },
      select: { id: true, name: true },
    });
    if (!owner) throw error('FORBIDDEN', 'CRM owner is outside your scope', HttpStatus.FORBIDDEN);
    return owner;
  }

  private crmOpportunityRecord(
    row: Prisma.CrmDealGetPayload<{ include: { customer: true } }>,
  ): CrmOpportunityRecord {
    const fallbackCode = `CH-${row.id.slice(-6).toUpperCase()}`;
    return {
      id: row.id,
      code: row.code ?? fallbackCode,
      name: row.name,
      customerId: row.customerId,
      customerName: row.customer.name,
      amountVnd: Math.round(Number(row.amountCents) / 100),
      expectedCloseIso: formatCrmDate(row.closeDate),
      stage: row.stage as CrmOpportunityStage,
      probability: row.probability,
      ownerName: row.ownerName ?? 'Chưa phân công',
      ownerInitials: row.ownerInitials ?? ownerInitials(row.ownerName ?? 'Chưa phân công'),
      ownerTone: 'indigo',
      createdAtIso: row.createdAt.toISOString(),
      ...(row.closedAt ? { closedAtIso: row.closedAt.toISOString() } : {}),
      notes: row.notes,
    };
  }

  async listCrmOpportunities(
    viewer: ScopeViewer,
    query?: { q?: string; stage?: string; ownerId?: string; customerId?: string },
  ) {
    const q = typeof query?.q === 'string' ? query.q.trim() : '';
    const stage = VALID_CRM_OPPORTUNITY_STAGES.has(query?.stage as CrmOpportunityStage)
      ? query?.stage
      : undefined;
    const where: Prisma.CrmDealWhereInput = {
      ...(stage ? { stage } : {}),
      ...(query?.ownerId ? { ownerId: query.ownerId } : {}),
      ...(query?.customerId ? { customerId: query.customerId } : {}),
      ...(q
        ? {
            OR: [
              { code: { contains: q, mode: 'insensitive' } },
              { name: { contains: q, mode: 'insensitive' } },
              { ownerName: { contains: q, mode: 'insensitive' } },
              { customer: { name: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const rows = await this.client(viewer).crmDeal.findMany({
      where,
      include: { customer: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return { items: rows.map((row) => this.crmOpportunityRecord(row)), total: rows.length };
  }

  async createCrmOpportunity(viewer: ScopeViewer, raw: unknown) {
    const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const name = typeof payload.name === 'string' ? payload.name.trim() : '';
    const customerId = typeof payload.customerId === 'string' ? payload.customerId : '';
    const amountVnd = typeof payload.amountVnd === 'number' ? payload.amountVnd : Number(payload.amountVnd);
    const stage = payload.stage as CrmOpportunityStage;
    if (!name || !customerId || !Number.isFinite(amountVnd) || amountVnd < 0 || !VALID_CRM_OPPORTUNITY_STAGES.has(stage)) {
      throw error('INVALID_INPUT', 'Valid opportunity name, customer, amount and stage are required', HttpStatus.BAD_REQUEST);
    }
    const closeDate = parseOptionalCrmDate(payload.expectedCloseIso, 'expectedCloseIso') ?? null;
    const customer = await this.client(viewer).crmCustomer.findUnique({
      where: { id: customerId },
      include: { deals: false },
    });
    if (!customer) throw error('NOT_FOUND', 'Customer not found', HttpStatus.NOT_FOUND);
    const owner = await this.crmOwner(viewer, typeof payload.ownerId === 'string' ? payload.ownerId : undefined);
    const id = `deal-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const created = await this.client(viewer).crmDeal.create({
      data: {
        id,
        code: typeof payload.code === 'string' && payload.code.trim() ? payload.code.trim() : `CH-${Date.now().toString().slice(-6)}`,
        customerId,
        name,
        amountCents: BigInt(Math.round(amountVnd * 100)),
        currency: 'VND',
        probability: typeof payload.probability === 'number' ? Math.max(0, Math.min(100, Math.round(payload.probability))) : CRM_STAGE_PROBABILITY[stage],
        stage,
        closeDate,
        closedAt: stage === 'Chốt thành công' || stage === 'Thất bại' ? new Date() : null,
        ownerId: owner.id,
        ownerName: owner.name,
        ownerInitials: ownerInitials(owner.name),
        notes: typeof payload.notes === 'string' ? payload.notes.trim() : '',
        tenantId: null,
      },
      include: { customer: true },
    });
    await this.recordAudit({ actorId: viewer.id, action: 'CREATE', entity: 'CrmDeal', entityId: created.id, newData: { name, customerId, stage } });
    return { ok: true as const, opportunity: this.crmOpportunityRecord(created) };
  }

  async updateCrmOpportunity(viewer: ScopeViewer, id: string, raw: unknown) {
    const existing = await this.client(viewer).crmDeal.findUnique({ where: { id }, include: { customer: true } });
    if (!existing) throw error('NOT_FOUND', 'Opportunity not found', HttpStatus.NOT_FOUND);
    const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const nextStage = payload.stage === undefined ? existing.stage as CrmOpportunityStage : payload.stage as CrmOpportunityStage;
    if (!VALID_CRM_OPPORTUNITY_STAGES.has(nextStage)) {
      throw error('INVALID_INPUT', 'Invalid opportunity stage', HttpStatus.BAD_REQUEST);
    }
    const nextAmountVnd = payload.amountVnd === undefined ? Math.round(Number(existing.amountCents) / 100) : Number(payload.amountVnd);
    if (!Number.isFinite(nextAmountVnd) || nextAmountVnd < 0) {
      throw error('INVALID_INPUT', 'Invalid opportunity amount', HttpStatus.BAD_REQUEST);
    }
    const owner = await this.crmOwner(viewer, typeof payload.ownerId === 'string' ? payload.ownerId : existing.ownerId ?? undefined);
    const closeDate = payload.expectedCloseIso === undefined
      ? existing.closeDate
      : parseOptionalCrmDate(payload.expectedCloseIso, 'expectedCloseIso') ?? null;
    const updated = await this.client(viewer).crmDeal.update({
      where: { id },
      data: {
        ...(typeof payload.name === 'string' && payload.name.trim() ? { name: payload.name.trim() } : {}),
        amountCents: BigInt(Math.round(nextAmountVnd * 100)),
        probability: typeof payload.probability === 'number' ? Math.max(0, Math.min(100, Math.round(payload.probability))) : (nextStage !== existing.stage ? CRM_STAGE_PROBABILITY[nextStage] : existing.probability),
        stage: nextStage,
        closeDate,
        closedAt: nextStage === 'Chốt thành công' || nextStage === 'Thất bại' ? (existing.closedAt ?? new Date()) : null,
        ownerId: owner.id,
        ownerName: owner.name,
        ownerInitials: ownerInitials(owner.name),
        ...(typeof payload.notes === 'string' ? { notes: payload.notes.trim() } : {}),
      },
      include: { customer: true },
    });
    await this.recordAudit({ actorId: viewer.id, action: 'UPDATE', entity: 'CrmDeal', entityId: id, oldData: { stage: existing.stage }, newData: { stage: updated.stage } });
    return { ok: true as const, opportunity: this.crmOpportunityRecord(updated) };
  }

  async deleteCrmOpportunity(viewer: ScopeViewer, id: string) {
    const existing = await this.client(viewer).crmDeal.findUnique({ where: { id }, include: { customer: true } });
    if (!existing) throw error('NOT_FOUND', 'Opportunity not found', HttpStatus.NOT_FOUND);
    await this.client(viewer).crmDeal.delete({ where: { id } });
    await this.recordAudit({ actorId: viewer.id, action: 'DELETE', entity: 'CrmDeal', entityId: id, oldData: { name: existing.name } });
    return { ok: true as const, id };
  }

  private crmContactRecord(
    row: Prisma.CrmContactGetPayload<{ include: { customer: true } }>,
  ): CrmContactRecord {
    return {
      id: row.id,
      fullName: row.fullName,
      jobTitle: row.jobTitle,
      customerId: row.customerId,
      customerName: row.customer.name,
      phone: row.phone,
      email: row.email,
      contactRole: row.contactRole as CrmContactRole,
      channel: row.channel as CrmContactChannel,
      lastInteractionIso: row.lastInteraction.toISOString().slice(0, 10),
      ownerName: row.ownerName,
      ownerInitials: row.ownerInitials,
      ownerTone: 'indigo',
      interactions: readJsonArray<CrmContactInteractionRecord>(row.interactions),
    };
  }

  async listCrmContacts(
    viewer: ScopeViewer,
    query?: { q?: string; customerId?: string; contactRole?: string; channel?: string },
  ) {
    const q = typeof query?.q === 'string' ? query.q.trim() : '';
    const where: Prisma.CrmContactWhereInput = {
      ...(query?.customerId ? { customerId: query.customerId } : {}),
      ...(VALID_CRM_CONTACT_ROLES.has(query?.contactRole as CrmContactRole) ? { contactRole: query?.contactRole } : {}),
      ...(VALID_CRM_CONTACT_CHANNELS.has(query?.channel as CrmContactChannel) ? { channel: query?.channel } : {}),
      ...(q
        ? {
            OR: [
              { fullName: { contains: q, mode: 'insensitive' } },
              { jobTitle: { contains: q, mode: 'insensitive' } },
              { phone: { contains: q, mode: 'insensitive' } },
              { email: { contains: q, mode: 'insensitive' } },
              { ownerName: { contains: q, mode: 'insensitive' } },
              { customer: { name: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const rows = await this.client(viewer).crmContact.findMany({
      where,
      include: { customer: true },
      orderBy: [{ lastInteraction: 'desc' }, { id: 'desc' }],
    });
    return { items: rows.map((row) => this.crmContactRecord(row)), total: rows.length };
  }

  async createCrmContact(viewer: ScopeViewer, raw: unknown) {
    const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const fullName = typeof payload.fullName === 'string' ? payload.fullName.trim() : '';
    const jobTitle = typeof payload.jobTitle === 'string' ? payload.jobTitle.trim() : '';
    const customerId = typeof payload.customerId === 'string' ? payload.customerId : '';
    const phone = typeof payload.phone === 'string' ? payload.phone.trim() : '';
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    const contactRole = payload.contactRole as CrmContactRole;
    const channel = payload.channel as CrmContactChannel;
    if (!fullName || !jobTitle || !customerId || phone.replace(/\D/g, '').length < 8 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !VALID_CRM_CONTACT_ROLES.has(contactRole) || !VALID_CRM_CONTACT_CHANNELS.has(channel)) {
      throw error('INVALID_INPUT', 'Valid contact details, customer, role and channel are required', HttpStatus.BAD_REQUEST);
    }
    const customer = await this.client(viewer).crmCustomer.findUnique({ where: { id: customerId } });
    if (!customer) throw error('NOT_FOUND', 'Customer not found', HttpStatus.NOT_FOUND);
    const owner = await this.crmOwner(viewer, typeof payload.ownerId === 'string' ? payload.ownerId : undefined);
    const dateIso = typeof payload.lastInteractionIso === 'string' ? payload.lastInteractionIso : todayIsoDate();
    assertIsoDate(dateIso);
    const note = typeof payload.initialNote === 'string' ? payload.initialNote.trim() : '';
    const interaction: CrmContactInteractionRecord = {
      id: `interaction-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      dateIso,
      channel,
      note,
      by: owner.name,
    };
    const created = await this.client(viewer).crmContact.create({
      data: {
        id: `contact-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        fullName,
        jobTitle,
        customerId,
        phone,
        email,
        contactRole,
        channel,
        lastInteraction: new Date(`${dateIso}T00:00:00.000Z`),
        ownerId: owner.id,
        ownerName: owner.name,
        ownerInitials: ownerInitials(owner.name),
        interactions: [interaction] as unknown as Prisma.InputJsonValue,
        createdById: viewer.id,
      },
      include: { customer: true },
    });
    await this.recordAudit({ actorId: viewer.id, action: 'CREATE', entity: 'CrmContact', entityId: created.id, newData: { fullName, customerId } });
    return { ok: true as const, contact: this.crmContactRecord(created) };
  }

  async updateCrmContact(viewer: ScopeViewer, id: string, raw: unknown) {
    const existing = await this.client(viewer).crmContact.findUnique({ where: { id }, include: { customer: true } });
    if (!existing) throw error('NOT_FOUND', 'Contact not found', HttpStatus.NOT_FOUND);
    const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const owner = await this.crmOwner(viewer, typeof payload.ownerId === 'string' ? payload.ownerId : existing.ownerId);
    const contactRole = payload.contactRole === undefined ? existing.contactRole as CrmContactRole : payload.contactRole as CrmContactRole;
    const channel = payload.channel === undefined ? existing.channel as CrmContactChannel : payload.channel as CrmContactChannel;
    if (!VALID_CRM_CONTACT_ROLES.has(contactRole) || !VALID_CRM_CONTACT_CHANNELS.has(channel)) {
      throw error('INVALID_INPUT', 'Invalid contact role or channel', HttpStatus.BAD_REQUEST);
    }
    const nextDate = payload.lastInteractionIso === undefined
      ? existing.lastInteraction
      : new Date(`${String(payload.lastInteractionIso)}T00:00:00.000Z`);
    if (payload.lastInteractionIso !== undefined) assertIsoDate(String(payload.lastInteractionIso));
    const updated = await this.client(viewer).crmContact.update({
      where: { id },
      data: {
        ...(typeof payload.fullName === 'string' && payload.fullName.trim() ? { fullName: payload.fullName.trim() } : {}),
        ...(typeof payload.jobTitle === 'string' && payload.jobTitle.trim() ? { jobTitle: payload.jobTitle.trim() } : {}),
        ...(typeof payload.phone === 'string' && payload.phone.trim() ? { phone: payload.phone.trim() } : {}),
        ...(typeof payload.email === 'string' && payload.email.trim() ? { email: payload.email.trim().toLowerCase() } : {}),
        contactRole,
        channel,
        lastInteraction: nextDate,
        ownerId: owner.id,
        ownerName: owner.name,
        ownerInitials: ownerInitials(owner.name),
      },
      include: { customer: true },
    });
    await this.recordAudit({ actorId: viewer.id, action: 'UPDATE', entity: 'CrmContact', entityId: id, newData: { contactRole, channel } });
    return { ok: true as const, contact: this.crmContactRecord(updated) };
  }

  async addCrmContactInteraction(viewer: ScopeViewer, id: string, raw: unknown) {
    const existing = await this.client(viewer).crmContact.findUnique({ where: { id }, include: { customer: true } });
    if (!existing) throw error('NOT_FOUND', 'Contact not found', HttpStatus.NOT_FOUND);
    const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const channel = payload.channel as CrmContactChannel;
    const note = typeof payload.note === 'string' ? payload.note.trim() : '';
    const dateIso = typeof payload.dateIso === 'string' ? payload.dateIso : todayIsoDate();
    if (!VALID_CRM_CONTACT_CHANNELS.has(channel) || !note) {
      throw error('INVALID_INPUT', 'Interaction channel and note are required', HttpStatus.BAD_REQUEST);
    }
    assertIsoDate(dateIso);
    const actor = await this.crmOwner(viewer, viewer.id);
    const interaction: CrmContactInteractionRecord = {
      id: `interaction-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      dateIso,
      channel,
      note,
      by: actor.name,
    };
    const updated = await this.client(viewer).crmContact.update({
      where: { id },
      data: {
        channel,
        lastInteraction: new Date(`${dateIso}T00:00:00.000Z`),
        interactions: [...readJsonArray<CrmContactInteractionRecord>(existing.interactions), interaction] as unknown as Prisma.InputJsonValue,
      },
      include: { customer: true },
    });
    await this.recordAudit({ actorId: viewer.id, action: 'UPDATE', entity: 'CrmContact', entityId: id, newData: { interaction: note } });
    return { ok: true as const, contact: this.crmContactRecord(updated) };
  }

  async deleteCrmContact(viewer: ScopeViewer, id: string) {
    const existing = await this.client(viewer).crmContact.findUnique({ where: { id }, include: { customer: true } });
    if (!existing) throw error('NOT_FOUND', 'Contact not found', HttpStatus.NOT_FOUND);
    await this.client(viewer).crmContact.delete({ where: { id } });
    await this.recordAudit({ actorId: viewer.id, action: 'DELETE', entity: 'CrmContact', entityId: id, oldData: { fullName: existing.fullName } });
    return { ok: true as const, id };
  }

  async crmSummary(viewer: ScopeViewer) {
    const deals = await this.client(viewer).crmDeal.findMany({
      select: { amountCents: true, probability: true, stage: true, currency: true },
    });
    const pipelineCents = deals
      .filter((deal) => !['WON', 'LOST', 'Đã thắng', 'Đã mất'].includes(deal.stage))
      .reduce((sum, deal) => sum + Math.round(Number(deal.amountCents) * Math.max(0, Math.min(100, deal.probability)) / 100), 0);
    const wonCents = deals
      .filter((deal) => ['WON', 'Đã thắng'].includes(deal.stage))
      .reduce((sum, deal) => sum + Number(deal.amountCents), 0);
    return {
      currency: deals[0]?.currency ?? 'VND',
      pipelineCents,
      wonCents,
      dealCount: deals.length,
    };
  }

  /** Aggregated QTask analytics computed from the real scoped Task rows. */
  async taskAnalytics(viewer: ScopeViewer) {
    const tasks = await this.client(viewer).task.findMany({
      select: { status: true, priority: true, dueDate: true, assigneeName: true, createdAt: true, updatedAt: true },
    });

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const now = new Date();
    const thisMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastMonthKey = `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, '0')}`;

    const byStatus: Record<string, number> = {
      'Cần làm': 0,
      'Đang làm': 0,
      'Chờ duyệt': 0,
      'Hoàn thành': 0,
    };
    const byPriority: Record<string, number> = { LOW: 0, NORMAL: 0, HIGH: 0, URGENT: 0 };
    const workload = new Map<string, { name: string; active: number; total: number }>();
    let completedThisMonth = 0;
    let completedLastMonth = 0;
    let overdueCount = 0;
    let total = 0;

    for (const task of tasks) {
      total += 1;
      byStatus[task.status] = (byStatus[task.status] ?? 0) + 1;
      byPriority[task.priority] = (byPriority[task.priority] ?? 0) + 1;

      if (isTaskOverdue(task.dueDate, task.status)) {
        overdueCount += 1;
      }

      const doneDate = task.status === 'Hoàn thành' ? new Date(task.updatedAt) : null;
      const doneKey = doneDate
        ? `${doneDate.getFullYear()}-${String(doneDate.getMonth() + 1).padStart(2, '0')}`
        : null;
      if (doneKey === thisMonthKey) completedThisMonth += 1;
      if (doneKey === lastMonthKey) completedLastMonth += 1;

      const assignee = task.assigneeName || 'Chưa phân công';
      const entry = workload.get(assignee) ?? { name: assignee, active: 0, total: 0 };
      entry.total += 1;
      if (task.status !== 'Hoàn thành') entry.active += 1;
      workload.set(assignee, entry);
    }

    const monthly: { month: string; tasks: number }[] = [];
    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const count = tasks.filter((t) => {
        if (t.status !== 'Hoàn thành') return false;
        const dt = new Date(t.updatedAt);
        return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}` === key;
      }).length;
      monthly.push({ month: `T${d.getMonth() + 1}`, tasks: count });
    }

    const completed = byStatus['Hoàn thành'] ?? 0;
    return {
      total,
      byStatus,
      byPriority,
      completionRate: total === 0 ? 0 : Math.round((completed / total) * 100),
      completedThisMonth,
      completedLastMonth,
      overdue: overdueCount,
      monthly,
      workload: Array.from(workload.values())
        .sort((a, b) => b.active - a.active || b.total - a.total)
        .slice(0, 5),
    };
  }
}
