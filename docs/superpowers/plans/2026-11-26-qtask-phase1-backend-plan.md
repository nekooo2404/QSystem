# QTask Expansion — Phase 1 (Schema, RLS, Contracts & Core API) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the full PostgreSQL schema, RLS policies, `@qsystem/contracts` Zod schemas, `PrismaService` scoping, and NestJS `OrgModule` endpoints for QTask's 4-state bidirectional workflow, hybrid checklists + subtasks, DAG-checked dependencies, company-wide tags, and idempotent recurring tasks.

**Architecture:** Additive forward-only PostgreSQL migration (`20261126020000_qtask_phase1_expansion`) adds `Task` hierarchy/recurrence columns plus `task_checklist_items`, `task_dependencies`, `tags`, and `task_tags` tables with `SECURITY DEFINER` `can_access_task(TEXT)` RLS policies and `qsystem_app` grants. `PrismaService` and `prisma-scope.extension.ts` mirror SQL RLS in application scope, `@qsystem/contracts` defines shared Zod schemas, and `OrgService`/`OrgController` implement transactional endpoints with optimistic concurrency and audit logging.

**Tech Stack:** TypeScript, Zod (`@qsystem/contracts`), Prisma 5.22 + PostgreSQL 16 (RLS), NestJS 12 (`apps/api`), Vitest + Supertest.

**Spec:** `docs/superpowers/specs/2026-11-26-qtask-expansion-design.md`

## Global Constraints

- Canonical workflow statuses: `'Cần làm' | 'Đang làm' | 'Chờ duyệt' | 'Hoàn thành'`; legacy `'Quá hạn'` rows migrate to `'Đang làm'` and `?status=Quá hạn` / `?overdue=true` filter tasks dynamically (`dueDate < todayIso && status !== 'Hoàn thành'`).
- Preserve existing `SensorsInterceptor` 4W validation (`what`, `who`, `when`, `where` on `POST /org/tasks`) and `DIRECT`-flow manager block (`FLOW2_MONITOR_ONLY`).
- Every new PostgreSQL table must enable RLS and grant privileges to `qsystem_app` so restricted runtime connections work identically to owner connections.
- `EMPLOYEE` cannot create/update/delete company catalog tags (`403 FORBIDDEN`), cannot reassign tasks to others, and cannot access tasks outside `ownerId === viewer.id || assigneeId === viewer.id`.
- Keep `@qsystem/contracts`, `apps/api`, and `apps/web` `typecheck` (`tsc --noEmit`) green after Phase 1.

## Review Focus

1. **Reopening and re-completing a recurring task:** Completing a recurring task, moving it back to `'Đang làm'`, and completing it again must NOT spawn a second duplicate occurrence (`nextSpawnedTaskId` idempotency guard).
2. **Month-end date clamping on `MONTHLY` recurrence:** A task due on `2026-01-31` with `recurrenceRule = 'MONTHLY'` must advance cleanly to `2026-02-28` (not roll into `2026-03-03`).
3. **Multi-hop dependency cycle (`A -> B -> C -> A`) & parent cycle (`P1 -> P2 -> P1`):** Transitive cycles of length >= 2 (not just `A -> A` or `A <-> B`) must be rejected with `409 DEPENDENCY_CYCLE` / `409 HIERARCHY_CYCLE`.
4. **Scoped `SINGLE_WRITES` (`update`/`delete`) by `EMPLOYEE` and `MANAGER` on task child rows:** Updating or deleting `taskChecklistItem`, `taskDependency`, or `taskTag` via `PrismaService.forUser(viewer)` must load `{ task: true }` on pre-image checks rather than failing with false `SCOPED_ACCESS_DENIED`.
5. **Case-insensitive duplicate company tags:** Creating `"Khẩn cấp"` when `"khẩn cấp"` already exists must return `409 CONFLICT` cleanly instead of an unhandled Prisma `500`.

---

### Task 1: Contracts, Prisma Schema, RLS Migration & Scoped Prisma Delegates

**Files:**
- Modify: `qsystem-packages/packages/contracts/src/org.ts`
- Modify: `qsystem-packages/packages/contracts/test/contract.spec.ts`
- Modify: `qsystem-packages/apps/api/prisma/schema.prisma`
- Create: `qsystem-packages/apps/api/prisma/migrations/20261126020000_qtask_phase1_expansion/migration.sql`
- Modify: `qsystem-packages/apps/api/src/prisma/prisma-scope.extension.ts`
- Modify: `qsystem-packages/apps/api/src/prisma/prisma.service.ts`

**Interfaces:**
- Produces in `@qsystem/contracts`:
  - `TaskStatusSchema` (`'Cần làm' | 'Đang làm' | 'Chờ duyệt' | 'Hoàn thành'`), `TaskStatusFilterSchema` (+ `'Quá hạn'`)
  - `TaskRecurrenceRuleSchema` (`'DAILY' | 'WEEKLY' | 'MONTHLY'`), `TagColorSchema` (`'blue' | 'green' | 'amber' | 'red' | 'purple' | 'neutral'`)
  - Extended `CreateTaskSchema`, `UpdateTaskSchema`, `TaskQuerySchema`
  - `CreateChecklistItemSchema`, `UpdateChecklistItemSchema`, `ConvertChecklistItemSchema`, `AddTaskDependencySchema`, `CreateTagSchema`, `UpdateTagSchema`, `SetTaskTagsSchema`
