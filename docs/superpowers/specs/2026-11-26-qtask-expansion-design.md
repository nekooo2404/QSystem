# QTask Expansion Design Specification

**Date:** 2026-11-26
**Status:** Confirmed via `/grill-me`
**Modules Affected:** `@qsystem/contracts`, `apps/api` (Prisma + PostgreSQL RLS + NestJS `OrgModule`), `apps/web` (`QTask` views & adapters)

## 1. Product Goals & Confirmed Decisions

1. **4-Column Bidirectional Workflow & Kanban (`Bảng | Thẻ | Kanban`):**
   - Canonical task statuses: `'Cần làm' | 'Đang làm' | 'Chờ duyệt' | 'Hoàn thành'` (default on creation: `'Cần làm'` when unspecified by new UI, while preserving explicit `status` when passed by callers; bidirectional transitions allowed between any of the 4 workflow states under optimistic concurrency `version`).
   - `'Quá hạn'` is decoupled from stored workflow status into a computed deadline condition (`dueDate < todayIso && status !== 'Hoàn thành'`). Existing rows with `status = 'Quá hạn'` migrate to `'Đang làm'`. Query parameter `status=Quá hạn` or `overdue=true` remains supported as a computed filter so existing consumers stay unbroken.
   - Kanban mode is added alongside `Bảng` and `Thẻ` inside both `Tất cả công việc` (`QTaskWorkspace`) and `Công việc của tôi` (`MyTasksView`), with both pointer drag-and-drop and keyboard/menu column movement.

2. **Hybrid Checklist + Hierarchical Subtasks:**
   - **Checklist (`TaskChecklistItem`):** Lightweight ordered items (`title`, `isDone`, `position`, optional `convertedTaskId`) inside a task. Adding, toggling, or deleting checklist items automatically recalculates parent `Task.progress` (`Math.round((doneCount / totalCount) * 100)` when `totalCount > 0`). Cards/rows expose `{ checklistDone, checklistTotal }`.
   - **Subtasks (`Task.parentTaskId`):** Self-referential hierarchy on `Task` (`onDelete: SetNull`) for work requiring its own `assigneeId`, `dueDate`, and lifecycle. Includes a one-action endpoint `POST /org/tasks/:id/checklist/:itemId/convert` to promote a checklist item into a real child `Task` (stamping `convertedTaskId` and marking the checklist item done). Cycle/self-parenting is rejected (`400`/`409`).

3. **Task Dependencies (`Blocked-by` with Soft Guard & Cycle Prevention):**
   - `TaskDependency` links `taskId` (blocked task) -> `dependsOnTaskId` (prerequisite task).
   - Backend enforces strict DAG acyclicity (rejects self-dependency and any path `dependsOnTaskId ->* taskId` with `409 DEPENDENCY_CYCLE`), and requires visibility on both tasks.
   - Soft guard: API returns `blockedByCount` (count of prerequisites whose `status !== 'Hoàn thành'`) and `dependencies` summary, allowing UI to show `"Bị chặn (N)"` badges and a confirmation prompt before advancing to `'Chờ duyệt'` or `'Hoàn thành'`, without hard-blocking status updates at the API layer.

4. **Company-Wide Standardized Tags (`Tag` & `TaskTag`):**
   - Shared catalog (`name` unique case-insensitively across the organization, `color` token `'blue' | 'green' | 'amber' | 'red' | 'purple' | 'neutral'`).
   - Governance: Only `DIRECTOR` and `MANAGER` can create, update, or delete catalog tags (`POST /org/tags`, `PATCH /org/tags/:id`, `DELETE /org/tags/:id`). Any user with write access to a task in scope can attach/replace/detach tags on that task (`PUT /org/tasks/:id/tags`, or `tagIds` on create/update) and filter tasks by `tagIds` (`GET /org/tasks?tagId=...` / `tagIds=...`).

5. **Recurring Tasks (`Recurrence`):**
   - Supported rules on `Task`: `recurrenceRule` (`'DAILY' | 'WEEKLY' | 'MONTHLY' | null`), optional `recurrenceEndDate` (`YYYY-MM-DD`), `recurrenceSourceId`, and `nextSpawnedTaskId` (`@unique` idempotency link).
   - Trigger: When a task with an active `recurrenceRule` transitions into `'Hoàn thành'` AND `nextSpawnedTaskId` is `null` (and computed `nextDueDate <= recurrenceEndDate` when set), the backend atomically spawns the next `Task` (`CV-xxxx`, `status: 'Cần làm'`, `progress: 0`, shifted `dueDate`/`when`, copied `assigneeId`, `departmentId`, `projectId`, `workPackageId`, `priority`, `recurrenceRule`, `recurrenceEndDate`, `tagIds`, and cloned `TaskChecklistItem`s reset to `isDone: false`), linking `nextSpawnedTaskId` so re-completing a reopened task never duplicates occurrences. Also exposes an idempotent `POST /org/tasks/recurring/run-due` maintenance hook for scheduled cadence runs.

## 2. Phased Delivery Roadmap

- **Phase 1 (This Plan):** PostgreSQL schema & forward-only migration + RLS policies & `qsystem_app` grants + `PrismaService` scoping + `@qsystem/contracts` Zod schemas + NestJS `OrgController` / `OrgService` endpoints + comprehensive Vitest API/RLS test suite.
- **Phase 2:** Frontend `tasks.adapter.ts`, 4-column Kanban board (drag-and-drop + keyboard actions), Checklist UI, and Subtask tree/drawer integration in Astryx + StyleX.
- **Phase 3:** Frontend Soft-Guard Dependency picker & confirmation flow, Company Tag selector & `DIRECTOR`/`MANAGER` Tag Management dialog, Recurrence controls, and Playwright E2E coverage.
