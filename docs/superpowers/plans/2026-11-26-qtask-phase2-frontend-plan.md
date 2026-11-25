# QTask Phase 2 Frontend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the Phase 2 QTask frontend in `apps/web`: 4-state bidirectional workflow normalization + checklist/subtask adapter methods, an accessible 4-column Kanban board (`Bảng | Thẻ | Kanban`) in both `Tất cả công việc` and `Công việc của tôi`, interactive task checklists with automatic progress recalculation and one-click subtask promotion, and hierarchical subtask tree/drawer navigation.

**Architecture:** `tasks.adapter.ts` normalizes tasks onto the canonical 4-state workflow (`'Cần làm' | 'Đang làm' | 'Chờ duyệt' | 'Hoàn thành'`) with computed `isOverdue`, enriched checklist/subtask metadata, and typed REST calls to the Phase 1 `/api/org/tasks/*` endpoints (with `qtask.storage.ts` parity for sample/demo tasks). `QTaskKanbanBoard.tsx` implements handle-scoped pointer drag-and-drop (`setPointerCapture` + `elementFromPoint` column hit-testing + `Escape` cancel), keyboard grab–move–drop (`Space`/`Enter` + `ArrowLeft`/`ArrowRight`), `MoreMenu` column moves, horizontal swipe snap on narrow screens, and column CSS containment at rest. `TaskChecklistSection.tsx` and `TaskSubtasksSection.tsx` plug into `TaskDetailContent.tsx` and synchronize live task counts/progress back to `QTaskWorkspace` and `MyTasksView`.

**Tech Stack:** Next.js 15 (App Router, React 19), TypeScript, `@astryxdesign/core@0.7.17`, `@stylexjs/stylex`, `lucide-react`, `@qsystem/contracts`, Vitest + Testing Library (`jsdom`).

**Spec:** `docs/superpowers/specs/2026-11-26-qtask-expansion-design.md` (and `DESIGN.md`)

## Global Constraints

- **UI & Styling (`DESIGN.md`):** Use `@astryxdesign/core@0.7.17` subpath imports (`@astryxdesign/core/Card`, `Badge`, `Button`, `CheckboxInput`, `SegmentedControl`, `Selector`, `ProgressBar`, `MoreMenu`, etc.) and static module-level `stylex.create()` in `qtask.styles.ts`. Zero component `.css` files, zero legacy classes (`.qs-*`, `.qx-*`, `.qtk-*`), zero native `<select>` elements, and icons strictly from `lucide-react`.
- **Workflow & Overdue Semantics:** Canonical writable task statuses are `'Cần làm' | 'Đang làm' | 'Chờ duyệt' | 'Hoàn thành'`. `'Quá hạn'` is never written as a task status; it is computed dynamically (`status !== 'Hoàn thành' && dueDate < getLocalDateIso()`) and surfaced as `<Badge variant="error" label="Quá hạn" />`, while filter dropdowns (`TaskStatusFilter`) keep `'Quá hạn'` as a dynamic overdue filter option.
- **Vietnamese Copy Discipline:** 100% natural Vietnamese (`vi-VN`) labels, buttons, ARIA names, and error messages; never render raw enums or developer jargon (`4W`, `WHO`, `WHAT`, `WHEN`, `WHERE`, `Audit trail`, `Presign`, `DIRECTOR`, `MANAGER`, `EMPLOYEE`, `DAILY`).
- **Modern Web Guidance (`drag-and-drop`, `interactions-in-complex-layouts`, `natural-interactions`, `ime-safe-enter-submit`, `accessibility`, `forms`):**
  - Scope `touch-action: none`, `-webkit-user-select: none`, and `user-select: none` strictly to the Kanban card drag handle `<button type="button">` (`minWidth`/`minHeight` >= `28px`, `>= 44px` hit area on `@media (pointer: coarse)`), keeping card text selectable and vertical/horizontal scrolling unimpeded.
  - Track a single `pointerId` via `setPointerCapture`, cancel cleanly on `Escape`, provide keyboard grab–move–drop (`Space`/`Enter` to grab with `aria-pressed`, `ArrowLeft`/`ArrowRight` to pick target column, `Space`/`Enter` to drop, `Escape` to cancel) plus `MoreMenu` column actions, announce column moves/cancellations in a polite live region, and disable transitions under `@media (prefers-reduced-motion: reduce)`.
  - Apply `contentVisibility: 'auto'` + `containIntrinsicSize: 'auto 260px auto 480px'` on Kanban columns at rest, suspending containment while a drag is active so lifted card `translate3d` never clips across column boundaries; enable `overflowX: 'auto'` + `scrollSnapType: 'x mandatory'` on narrow viewports.
  - Guard custom `Enter` handlers on checklist and subtask inputs with `event.nativeEvent.isComposing || event.keyCode === 229`, always provide explicit `<Button type="submit">`, set `type="button"` on non-submit controls, and focus the first invalid field on validation errors.
