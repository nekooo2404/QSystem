import { Prisma } from '@prisma/client';

// Scope descriptor attached to the ambient request context.
// DIRECTOR implies company scope; MANAGER sees managed departments;
// HR sees company HR directory/attendance/leave; other specialist roles
// default to SELF scope on personal tables and specialist scope in their module.
export type ScopeRole =
  | 'DIRECTOR'
  | 'MANAGER'
  | 'EMPLOYEE'
  | 'HR'
  | 'ACCOUNTANT'
  | 'WAREHOUSE'
  | 'BUYER'
  | 'ASSET_MANAGER'
  | 'MARKETER';

export interface ScopeViewer {
  id: string;
  role: ScopeRole;
  managedDepartmentIds: string[];
  departmentId?: string | null;
  tenantId?: string | null;
}

export const SCOPED_ACCESS_DENIED =
  'qsystem: scoped access denied (RLS)';

type ModelName =
  | 'user'
  | 'department'
  | 'approvalDelegation'
  | 'auditLog'
  | 'notification'
  | 'file'
  | 'task'
  | 'crmCustomer'
  | 'crmDeal'
  | 'crmContact'
  | 'project'
  | 'workPackage'
  | 'taskComment'
  | 'taskHistory'
  | 'taskAttachment'
  | 'taskChecklistItem'
  | 'taskDependency'
  | 'tag'
  | 'taskTag'
  | 'leaveRequest'
  | 'calendarEvent'
  | 'attendanceRecord';

type Where = Record<string, unknown>;
type Row = Record<string, unknown>;

function andWhere(
  existing: Where | undefined,
  scope: Where | undefined,
): Where | undefined {
  if (!scope) return existing;
  if (!existing || Object.keys(existing).length === 0) return scope;
  return { AND: [existing, scope] };
}

/**
 * Read/write scope filter per model, mirroring the SQL RLS policies in
 * prisma/migrations/02_shell_rls/migration.sql:
 * - SELF: owner/actor/recipient row belongs to the viewer
 * - DEPARTMENT: row sits in a department the viewer manages
 * - COMPANY: DIRECTOR bypass (no filter)
 * `users`/`departments` stay readable without context (login org lookup);
 * every other table denies by default when no viewer applies.
 */
