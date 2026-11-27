---
name: project-overview
description: Verified QSystem repository architecture and working agreements
metadata:
  type: project
  last_verified: 2026-11-26
---

# QSystem

QSystem is a Vietnamese, keyboard-first enterprise workspace with four
business modules: QTask, QHRM, QCRM, and QSocial. The repository is currently
in a QTask expansion phase and is not a clean green build yet.

## Source-of-truth order

When documents disagree, use this order:

1. The implementation and tests under `qsystem-packages/`.
2. `PRODUCT.md` for product language and user-facing terminology.
3. `DESIGN.md` and `qsystem-packages/apps/web/AGENTS.md` for the UI system.
4. The newest dated QTask spec/plan under `docs/superpowers/`.
5. This memory file, which is a verified snapshot and must be refreshed after
   architecture changes.

The old project memory referenced a `packages/ui` package and a 104-test UI
suite. Neither is true in the current tree.

## Repository layout

The real package workspace is `qsystem-packages/`.

- `apps/api`: NestJS 12 API, Prisma 5, PostgreSQL RLS, JWT/cookie IAM,
  notifications, search, storage, registry, social, and organisation modules.
- `apps/web`: Next.js 15 App Router, React 19, Astryx Design System 0.7.17,
  StyleX, Lucide icons, and Vietnamese `vi-VN` localisation.
- `packages/contracts`: Zod schemas and shared TypeScript contracts. There is
  no `packages/ui` package in the current workspace.
- `infra`: Docker Compose and environment examples for PostgreSQL, Redis,
  RustFS/S3, and Meilisearch.
- `docs/harness`: repository constitution, implementation evidence, and ops
  guidance. `docs/superpowers`: dated specs and plans.

Run package commands from `qsystem-packages/` with Corepack/pnpm:

```text
corepack pnpm install --frozen-lockfile
corepack pnpm --filter @qsystem/contracts typecheck
corepack pnpm --filter @qsystem/contracts test
corepack pnpm --filter api typecheck
corepack pnpm --filter api test
corepack pnpm --filter web typecheck
corepack pnpm --filter web test
corepack pnpm --filter web build
```

API integration tests need a migrated PostgreSQL/RLS environment and
`RLS_OWNER_URL`; full CI also supplies Redis, Meilisearch, and S3/RustFS.

## API architecture

`apps/api/src/app.module.ts` imports:

- `HealthModule`: `/health/live`, `/health/ready`.
- `IamModule`: login, refresh, logout, `/me`, password, and session routes.
- `OrgModule`: departments, users, tasks, projects, work packages, leave,
  attendance, calendar events, analytics, CRM customers, and the QTask
  expansion endpoints.
- `NotifyModule`: notification list/read/read-all and SSE stream.
- `RegistryModule`: public module registry filtered by `ENABLED_MODULES`.
- `SearchModule`: viewer-scoped Meilisearch-backed `/search`.
- `SocialModule`: persistent feed, comments, reactions, saved/hidden posts.
- `StorageModule`: scoped file list, presign, download, metadata update/delete.

The API uses `PrismaService` identity scoping plus PostgreSQL RLS. Do not add
an unscoped Prisma query to a user-facing path. Preserve coded error bodies,
CSRF checks on refresh/logout, request IDs, body limits, CORS allowlists, CSP
and production secret validation.

The Prisma schema currently has 24 forward-only migrations. The `Task` model
supports four canonical workflow states, computed overdue state, optimistic
`version`, parent/subtask hierarchy, checklist items, dependencies, tags, and
idempotent daily/weekly/monthly recurrence.

## Web routes and UI architecture

Implemented App Router pages are `/login`, `/`, `/tasks`, `/projects`,
`/org`, `/crm`, `/social`, `/files`, `/notifications`, `/account`,
`/calendar`, and `/analytics` (12 page files; the production build also emits
the icon and not-found routes).

The workspace shell is shared across modules. It provides the App Launcher,
contextual sidebar, command palette (`Ctrl+K`/`Mod+K`), quick task creation,
notifications, account menu, mobile navigation, skip link, and theme controls.
The theme supports `dark`, `light`, and `system` preference plus `qsystem`,
`stone`, and `neutral` presets, persisted in `localStorage` with a no-FOUC
head script.

UI rules for new work:

- Use Astryx components and StyleX static styles/tokens; do not introduce a
  second component system, legacy `.qs-*`/`.qx-*` classes, or per-component CSS
  files.
- Keep user-facing copy naturally Vietnamese. Translate API roles/statuses and
  never expose raw schema enums or internal error codes.
- Use Lucide icons, not emoji. Preserve keyboard operation, IME-safe Enter,
  Escape layer isolation, focus-visible states, reduced-motion support, and
  WCAG AA contrast.
- Keep API access through the typed adapters and `apiFetch`; the access token
  is memory-only and refresh uses an httpOnly cookie.