- **Shell Environment:** Windows PowerShell 5.1 — chain commands with `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }` (never `&&`) and run workspace commands via `corepack pnpm --config.verify-deps-before-run=false`.

## Review Focus

1. **Legacy `'Quá hạn'` rows in fixtures/storage/API:** `normalizeTask` and view mappers coerce `status === 'Quá hạn'` to `status: 'Đang làm'` with `isOverdue: true`, while `?status=Quá hạn` filter continues matching all overdue non-completed tasks (tested in Tasks 1 & 2).
2. **In-flight write serialization & failed Kanban column moves:** Moving a task whose `id` is already in `pendingIds` is ignored, `task.version` is forwarded when defined, and rejected `updateTaskStatus` calls keep the card in its original column and show a Vietnamese error toast (tested in Task 2).
3. **Secondary pointer interference & `Escape` mid-drag cancellation:** Events from a `pointerId` other than the active drag pointer are ignored, and pressing `Escape` during pointer or keyboard grab cancels without calling `onMoveTask` and announces cancellation (tested in Task 2).
4. **Vietnamese IME composition (`isComposing` / `keyCode === 229`) & blank input validation:** Pressing `Enter` while composing Vietnamese text does not submit checklist or quick-subtask forms; submitting blank titles focuses the input without calling the adapter (tested in Task 3).
5. **Idempotent checklist-to-subtask promotion & parent–child drawer drill-down:** Checklist items with `convertedTaskId` render a `"Mở việc con"` navigation button instead of re-triggering conversion (`409`), and viewing a child task in `TaskDetailDrawer` renders a `"Công việc cha"` button that navigates back to the parent task (tested in Task 3).

---

### Task 1: Extend QTask Adapter, 4-State Normalization & Checklist/Subtask Storage

**Files:**
- Modify: `qsystem-packages/apps/web/src/lib/adapters/tasks.adapter.ts`
- Modify: `qsystem-packages/apps/web/src/components/qtask/qtask.storage.ts`
- Modify: `qsystem-packages/apps/web/src/components/qtask/QTaskWorkspace.tsx` (align `isOverdue` + `'Quá hạn'` filter check to 4-state `TaskStatus`)
- Modify: `qsystem-packages/apps/web/src/components/qtask/MyTasksView.tsx` (align sample `my-1008` + `overdueCount` to 4-state `TaskStatus`)
- Modify: `qsystem-packages/apps/web/test/qtask.spec.tsx` (align `TASKS[1]` fixture to `status: 'Đang làm', isOverdue: true`)
- Modify: `qsystem-packages/apps/web/test/adapters.spec.ts`