export function scopeFor(model: ModelName, viewer: ScopeViewer): Where | undefined {
  // R22: a notification is a private recipient message — SELF-only for every
  // role. Handled BEFORE the DIRECTOR company-bypass early-return below, which
  // would otherwise leak all users' notifications to a DIRECTOR.
  if (model === 'notification') {
    return { recipientId: viewer.id };
  }
  if (viewer.role === 'DIRECTOR') return undefined;
  const managed = { in: viewer.managedDepartmentIds };

  switch (model) {
    case 'file':
      // A MANAGER owns files they uploaded even when they have no department
      // (seed managers are department-less), so owner always applies. This
      // mirrors the RLS policy and the Meili scope filter.
      return viewer.role === 'MANAGER'
        ? { OR: [{ ownerId: viewer.id }, { departmentId: managed }] }
        : { ownerId: viewer.id };
    case 'task':
      return viewer.role === 'MANAGER'
        ? { OR: [{ ownerId: viewer.id }, { assigneeId: viewer.id }, { departmentId: managed }] }
        : { OR: [{ ownerId: viewer.id }, { assigneeId: viewer.id }] };
    case 'crmCustomer':
      return viewer.role === 'MANAGER'
        ? { OR: [{ ownerId: viewer.id }, { departmentId: managed }] }
        : { OR: [{ ownerId: viewer.id }, { createdById: viewer.id }] };
    case 'crmDeal':
      return viewer.role === 'MANAGER'
        ? { customer: { OR: [{ ownerId: viewer.id }, { departmentId: managed }] } }
        : { customer: { OR: [{ ownerId: viewer.id }, { createdById: viewer.id }] } };
    case 'crmContact':
      return viewer.role === 'MANAGER'
        ? { customer: { OR: [{ ownerId: viewer.id }, { departmentId: managed }] } }
        : { customer: { OR: [{ ownerId: viewer.id }, { createdById: viewer.id }] } };
    case 'project':
      // All authenticated roles may read company projects to assign tasks and
      // view project metadata; project mutations remain DIRECTOR/owner scoped.
      return {};
    case 'workPackage':
      return viewer.role === 'MANAGER'
        ? { OR: [{ assignedById: viewer.id }, { managerId: viewer.id }] }
        : { managerId: viewer.id };
    case 'taskComment':
      return { task: viewer.role === 'MANAGER'
          ? { OR: [{ ownerId: viewer.id }, { assigneeId: viewer.id }, { departmentId: managed }] }
          : { OR: [{ ownerId: viewer.id }, { assigneeId: viewer.id }] } };
    case 'taskHistory':
      return { task: viewer.role === 'MANAGER'
          ? { OR: [{ ownerId: viewer.id }, { assigneeId: viewer.id }, { departmentId: managed }] }
          : { OR: [{ ownerId: viewer.id }, { assigneeId: viewer.id }] } };
    case 'taskAttachment':
    case 'taskChecklistItem':
    case 'taskTag':
      return { task: viewer.role === 'MANAGER'
          ? { OR: [{ ownerId: viewer.id }, { assigneeId: viewer.id }, { departmentId: managed }] }
          : { OR: [{ ownerId: viewer.id }, { assigneeId: viewer.id }] } };
    case 'taskDependency': {
      const taskScope = viewer.role === 'MANAGER'
        ? { OR: [{ ownerId: viewer.id }, { assigneeId: viewer.id }, { departmentId: managed }] }
        : { OR: [{ ownerId: viewer.id }, { assigneeId: viewer.id }] };
      return { AND: [{ task: taskScope }, { dependsOnTask: taskScope }] };
    }
    case 'tag':
      return undefined;
    case 'leaveRequest':
      if (viewer.role === 'HR') return undefined;
      return viewer.role === 'MANAGER'
          ? { OR: [{ userId: viewer.id }, { user: { departmentId: managed } }, { reviewerId: viewer.id }] }
          : { userId: viewer.id };
    case 'calendarEvent':
      return { ownerId: viewer.id };
    case 'attendanceRecord':
      if (viewer.role === 'HR') return undefined;
      return viewer.role === 'MANAGER'
        ? { OR: [{ userId: viewer.id }, { user: { departmentId: managed } }] }
        : { userId: viewer.id };
    case 'auditLog':
      return viewer.role === 'MANAGER'
        ? {
            OR: [
              { actorId: viewer.id },
              { actor: { departmentId: managed } },
            ],
          }
        : { actorId: viewer.id };
    case 'approvalDelegation':
      return { OR: [{ fromUserId: viewer.id }, { toUserId: viewer.id }] };
    case 'user':
      // EMPLOYEE is SELF-only, exactly like the RLS users_self policy and
      // CASL; the older department-wide clause let an employee read and write
      // a colleague's row at the app layer while SQL would have refused it.
      return viewer.role === 'MANAGER'
        ? { OR: [{ id: viewer.id }, { departmentId: managed }] }
        : { id: viewer.id };
    case 'department':
      return viewer.role === 'MANAGER'
        ? { id: managed }
        : viewer.departmentId
          ? { id: viewer.departmentId }
          : { id: '__none__' };
  }
}

/** Row-level check used after single-row reads/writes (findUnique/update/delete). */
export function isAllowed(model: ModelName, viewer: ScopeViewer, row: Row): boolean {
  // R22: same SELF-only ordering as scopeFor — notifications never fall into
  // the DIRECTOR company bypass.
  if (model === 'notification') {
    return row.recipientId === viewer.id;
  }
  if (viewer.role === 'DIRECTOR') return true;
  const managed = viewer.managedDepartmentIds;

  switch (model) {
    case 'file':
      return viewer.role === 'MANAGER'
        ? row.ownerId === viewer.id ||
          (typeof row.departmentId === 'string' && managed.includes(row.departmentId))
        : row.ownerId === viewer.id;
    case 'task':
      return viewer.role === 'MANAGER'
        ? row.ownerId === viewer.id || row.assigneeId === viewer.id ||
          (typeof row.departmentId === 'string' && managed.includes(row.departmentId))
        : row.ownerId === viewer.id || row.assigneeId === viewer.id;
    case 'crmCustomer':
      return viewer.role === 'MANAGER'
        ? row.ownerId === viewer.id || (typeof row.departmentId === 'string' && managed.includes(row.departmentId))
        : row.ownerId === viewer.id || row.createdById === viewer.id;
    case 'crmDeal': {
      const customer = row.customer as Row | undefined;
      return !!customer && isAllowed('crmCustomer', viewer, customer);
    }
    case 'crmContact': {
      const customer = row.customer as Row | undefined;
      return !!customer && isAllowed('crmCustomer', viewer, customer);
    }
    case 'project':
      return true;
    case 'workPackage':
      return row.managerId === viewer.id || row.assignedById === viewer.id;
    case 'taskComment':
    case 'taskHistory':
    case 'taskAttachment':
    case 'taskChecklistItem':
    case 'taskTag': {
      const task = row.task as Row | undefined;
      return !!task && isAllowed('task', viewer, task);
    }
    case 'taskDependency': {
      const task = row.task as Row | undefined;
      const dep = row.dependsOnTask as Row | undefined;
      return !!task && isAllowed('task', viewer, task) && !!dep && isAllowed('task', viewer, dep);
    }
    case 'tag':
      return true;
    case 'leaveRequest':
      return row.userId === viewer.id || row.reviewerId === viewer.id || viewer.role === 'MANAGER';
    case 'calendarEvent':
      return row.ownerId === viewer.id;
    case 'attendanceRecord':
      return row.userId === viewer.id || viewer.role === 'MANAGER';
    case 'auditLog': {
      if (row.actorId === viewer.id) return true;
      if (viewer.role !== 'MANAGER') return false;
      const actor = row.actor as Row | undefined;
      return (
        !!actor &&
        typeof actor.departmentId === 'string' &&
        managed.includes(actor.departmentId)
      );
    }
    case 'approvalDelegation':
      return row.fromUserId === viewer.id || row.toUserId === viewer.id;
    case 'user':
      if (row.id === viewer.id) return true;
      if (viewer.role !== 'MANAGER' || typeof row.departmentId !== 'string') return false;
      return managed.includes(row.departmentId);
    case 'department':
      return viewer.role === 'MANAGER'
        ? row.id !== undefined && managed.includes(row.id as string)
        : row.id === viewer.departmentId;
  }
}

