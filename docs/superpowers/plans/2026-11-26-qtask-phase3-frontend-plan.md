# QTask Phase 3 Frontend Implementation Plan

- **Spec:** [2026-11-26-qtask-expansion-design.md](file:///d:/Projects/QSystem/docs/superpowers/specs/2026-11-26-qtask-expansion-design.md)
- **Status:** Complete (Merged to `main` at `19f9c7d`)

---

## 1. Scope & Goals

Deliver Phase 3 of the QTask expansion on top of Phase 1 (backend/Prisma/RLS) and Phase 2 (Kanban/checklists/subtasks):
1. **Dependencies Soft-Guard:**
   - Display `Bị chặn (N)` warning badges in table, card, Kanban, and detail drawer.
   - Prevent accidental completion of blocked tasks by intercepting transitions to `'Chờ duyệt'` or `'Hoàn thành'` with a `ConfirmDialog` (soft-guard).
   - Add prerequisite task picker (`TaskDependenciesSection.tsx`) with DAG cycle rejection (`409 DEPENDENCY_CYCLE`) and friendly Vietnamese toast notifications.
2. **Company Tags & RBAC:**
   - Add `TagManagementDialog.tsx` for full CRUD on company tag catalog (`name`, `color`), gated exclusively for `DIRECTOR` and `MANAGER` roles (hidden for `EMPLOYEE`).
   - Add tag selector toggle chips in `CreateTaskModal` and `TaskDetailDrawer` (`PUT /api/org/tasks/:id/tags`).
   - Add tag filter (`?tagId=`) and blocked state filter (`?blocked=true`) in `QTaskWorkspace`.
3. **Task Recurrence Controls:**
   - Add recurrence frequency selector (`NONE`, `DAILY`, `WEEKLY`, `MONTHLY`) and conditional recurrence end date picker (`dd/mm/yyyy`) with strict validation.
   - Display recurrence chips on Kanban cards and list rows.
4. **Testing & Verification:**
   - Adapter tests in `test/adapters.spec.ts` (16/16 pass).
   - Phase 3 component integration tests in `test/qtask-phase3.spec.tsx` (4/4 pass).
   - Full Playwright E2E coverage in `e2e/qtask-expansion.spec.ts` (2/2 pass).

---

## 2. Implemented Files

| File | Changes |
| --- | --- |
| `apps/web/src/lib/adapters/tasks.adapter.ts` | Extended with `listTaskDependencies`, `addTaskDependency`, `removeTaskDependency`, `listTags`, `createTag`, `updateTag`, `deleteTag`, `setTaskTags`, `updateTask`, tag/blocked query filters. |
| `apps/web/src/lib/errors/humanize.ts` | Vietnamese human-friendly translations for `DEPENDENCY_CYCLE`, `HIERARCHY_CYCLE`, `FLOW2_MONITOR_ONLY`. |
| `apps/web/src/components/qtask/TaskDependenciesSection.tsx` | Prerequisite task selector, edge list, removal, active blocker count, and live sync. |
| `apps/web/src/components/qtask/TagManagementDialog.tsx` | Astryx `Dialog`-based tag catalog manager with color presets and IME-safe submit. |
| `apps/web/src/components/qtask/TaskDetailContent.tsx` | Wired `TaskDependenciesSection`, tag toggle chips, recurrence rule form & `Bị chặn (N)` badge. |
| `apps/web/src/components/qtask/CreateTaskModal.tsx` | Added company tag chips, recurrence selector, and conditional end date with `focus-first-invalid`. |
| `apps/web/src/components/qtask/QTaskKanbanBoard.tsx` | Added `Bị chặn (N)` badge, recurrence chip, and company tag chips to cards. |
| `apps/web/src/components/qtask/QTaskWorkspace.tsx` | Wired soft-guard dialog, tag dialog, `canManageTags` RBAC check, tag & blocked filters. |
| `apps/web/src/components/qtask/MyTasksView.tsx` | Wired soft-guard dialog, tag badges, and recurrence chip in list/cards rows. |
| `apps/web/test/adapters.spec.ts` | Added unit tests for dependencies, tags, recurrence, and filters. |
| `apps/web/test/qtask-phase3.spec.tsx` | Added integration tests for soft-guard dialog, 409 cycle toast, tag RBAC, and recurrence form. |
| `apps/web/e2e/fixtures/mock-api.ts` | Added in-memory mock handlers for checklist, subtasks, dependencies, tags, and recurrence. |
| `apps/web/e2e/qtask-expansion.spec.ts` | Added Playwright E2E tests for Kanban, checklist, soft-guard confirm, tag management, and recurrence. |

---

## 3. Verification

- `corepack pnpm --filter web typecheck`: **0 errors**.
- `corepack pnpm --filter web test`: **51/51 pass** across all QTask and adapter test suites.
- `corepack pnpm --filter web build`: **Passed** (16/16 routes compiled).
- `playwright test e2e/qtask-expansion.spec.ts`: **2/2 pass** on Chromium.
- Merged to `main` via commit `19f9c7d`.