**Interfaces:**
- Consumes: Phase 1 REST endpoints `/api/org/tasks`, `/api/org/tasks/:id/checklist`, `/api/org/tasks/:id/checklist/:itemId`, `/api/org/tasks/:id/checklist/:itemId/convert`, `/api/org/tasks/:id/subtasks`, and `getLocalDateIso` from `src/lib/date.ts`.
- Produces (exported from `src/lib/adapters/tasks.adapter.ts`):
  - `TASK_STATUSES = ['Cần làm', 'Đang làm', 'Chờ duyệt', 'Hoàn thành'] as const`
  - `TaskStatus = (typeof TASK_STATUSES)[number]`
  - `TASK_FILTER_STATUSES = ['Cần làm', 'Đang làm', 'Chờ duyệt', 'Hoàn thành', 'Quá hạn'] as const`
  - `TaskChecklistItem`: `{ id: string; taskId: string; title: string; isDone: boolean; position: number; convertedTaskId?: string | null }`
  - `TaskTagRef`: `{ id: string; name: string; color: string }`
  - `TaskDependencyRef`: `{ id: string; code: string; title: string; status: TaskStatus }`
  - Enriched `Task`: adds `isOverdue?: boolean`, `progress?: number`, `parentTaskId?: string | null`, `checklistDone?: number`, `checklistTotal?: number`, `subtaskCount?: number`, `subtaskDoneCount?: number`, `blockedByCount?: number`, `dependencies?: TaskDependencyRef[]`, `tags?: TaskTagRef[]`, `recurrenceRule?: 'DAILY' | 'WEEKLY' | 'MONTHLY' | null`, `recurrenceEndDate?: string | null`.
  - Enriched `TaskInput`: adds `status?: TaskStatus`, `parentTaskId?: string | null`.
  - Enriched `TaskFilter`: adds `overdue?: boolean`, `parentTaskId?: string`.
  - `computeTaskOverdue(dueDate: string, status: string, serverFlag?: boolean): boolean`
  - `listTaskChecklist(taskId: string): Promise<TaskChecklistItem[]>`
  - `addTaskChecklistItem(taskId: string, title: string, position?: number): Promise<{ ok: true; item: TaskChecklistItem; checklistDone: number; checklistTotal: number; progress: number }>`
  - `updateTaskChecklistItem(taskId: string, itemId: string, patch: { title?: string; isDone?: boolean; position?: number }): Promise<{ ok: true; item: TaskChecklistItem; checklistDone: number; checklistTotal: number; progress: number }>`
  - `deleteTaskChecklistItem(taskId: string, itemId: string): Promise<{ ok: true; id: string; checklistDone: number; checklistTotal: number; progress: number }>`
  - `convertChecklistItemToSubtask(taskId: string, itemId: string, input?: { assigneeId?: string; assigneeName?: string; dueDate?: string; priority?: TaskPriorityLabel }): Promise<{ ok: true; item: TaskChecklistItem; subtask: Task; checklistDone: number; checklistTotal: number; progress: number }>`
  - `listTaskSubtasks(taskId: string): Promise<Task[]>`
- Produces (exported from `src/components/qtask/qtask.storage.ts`):
  - `StoredTaskExtras.checklists: Record<string, TaskChecklistItem[]>` (default `{}` in `EMPTY_TASK_EXTRAS` and `loadTaskExtras()`).

- [ ] **Step 1: Write failing adapter tests in `qsystem-packages/apps/web/test/adapters.spec.ts`**

Add tests inside `describe('tasksAdapter', ...)` verifying:
1. `TASK_STATUSES` equals `['Cần làm', 'Đang làm', 'Chờ duyệt', 'Hoàn thành']`.
2. `listTasks` normalizes legacy `status: 'Quá hạn'` rows to `status: 'Đang làm'` with `isOverdue: true`, preserves `'Cần làm'`, maps `progress`, `checklistDone`, `checklistTotal`, `subtaskCount`, `subtaskDoneCount`, `parentTaskId`, and passes `overdue=true` & `parentTaskId` query params.
3. `createTask` forwards `parentTaskId` and `status: 'Cần làm'` when provided.
4. `listTaskChecklist`, `addTaskChecklistItem`, `updateTaskChecklistItem`, `deleteTaskChecklistItem`, `convertChecklistItemToSubtask`, and `listTaskSubtasks` hit exact `/api/org/tasks/:id/...` routes with proper HTTP methods/JSON bodies and normalize returned subtasks.

- [ ] **Step 2: Run `adapters.spec.ts` to verify RED failure**

Run: `Set-Location d:\Projects\QSystem\qsystem-packages; corepack pnpm --config.verify-deps-before-run=false --filter web test test/adapters.spec.ts`
Expected: FAIL because `TASK_STATUSES` still contains `'Quá hạn'` and the new checklist/subtask adapter functions do not exist.

- [ ] **Step 3: Implement `tasks.adapter.ts` and `qtask.storage.ts` updates**