interface QueryHookArgs {
  args: { where?: Where; data?: unknown } & Record<string, unknown>;
  query: (args: unknown) => Promise<unknown>;
}

function denyIfOutOfScope(model: ModelName, viewer: ScopeViewer, row: unknown): unknown {
  if (row && typeof row === 'object' && !isAllowed(model, viewer, row as Row)) {
    throw new Error(SCOPED_ACCESS_DENIED);
  }
  return row;
}

/**
 * Owner pinning for inserts: EMPLOYEE file uploads always belong to the
 * uploader — never spoofable. Shared by `create` and the no-pre-image
 * (insert) branch of `upsert` so both pin owner fields identically.
 */
function pinCreateOwner(model: ModelName, viewer: ScopeViewer, args: unknown): unknown {
  const a = args as { data?: unknown; create?: unknown } | undefined;
  if ((model === 'file' || model === 'task') && viewer.role !== 'DIRECTOR' && viewer.role !== 'MANAGER') {
    if (a?.data && typeof a.data === 'object' && !Array.isArray(a.data)) {
      return { ...(a as Record<string, unknown>), data: { ...(a.data as Where), ownerId: viewer.id } };
    }
    if (a?.create && typeof a.create === 'object' && !Array.isArray(a.create)) {
      return { ...(a as Record<string, unknown>), create: { ...(a.create as Where), ownerId: viewer.id } };
    }
  }
  return args;
}

/**
 * Prisma client extension enforcing scope on every ORM operation.
 * Raw queries ($queryRaw/$executeRaw) are NOT intercepted here — the scoped
 * client wrapper (PrismaService.forUser) refuses them outright so raw SQL can
 * never bypass scope; Postgres RLS policies remain as defense-in-depth for
 * direct SQL connections (see migrations/02_shell_rls).
 */
