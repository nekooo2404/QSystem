# QTask Feature (Frontend)

## Responsibility
Task management workspace (Table/Cards/Kanban), My Tasks, Projects, Calendar, Analytics, Detail Drawer, Checklists, Subtasks, Dependencies, Tags, and Recurrence UI.

## Entry Points
- Public API: `src/features/task/index.ts`
- Routes: `src/app/(workspace)/page.tsx`, `/tasks`, `/projects`, `/calendar`, `/analytics`

## Structure
- `api/task.api.ts`: Feature API facade over `lib/adapters/tasks.adapter.ts`.
- `hooks/useTaskWorkspace.ts`: Workspace state, filters, and mutations.
- `components/`: `TaskFilterPopover.tsx`, `TaskListCollection.tsx` (+ `src/components/qtask/` for detail drawer, modals, constants).
- `types/`: Workspace & persona types.

## Tests
- `apps/web/test/qtask.spec.tsx`, `qtask-kanban.spec.tsx`, `qtask-checklist-subtasks.spec.tsx`, `qtask-phase3.spec.tsx`
- `apps/web/e2e/qtask-expansion.spec.ts`, `console-ui.spec.ts`