- In `tasks.adapter.ts`:
  - Update `TASK_STATUSES` to `['Cần làm', 'Đang làm', 'Chờ duyệt', 'Hoàn thành'] as const` and export `TASK_FILTER_STATUSES = [...TASK_STATUSES, 'Quá hạn'] as const`.
  - Implement `computeTaskOverdue(dueDate, status, serverFlag)` using `diffCalendarDays(dueDate) < 0` when `status !== 'Hoàn thành'` (preferring boolean `serverFlag` when provided, except `status === 'Hoàn thành'` is always `false`).
  - In `normalizeTask`, coerce `row.status === 'Quá hạn'` to `'Đang làm'` with `isOverdue: true`, preserve `'Cần làm' | 'Đang làm' | 'Chờ duyệt' | 'Hoàn thành'`, and map `progress`, `isOverdue`, `parentTaskId`, `checklistDone`, `checklistTotal`, `subtaskCount`, `subtaskDoneCount`, `blockedByCount`, `dependencies`, `tags`, `recurrenceRule`, `recurrenceEndDate`.
  - Implement `listTaskChecklist`, `addTaskChecklistItem`, `updateTaskChecklistItem`, `deleteTaskChecklistItem`, `convertChecklistItemToSubtask` (mapping `priority` via `toApiPriority` and normalizing `res.subtask`), and `listTaskSubtasks`.
- In `qtask.storage.ts`:
  - Add `checklists: Record<string, TaskChecklistItem[]>` to `StoredTaskExtras`, `EMPTY_TASK_EXTRAS`, and `loadTaskExtras()`, and update `applyStatusPatch` so `isOverdue` recomputes cleanly (`status === 'Hoàn thành' ? false : computeTaskOverdue(task.dueDate, status)`).
- Align existing 4-state TypeScript call sites so `web typecheck` stays green immediately:
  - `QTaskWorkspace.tsx`: update `STATUS_FILTER_OPTIONS` to include `TASK_FILTER_STATUSES`, update `isOverdue(task)` to `computeTaskOverdue(task.dueDate, task.status, task.isOverdue)`, and in `visible` filter treat `filters.status === 'Quá hạn'` as matching `isOverdue(task)`.
  - `MyTasksView.tsx`: change `my-1008` `status` from `'Quá hạn'` to `'Đang làm'` (`isOverdue: true`), and compute `overdueCount` via `computeTaskOverdue(t.dueDate, t.status, t.isOverdue)`.
  - `test/qtask.spec.tsx`: change `TASKS[1]` from `status: 'Quá hạn'` to `status: 'Đang làm', isOverdue: true`.

- [ ] **Step 4: Run `typecheck`, `adapters.spec.ts`, and `qtask.spec.tsx` to verify GREEN**

Run: `Set-Location d:\Projects\QSystem\qsystem-packages; corepack pnpm --config.verify-deps-before-run=false --filter web typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; corepack pnpm --config.verify-deps-before-run=false --filter web test test/adapters.spec.ts test/qtask.spec.tsx`
Expected: PASS (`typecheck` exit `0`, all tests in `test/adapters.spec.ts` and `20/20` in `test/qtask.spec.tsx` green).

- [ ] **Step 5: Commit Task 1**

```powershell
Set-Location d:\Projects\QSystem; git add qsystem-packages/apps/web/src/lib/adapters/tasks.adapter.ts qsystem-packages/apps/web/src/components/qtask/qtask.storage.ts qsystem-packages/apps/web/src/components/qtask/QTaskWorkspace.tsx qsystem-packages/apps/web/src/components/qtask/MyTasksView.tsx qsystem-packages/apps/web/test/qtask.spec.tsx qsystem-packages/apps/web/test/adapters.spec.ts; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; git commit -m "feat(qtask-web): add 4-state task normalization and checklist/subtask adapter APIs"
```

---

### Task 2: Build 4-Column Kanban Board & View Mode Switchers (`Bảng | Thẻ | Kanban`)

**Files:**
- Create: `qsystem-packages/apps/web/src/components/qtask/QTaskKanbanBoard.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qtask/qtask.styles.ts`
- Modify: `qsystem-packages/apps/web/src/components/qtask/QTaskWorkspace.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qtask/MyTasksView.tsx`
- Create: `qsystem-packages/apps/web/test/qtask-kanban.spec.tsx`

**Interfaces:**
- Consumes: `TASK_STATUSES`, `computeTaskOverdue`, `TaskStatus` from `tasks.adapter.ts`; `TaskViewItem`, `formatDueDate`, `getPriorityBadgeVariant`, `getStatusBadgeVariant` from `TaskDetailContent.tsx`.
- Produces (`QTaskKanbanBoard.tsx`):
  - `export interface QTaskKanbanBoardProps`:
    ```ts
    export interface QTaskKanbanBoardProps {
      tasks: TaskViewItem[];
      selectedId: string | null;
      pendingIds: ReadonlySet<string>;
      onSelectTask: (task: TaskViewItem) => void;
      onMoveTask: (task: TaskViewItem, nextStatus: TaskStatus) => void | Promise<void>;
      resolveDepartmentName?: (departmentId?: string, fallback?: string) => string;
    }
    ```
  - `export function QTaskKanbanBoard(props: QTaskKanbanBoardProps): React.JSX.Element`