- Produces in `PrismaService`: scoped delegates `taskChecklistItem`, `taskDependency`, `tag`, `taskTag` with SQL RLS parity.

- [ ] **Step 1: Add failing contract & scope unit tests** (`packages/contracts/test/contract.spec.ts` + new scope assertions).
- [ ] **Step 2: Run `@qsystem/contracts` test to confirm failure.**
- [ ] **Step 3: Implement Zod schemas in `packages/contracts/src/org.ts`, build `@qsystem/contracts`, update `schema.prisma`, write `migration.sql`, apply `db:migrate:deploy` + `db:generate`, and wire `prisma-scope.extension.ts` + `prisma.service.ts`.**
- [ ] **Step 4: Verify `@qsystem/contracts` test + typecheck and `apps/api` typecheck pass.**
- [ ] **Step 5: Commit Task 1.**

---

### Task 2: Bidirectional Workflow, Enriched Task Queries, Checklists & Subtasks API

**Files:**
- Modify: `qsystem-packages/apps/api/src/org/org.service.ts`
- Modify: `qsystem-packages/apps/api/src/org/org.controller.ts`
- Create: `qsystem-packages/apps/api/test/qtask-phase1.spec.ts`

**Interfaces:**
- Consumes: Task 1 schemas & Prisma models (`TaskChecklistItem`, `Task.parentTaskId`).
- Produces HTTP endpoints:
  - `GET /org/tasks` (enriched items with `checklistDone`, `checklistTotal`, `subtaskCount`, `subtaskDoneCount`, `blockedByCount`, `tags`, `isOverdue`, plus filters `overdue`, `blocked`, `tagId`, `parentTaskId`, `projectId`, `workPackageId`, and legacy `status=Quá hạn`)
  - `POST /org/tasks` & `PATCH /org/tasks/:id` (bidirectional status across all 4 states, `parentTaskId` cycle validation, optional `tagIds`, `recurrenceRule`, `recurrenceEndDate`)
  - `GET /org/tasks/:id/checklist`, `POST /org/tasks/:id/checklist`, `PATCH /org/tasks/:id/checklist/:itemId`, `DELETE /org/tasks/:id/checklist/:itemId` (auto-recalculates `Task.progress`)
  - `POST /org/tasks/:id/checklist/:itemId/convert` & `GET /org/tasks/:id/subtasks`

- [ ] **Step 1: Write failing Supertest integration tests in `apps/api/test/qtask-phase1.spec.ts` covering 4-state bidirectional transitions, `overdue` filter & legacy `status=Quá hạn`, checklist CRUD + auto-progress, subtask creation + cycle guard, and checklist-to-subtask conversion (including `EMPLOYEE` / `MANAGER` scope checks).**
- [ ] **Step 2: Run `vitest run test/qtask-phase1.spec.ts` to confirm failure.**
- [ ] **Step 3: Implement workflow, enriched task query, checklist, and subtask methods in `OrgService` and routes in `OrgController`.**
- [ ] **Step 4: Run `vitest run test/qtask-phase1.spec.ts` and verify green.**
- [ ] **Step 5: Commit Task 2.**

---

### Task 3: DAG Dependencies, Company Tags RBAC, & Idempotent Recurring Tasks API

**Files:**
- Modify: `qsystem-packages/apps/api/src/org/org.service.ts`
- Modify: `qsystem-packages/apps/api/src/org/org.controller.ts`
- Modify: `qsystem-packages/apps/api/test/qtask-phase1.spec.ts`

**Interfaces:**
- Consumes: Task 1 & Task 2 models/helpers.
- Produces HTTP endpoints:
  - `GET /org/tasks/:id/dependencies`, `POST /org/tasks/:id/dependencies`, `DELETE /org/tasks/:id/dependencies/:depTaskId`
  - `GET /org/tags`, `POST /org/tags`, `PATCH /org/tags/:id`, `DELETE /org/tags/:id`, `PUT /org/tasks/:id/tags`
  - Automatic recurring spawn in `PATCH /org/tasks/:id` (`{ ok: true, task, spawnedNextTask }`) + `POST /org/tasks/recurring/run-due`

- [ ] **Step 1: Append failing tests in `apps/api/test/qtask-phase1.spec.ts` for dependencies (`blockedByCount`, `blocked=true` filter, 3-node cycle `A -> B -> C -> A` -> `409 DEPENDENCY_CYCLE`), company tags (`EMPLOYEE` `403`, case-insensitive duplicate `409`, `PUT /org/tasks/:id/tags`, `tagId` filter), and recurring tasks (`DAILY`/`WEEKLY`/`MONTHLY` month-end `Jan 31 -> Feb 28`, checklist reset, tag copy, `recurrenceEndDate` stop, and reopen-recomplete idempotency).**
- [ ] **Step 2: Run `vitest run test/qtask-phase1.spec.ts` to confirm new tests fail.**
- [ ] **Step 3: Implement dependencies, company tags, and recurring task spawning in `OrgService` and `OrgController`.**
- [ ] **Step 4: Run full verification (`@qsystem/contracts`, `apps/api` tests + typecheck, `apps/web` typecheck) and verify green.**
- [ ] **Step 5: Commit Task 3.**