- `localStorage` is allowed for theme, shell preferences, and explicit
  test/demo fixtures. It is not the production source of truth for API-backed
  tasks, users, files, notifications, or social data.

## Current feature status

### QTask

Phase 1 backend is present and covered by `apps/api/test/qtask-phase1.spec.ts` (7/7 pass):

- Four-state bidirectional workflow and legacy/computed overdue filtering.
- Checklist CRUD with progress recalculation.
- Hierarchical subtasks, checklist-to-subtask promotion, and cycle guards.
- Dependency graph with soft blocked-by counts and DAG cycle protection.
- Company tags with role-scoped catalog governance and task attachment.
- Idempotent recurring task spawning and recurrence end-date handling.
- RLS, optimistic version/date validation, and child-mutation RBAC guards.

Phase 2 frontend is present in `apps/web`:

- `tasks.adapter.ts` normalises API rows and exposes task/checklist/subtask calls.
- QTask and My Tasks expose Bảng/Thẻ/Kanban modes and four canonical columns.
- Kanban supports pointer drag/drop plus keyboard grab-move-drop and menu movement, with serialised status writes and error recovery (`test/qtask-kanban.spec.tsx` 6/6 pass).
- Task detail integrates comments/history/attachments, checklist UI, subtask creation/navigation, and parent/child hierarchy display (`test/qtask-checklist-subtasks.spec.tsx` 5/5 pass).

Phase 3 frontend, RBAC & E2E is present and fully merged into `main`:

- Soft-Guard Dependency picker (`TaskDependenciesSection.tsx`) and confirmation modal (`ConfirmDialog`) before moving blocked tasks (`blockedByCount > 0`) to `Chờ duyệt` or `Hoàn thành`. DAG cycle rejection (`409 DEPENDENCY_CYCLE`) with friendly Vietnamese toast messages.
- Company tag management dialog (`TagManagementDialog.tsx`) gated by RBAC (visible only to `DIRECTOR` and `MANAGER`, hidden for `EMPLOYEE`), tag selector chips on cards/drawers/modal, and filtering by tag (`?tagId=`) & blocked state (`?blocked=true`).
- Recurring task controls (`DAILY`, `WEEKLY`, `MONTHLY`) with conditional recurrence end date (`dd/mm/yyyy` strict validation) in `CreateTaskModal` and `TaskDetailDrawer`, plus recurrence chips on Kanban cards and list rows.
- Covered by unit/integration tests in `test/adapters.spec.ts` (16/16 pass), `test/qtask-phase3.spec.tsx` (4/4 pass), and Playwright E2E in `e2e/qtask-expansion.spec.ts` (2/2 pass). Total QTask web suite: 51/51 pass.

### Other modules

- QHRM has API-backed department/user/leave/event/attendance flows plus
  sample/demo presentation state in the directory views.
- QCRM has API-backed customer CRUD/summary. Opportunities, contacts, and
  reports are currently frontend flows; there are no corresponding API routes
  in `OrgController`.
- QSocial is API-backed and RLS-scoped for posts, comments, reactions, saves,
  and hides.
- Files use scoped API metadata plus presigned S3/RustFS upload/download.
- Notifications use API read state and SSE with polling/fallback behaviour.

## Verified status on 2026-11-26

- `@qsystem/contracts` typecheck: pass; tests: 10/10 pass.
- `api` typecheck: pass; tests: 23 pass without env vars, 69 pass when `RLS_OWNER_URL` and `QSYSTEM_APP_PASSWORD` are provided. All 7 QTask Phase 1 tests pass. (5 remaining failures: 3 require non-superuser `qsystem_app` role connection in `DATABASE_URL` to test PostgreSQL RLS policies directly, 1 readiness returns 503 because local S3/Meilisearch are not running).
- `web` typecheck: pass; production build: pass. Build warns that Next sees both the outer `package-lock.json` and workspace `pnpm-lock.yaml`.
- `web` QTask suite: 51/51 pass across `test/adapters.spec.ts`, `test/qtask.spec.tsx`, `test/qtask-kanban.spec.tsx`, `test/qtask-checklist-subtasks.spec.tsx`, and `test/qtask-phase3.spec.tsx`. Playwright E2E `e2e/qtask-expansion.spec.ts`: 2/2 pass. Pre-existing unrelated test failures on `main` remain in older suites (`app-shell.spec.tsx`, `qcrm.spec.tsx`, `qhrm.spec.tsx`, `qsocial.spec.tsx`).

Do not report the repository as fully green until those failures and the
required integration services are resolved.

## Safety and change discipline

The worktree already contains user changes, including QTask files, new tests,
screenshots, `.agents`, package manifests/locks, and a deleted design JPG.
Preserve them. Never use `git reset --hard` or `git checkout --` to clean up.
Keep changes scoped to the requested task and re-run the relevant package gate
after edits.