- Produces (`QTaskWorkspace.tsx` & `MyTasksView.tsx`):
  - Astryx `<SegmentedControl label="Chế độ hiển thị" size="sm">` with 3 `<SegmentedControlItem>` options: `Bảng` (`table`), `Thẻ` (`cards`), `Kanban` (`kanban`).

- [ ] **Step 1: Write failing Kanban & view-switcher tests in `qsystem-packages/apps/web/test/qtask-kanban.spec.tsx` (and update `TASKS[1]` in `test/qtask.spec.tsx`)**

Create `test/qtask-kanban.spec.tsx` testing:
1. Switching `<SegmentedControl label="Chế độ hiển thị">` between `Bảng`, `Thẻ`, and `Kanban` in both `QTaskWorkspace` and `MyTasksView` renders all 4 workflow columns (`Cần làm`, `Đang làm`, `Chờ duyệt`, `Hoàn thành`) with accurate counts, `'Quá hạn'` badges on overdue non-done cards, checklist (`checklistDone/checklistTotal`) & subtask (`subtaskDoneCount/subtaskCount`) badges, and keeps `screen.getAllByRole('tab')` in `QTaskWorkspace` at `4`.
2. **Pointer drag-and-drop & multi-pointer/Escape guards:** Dragging a card's handle (`aria-label="Di chuyển CV-1042 Rà soát danh sách chi nhánh quý 4"`) via `pointerDown` -> `pointerMove` (ignoring events from a secondary `pointerId`) -> `pointerUp` over `[data-kanban-column="Chờ duyệt"]` calls `updateTaskStatus('local-CV-1042', 'Chờ duyệt', version)`; pressing `Escape` mid-drag cancels without calling `updateTaskStatus` and announces `"Đã hủy di chuyển CV-1042"`.
3. **Keyboard grab–move–drop & `MoreMenu` column move:** Pressing `Space` on the drag handle sets `aria-pressed="true"`, `ArrowRight` shifts target column (`Đang làm` -> `Chờ duyệt`), `Enter`/`Space` commits `updateTaskStatus` and announces the new column; `MoreMenu` on each card also exposes `"Chuyển sang Cần làm"` / `"Chuyển sang Hoàn thành"` bidirectional actions.
4. **Pending write serialization & error recovery:** Moving a task while an earlier `updateTaskStatus` for that task is unresolved is ignored, and when `updateTaskStatus` rejects, the card remains in its original column and displays an error toast.

Also update `TASKS[1]` in `test/qtask.spec.tsx` from `status: 'Quá hạn'` to `status: 'Đang làm', isOverdue: true`.

- [ ] **Step 2: Run `qtask-kanban.spec.tsx` to verify RED failure**

Run: `Set-Location d:\Projects\QSystem\qsystem-packages; corepack pnpm --config.verify-deps-before-run=false --filter web test test/qtask-kanban.spec.tsx`
Expected: FAIL (`QTaskKanbanBoard` not found / `Kanban` radio option missing).

- [ ] **Step 3: Implement `QTaskKanbanBoard.tsx`, `qtask.styles.ts`, `QTaskWorkspace.tsx`, and `MyTasksView.tsx`**

- In `qtask.styles.ts`, add static StyleX rules for:
  - `kanbanScroller`: `display: 'flex'`, `gap: spacingVars['--spacing-3']`, `overflowX: 'auto'`, `scrollSnapType: 'x mandatory'`, `paddingBlock: spacingVars['--spacing-4']`, `paddingInline: spacingVars['--spacing-5']`, switching at `'@media (min-width: 1024px)'` to `display: 'grid'`, `gridTemplateColumns: 'repeat(4, minmax(220px, 1fr))'`, `scrollSnapType: 'none'`.
  - `kanbanColumn` & `kanbanColumnContained` (`contentVisibility: 'auto'`, `containIntrinsicSize: 'auto 260px auto 480px'` applied only when no drag is active), `kanbanColumnDropActive` (`borderColor: colorVars['--color-accent']`, `backgroundColor: colorVars['--color-accent-muted']`), `kanbanDragHandle` (`touchAction: 'none'`, `WebkitUserSelect: 'none'`, `userSelect: 'none'`, `cursor: 'grab'`, `minWidth: '28px'`, `minHeight: '28px'`, coarse pointer `44px` hit target, `:focus-visible` outline), `kanbanCardLifted` (`zIndex: 20`, `pointerEvents: 'none'`, `boxShadow: shadowVars['--shadow-medium']`), and `visuallyHiddenLive`.
