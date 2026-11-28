import { HttpException, HttpStatus } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

export function taskError(code: string, message: string, status: HttpStatus): HttpException {
  return new HttpException({ code, message }, status);
}

export function todayIsoDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function assertIsoDate(value: string | undefined | null): void {
  if (value === undefined || value === null) return;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) {
    throw taskError('INVALID_INPUT', 'Invalid ISO date (expected YYYY-MM-DD)', HttpStatus.BAD_REQUEST);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (month < 1 || month > 12 || day < 1 || day > maxDay) {
    throw taskError('INVALID_INPUT', 'Invalid calendar date', HttpStatus.BAD_REQUEST);
  }
}

export function isTaskOverdue(dueDate: string | null | undefined, status: string): boolean {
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

export const VALID_WORKFLOW_STATUSES = new Set<string>([
  'Cần làm',
  'Đang làm',
  'Chờ duyệt',
  'Hoàn thành',
]);

export function canAdvanceTaskStatus(_current: string, next: string): boolean {
  return VALID_WORKFLOW_STATUSES.has(next);
}

export function computeNextRecurrenceIsoDate(dueDate: string, rule: string): string | null {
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

export const TASK_ENRICH_INCLUDE = {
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

export type EnrichedPrismaTask = Prisma.TaskGetPayload<{ include: typeof TASK_ENRICH_INCLUDE }>;

export function serializeEnrichedTask(row: EnrichedPrismaTask) {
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