export function withScope(viewer: ScopeViewer) {
  const LIST_OPS = [
    'findMany',
    'findFirst',
    'findFirstOrThrow',
    'count',
    'aggregate',
    'groupBy',
  ];
  const SINGLE_READS = ['findUnique', 'findUniqueOrThrow'];
  const SINGLE_WRITES = ['update', 'delete', 'upsert'];
  const MODELS: ModelName[] = [
    'user',
    'department',
    'approvalDelegation',
    'auditLog',
    'notification',
    'file',
    'task',
    'crmCustomer',
    'crmDeal',
    'crmContact',
    'project',
    'workPackage',
    'taskComment',
    'taskHistory',
    'taskAttachment',
    'taskChecklistItem',
    'taskDependency',
    'tag',
    'taskTag',
    'leaveRequest',
    'calendarEvent',
    'attendanceRecord',
  ];

  interface ScopedReader {
  user: ReaderDelegate;
  department: ReaderDelegate;
  approvalDelegation: ReaderDelegate;
  auditLog: ReaderDelegate;
  notification: ReaderDelegate;
  file: ReaderDelegate;
  task: ReaderDelegate;
  crmCustomer: ReaderDelegate;
  crmDeal: ReaderDelegate;
  crmContact: ReaderDelegate;
  project: ReaderDelegate;
  workPackage: ReaderDelegate;
  taskComment: ReaderDelegate;
  taskHistory: ReaderDelegate;
  taskAttachment: ReaderDelegate;
  taskChecklistItem: ReaderDelegate;
  taskDependency: ReaderDelegate;
  tag: ReaderDelegate;
  taskTag: ReaderDelegate;
  leaveRequest: ReaderDelegate;
  calendarEvent: ReaderDelegate;
  attendanceRecord: ReaderDelegate;
}

interface ReaderDelegate {
  findUnique(args: unknown): Promise<Row | null>;
}

const hooksFor = (model: ModelName, reader: ScopedReader): Record<string, (hook: QueryHookArgs) => Promise<unknown>> => {
    const hooks: Record<string, (hook: QueryHookArgs) => Promise<unknown>> = {};

    for (const op of LIST_OPS) {
      hooks[op] = async ({ args, query }) =>
        query({ ...(args ?? {}), where: andWhere(args?.where, scopeFor(model, viewer)) });
    }
    // updateMany/deleteMany accept filter `where` — same treatment.
    for (const op of ['updateMany', 'deleteMany']) {
      hooks[op] = async ({ args, query }) =>
        query({ ...(args ?? {}), where: andWhere(args?.where, scopeFor(model, viewer)) });
    }
    for (const op of SINGLE_READS) {
      hooks[op] = async ({ args, query }) => {
        const row = await query(args);
        if (row && !isAllowed(model, viewer, row as Row)) {
          if (op.endsWith('OrThrow')) throw new Error(SCOPED_ACCESS_DENIED);
          return null;
        }
        return row;
      };
    }
    // update/delete/upsert take unique-only `where` (no AND possible) →
    // pre-check the current row BEFORE mutating. A hidden-or-missing row is
    // denied outright (no existence oracle; nothing applied out of scope).
    // upsert with no pre-image is an insert → the create branch below pins
    // owner fields exactly like `create` before running.
    // RLS WITH CHECK stays as the SQL backstop.
    for (const op of SINGLE_WRITES) {
      hooks[op] = async ({ args, query }) => {
        if (op === 'update' || op === 'delete') {
          const pre = await reader[model].findUnique({ where: (args as { where?: Where } | undefined)?.where });
          if (!pre || !isAllowed(model, viewer, pre)) {
            throw new Error(SCOPED_ACCESS_DENIED);
          }
          return denyIfOutOfScope(model, viewer, await query(args));
        }
        // op === 'upsert': pre-check BEFORE mutating. The upsert `where` is
        // always unique, so findUnique on it is the correct pre-image probe.
        if (op === 'upsert') {
          const upsertArgs = args as { where?: Where; create?: unknown; update?: unknown } | undefined;
          const pre = await reader[model].findUnique({ where: upsertArgs?.where });
          if (pre) {
            if (!isAllowed(model, viewer, pre)) {
              throw new Error(SCOPED_ACCESS_DENIED);
            }
            return denyIfOutOfScope(model, viewer, await query(args));
          }
          // No pre-image → insert path: pin owner exactly like `create`, then run.
          return query(pinCreateOwner(model, viewer, args));
        }
        return denyIfOutOfScope(model, viewer, await query(args));
      };
    }
    hooks.create = async ({ args, query }) => query(pinCreateOwner(model, viewer, args));
    return hooks;
  };

  return Prisma.defineExtension((client) =>
    client.$extends({
      query: {
        user: hooksFor('user', client as ScopedReader),
        department: hooksFor('department', client as ScopedReader),
        approvalDelegation: hooksFor('approvalDelegation', client as ScopedReader),
        auditLog: hooksFor('auditLog', client as ScopedReader),
        notification: hooksFor('notification', client as ScopedReader),
        file: hooksFor('file', client as ScopedReader),
        task: hooksFor('task', client as ScopedReader),
        crmCustomer: hooksFor('crmCustomer', client as ScopedReader),
        crmDeal: hooksFor('crmDeal', client as ScopedReader),
        crmContact: hooksFor('crmContact', client as ScopedReader),
        taskChecklistItem: hooksFor('taskChecklistItem', client as ScopedReader),
        taskDependency: hooksFor('taskDependency', client as ScopedReader),
        tag: hooksFor('tag', client as ScopedReader),
        taskTag: hooksFor('taskTag', client as ScopedReader),
      },
    }),
  );
}