- In `QTaskKanbanBoard.tsx`:
  - Render 4 columns (`TASK_STATUSES`) with `data-kanban-column={status}`, header `<Heading level={3}>{status}</Heading>` + `<Badge variant="neutral" label={String(colTasks.length)} />`.
  - Implement single-pointer drag on the handle (`pointerdown` primary button only, `setPointerCapture?.(e.pointerId)`, `document` `pointermove`/`pointerup`/`pointercancel`/`keydown(Escape)`, hit-testing target column via `document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-kanban-column]')` with fallback when `elementFromPoint` is stubbed/null).
  - Implement keyboard grab–move–drop on the handle (`Space`/`Enter` grabs, `ArrowLeft`/`ArrowRight` moves target column index across `0..3`, `Space`/`Enter` drops and calls `onMoveTask`, `Escape` cancels) with visible hint text while grabbed and polite `role="status"` announcements.
  - Render `MoreMenu` with `"Xem chi tiết"` and `"Chuyển sang <col>"` options for the other 3 columns.
- In `QTaskWorkspace.tsx` & `MyTasksView.tsx`:
  - Replace the 2-way view button in `QTaskWorkspace` (and add alongside `Bộ lọc` in `MyTasksView`) with `<SegmentedControl label="Chế độ hiển thị" size="sm">` (`Bảng`, `Thẻ`, `Kanban`).
  - Update `isOverdue` and status filter matching so `filters.status === 'Quá hạn'` or `statusFilter === 'Quá hạn'` matches `isOverdue(task)`, update sample `'Quá hạn'` task in `MyTasksView.tsx` to `status: 'Đang làm'`, and show `<Badge variant="error" label="Quá hạn" />` + checklist/subtask summary chips across Table, Cards, List, and Kanban views.
  - In `MyTasksView`, collapse the right-hand `mineSide` column below or span full grid width when `viewMode === 'kanban'` so all 4 columns fit comfortably.

- [ ] **Step 4: Run `qtask-kanban.spec.tsx` and `qtask.spec.tsx` to verify GREEN**

Run: `Set-Location d:\Projects\QSystem\qsystem-packages; corepack pnpm --config.verify-deps-before-run=false --filter web typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; corepack pnpm --config.verify-deps-before-run=false --filter web test test/qtask-kanban.spec.tsx test/qtask.spec.tsx`
Expected: PASS (`typecheck` exit `0`, all tests in `qtask-kanban.spec.tsx` and `20/20` in `qtask.spec.tsx` green).

- [ ] **Step 5: Commit Task 2**

```powershell
Set-Location d:\Projects\QSystem; git add qsystem-packages/apps/web/src/components/qtask/QTaskKanbanBoard.tsx qsystem-packages/apps/web/src/components/qtask/qtask.styles.ts qsystem-packages/apps/web/src/components/qtask/QTaskWorkspace.tsx qsystem-packages/apps/web/src/components/qtask/MyTasksView.tsx qsystem-packages/apps/web/test/qtask.spec.tsx qsystem-packages/apps/web/test/qtask-kanban.spec.tsx; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; git commit -m "feat(qtask-web): add 4-column Kanban board with pointer/keyboard drag and view switchers"
```

---

### Task 3: Add Interactive Checklist UI, One-Click Subtask Promotion & Subtask Tree/Drawer Integration

**Files:**
- Create: `qsystem-packages/apps/web/src/components/qtask/TaskChecklistSection.tsx`
- Create: `qsystem-packages/apps/web/src/components/qtask/TaskSubtasksSection.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qtask/TaskDetailContent.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qtask/CreateTaskModal.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qtask/QTaskWorkspace.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qtask/MyTasksView.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qtask/QTaskOverview.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qtask/qtask.styles.ts`
- Create: `qsystem-packages/apps/web/test/qtask-checklist-subtasks.spec.tsx`

**Interfaces:**
- Consumes: `listTaskChecklist`, `addTaskChecklistItem`, `updateTaskChecklistItem`, `deleteTaskChecklistItem`, `convertChecklistItemToSubtask`, `listTaskSubtasks`, `createTask`, `TASK_STATUSES`, `TaskChecklistItem`, `Task` from `tasks.adapter.ts`; `AssigneeOption` from `CreateTaskModal.tsx`.
- Produces:
  - `TaskChecklistSection`:
    ```ts
    export interface TaskChecklistSectionProps {
      task: TaskViewItem;
      disabled?: boolean;
      onTaskStatsChange?: (patch: { checklistDone: number; checklistTotal: number; progress: number }) => void;
      onSubtaskConverted?: (subtask: TaskViewItem) => void;
      onSelectTask?: (taskId: string) => void;
    }
    ```
  - `TaskSubtasksSection`:
    ```ts
    export interface TaskSubtasksSectionProps {
      task: TaskViewItem;
      allTasks?: TaskViewItem[];
      people?: AssigneeOption[];
      disabled?: boolean;
      onSubtaskCreated?: (subtask: TaskViewItem) => void;
      onSelectTask?: (taskId: string) => void;
    }
    ```
  - Updated `TaskDetailDrawerProps` in `TaskDetailContent.tsx`: adds optional `allTasks?: TaskViewItem[]`, `people?: AssigneeOption[]`, `onSelectTask?: (taskId: string) => void`, `onTaskUpdated?: (patch: Partial<TaskViewItem> & { id: string }) => void`, `onSubtaskCreated?: (subtask: TaskViewItem) => void`.

- [ ] **Step 1: Write failing Checklist & Subtask integration tests in `qsystem-packages/apps/web/test/qtask-checklist-subtasks.spec.tsx`**

Create `test/qtask-checklist-subtasks.spec.tsx` testing:
1. **4-State Drawer `<Selector>` & Overdue Badge:** `TaskDetailDrawer` exposes `'Cần làm'`, `'Đang làm'`, `'Chờ duyệt'`, `'Hoàn thành'` (and never `'Quá hạn'` as a selectable status option), while rendering a `'Quá hạn'` badge when `isOverdue` is true.
2. **Checklist CRUD, Auto-Progress & IME Guard:**
   - Opening a task loads `listTaskChecklist`, renders items via `<CheckboxInput>`, and displays `Bảng kiểm` progress (`1/2 · 50%`).
   - Pressing `Enter` while composing Vietnamese (`isComposing: true` or `keyCode: 229`) in `"Thêm mục bảng kiểm"` does NOT submit; submitting empty text focuses the input without calling `addTaskChecklistItem`; submitting `"Kiểm tra hợp đồng phụ lục"` calls `addTaskChecklistItem`, updates progress, and syncs `checklistDone/checklistTotal` onto the workspace row/card.
   - Toggling a checkbox calls `updateTaskChecklistItem` and updates `<ProgressBar>`; clicking `"Xóa mục kiểm tra: ..."` calls `deleteTaskChecklistItem`.
3. **One-Click Checklist-to-Subtask Promotion & Duplicate Guard:**
   - Clicking `"Tách thành việc con: ..."` calls `convertChecklistItemToSubtask`, marks the checklist item done, adds the new `CV-xxxx` subtask into the `Công việc con` list and workspace tasks, and replaces the convert button with `"Mở việc con"` (which navigates the drawer to the subtask without calling `convertChecklistItemToSubtask` again).
4. **Subtask Quick-Create, Drill-Down, Parent Breadcrumb & Table Hierarchy Cue:**
   - Creating a subtask from `Công việc con` validates `dd/mm/yyyy` dates (focusing first invalid input on `31/02/2026`), calls `createTask` with `parentTaskId: task.id` and `status: 'Cần làm'`, renders the subtask in the drawer & workspace table (with subtask hierarchy indicator), drills into the subtask on click, and navigates back to the parent task when clicking `"Công việc cha: CV-1042"`.

- [ ] **Step 2: Run `qtask-checklist-subtasks.spec.tsx` to verify RED failure**

Run: `Set-Location d:\Projects\QSystem\qsystem-packages; corepack pnpm --config.verify-deps-before-run=false --filter web test test/qtask-checklist-subtasks.spec.tsx`
Expected: FAIL (`TaskChecklistSection` / `Bảng kiểm` / `Công việc con` not found).

- [ ] **Step 3: Implement `TaskChecklistSection.tsx`, `TaskSubtasksSection.tsx`, Drawer/Modal/Table integration**

- Create `TaskChecklistSection.tsx`:
  - Fetch checklist via `listTaskChecklist(task.id)` for server tasks (falling back to `loadTaskExtras().checklists[task.id]` when `task.isSample` or `id.startsWith('sample-')`, persisting local changes with `saveTaskExtras`).
  - Render `<Heading level={3}>Bảng kiểm</Heading>`, `${done}/${total} · ${progress}%` `<Text hasTabularNumbers>`, `<ProgressBar label="Tiến độ bảng kiểm" isLabelHidden value={progress} max={100} />` when `total > 0`, item rows (`<CheckboxInput size="sm" label={item.title} value={item.isDone} onChange={...} />`, `"Tách thành việc con: ${item.title}"` or `"Mở việc con: ${item.title}"` when `item.convertedTaskId` is truthy, `"Xóa mục kiểm tra: ${item.title}"`), and an IME-safe add `<form>` with `<Button type="submit" variant="secondary" size="sm" label="Thêm mục" />`.
- Create `TaskSubtasksSection.tsx`:
  - Fetch subtasks via `listTaskSubtasks(task.id)` merged with any in-memory `allTasks` matching `parentTaskId === task.id`.
  - Render `<Heading level={3}>Công việc con</Heading>`, count `<Badge>`, `+ Thêm việc con` button (`type="button"`), collapsible `<form>` with `Tên việc con` (`isRequired`), `Người phụ trách` `<Selector>`, `Ngày đến hạn` (`dd/mm/yyyy`, validated via `parseCalendarDateDdMmYyyy` with focus-first-invalid), calling `createTask({ ..., parentTaskId: task.id, status: 'Cần làm' })`.
  - Render each subtask with `code`, clickable `title` (`onSelectTask(sub.id)`), `assigneeName`, `formatDueDate(sub.dueDate)`, and status/overdue `<Badge>`.
- Update `TaskDetailContent.tsx`, `CreateTaskModal.tsx`, `QTaskWorkspace.tsx`, `MyTasksView.tsx`, and `QTaskOverview.tsx`:
  - Wire `TaskChecklistSection` and `TaskSubtasksSection` inside `TaskDetailContent` between `Mô tả` and the `Trao đổi / Tệp đính kèm / Lịch sử` `TabList`.
  - Add parent breadcrumb button (`Công việc cha: ${parent.code}`) in `TaskDetailDrawer` whenever `task.parentTaskId` is set, plus automatic `<Badge variant="error" label="Quá hạn" />` in the status row when `isOverdue` is true.
  - Add initial `Trạng thái` `<Selector>` in `CreateTaskModal.tsx` (defaulting to `'Đang làm'` or preserving caller expectations while offering all 4 canonical states `'Cần làm'`, `'Đang làm'`, `'Chờ duyệt'`, `'Hoàn thành'`!).
  - Render hierarchy indicator (`Việc con` / `CornerDownRight` + parent code, and `${checklistDone}/${checklistTotal}` / `${subtaskDoneCount}/${subtaskCount}` chips) in `QTaskWorkspace` Table & Cards views, and wire `allTasks`, `people`, `onSelectTask`, `onTaskUpdated`, and `onSubtaskCreated` into `TaskDetailDrawer` across `QTaskWorkspace` (both list & overview branches) and `MyTasksView`.

- [ ] **Step 4: Run full QTask & Adapter test suites + `web` typecheck to verify GREEN**

Run: `Set-Location d:\Projects\QSystem\qsystem-packages; corepack pnpm --config.verify-deps-before-run=false --filter web typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; corepack pnpm --config.verify-deps-before-run=false --filter web test test/adapters.spec.ts test/qtask.spec.tsx test/qtask-kanban.spec.tsx test/qtask-checklist-subtasks.spec.tsx`
Expected: PASS (`typecheck` exit `0` and all 4 test suites 100% green).

- [ ] **Step 5: Commit Task 3**

```powershell
Set-Location d:\Projects\QSystem; git add qsystem-packages/apps/web/src/components/qtask qsystem-packages/apps/web/test/qtask-checklist-subtasks.spec.tsx; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; git commit -m "feat(qtask-web): add interactive task checklists, subtask promotion, and hierarchy drawer UI"
```
