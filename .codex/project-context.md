# QSystem Codex project context

Last verified: 2026-11-26.

Read this before editing code. The real pnpm workspace is
`D:\Projects\QSystem\qsystem-packages`, not the outer repository root.

## Stack

- `apps/api`: NestJS 12 + Prisma 5 + PostgreSQL RLS; IAM, org/QTask, notify,
  registry, search, social, storage, and health modules.
- `apps/web`: Next.js 15.5.29 + React 19 + Astryx 0.7.17 + StyleX + Lucide.
- `packages/contracts`: Zod/TypeScript contracts; there is no `packages/ui`.
- `infra`: PostgreSQL, Redis, Meilisearch, and RustFS/S3 Compose examples.

## Important implementation rules

- Use `corepack pnpm` from `qsystem-packages/`.
- Read `PRODUCT.md`, `DESIGN.md`, and `qsystem-packages/apps/web/AGENTS.md`
  before UI work. `.agents/skills/modern-web-guidance/SKILL.md` is the local
  guidance index for modern web/accessibility/security work.
- Use Astryx components and static StyleX token styles. Do not add a parallel
  UI library, legacy `.qs-*`/`.qx-*` classes, native `<select>`, `animate__`,
  or `transition: all`.
- Keep visible text and ARIA copy in natural Vietnamese; translate technical
  API roles/statuses/errors at the adapter/UI boundary.
- Keep authentication through `apiFetch`: access token memory-only, refresh
  token httpOnly cookie. Do not weaken CSRF, RLS, coded errors, CSP, request
  IDs, body limits, or production secret checks.
- `localStorage` is for theme/shell preferences and explicit demo/test paths;
  it is not production truth for API-backed tasks, users, files, notifications,
  or social data.
- Preserve existing worktree changes. Never reset or checkout unrelated files.

## Current feature map

The web routes are `/login`, `/`, `/tasks`, `/projects`, `/org`, `/crm`,
`/social`, `/files`, `/notifications`, `/account`, `/calendar`, and
`/analytics`. The shared shell provides App Launcher, contextual navigation,
Ctrl+K command palette, quick task creation, notifications, account menu,
mobile navigation, and dark/light/system plus qsystem/stone/neutral themes.

QTask backend Phase 1 is implemented: four workflow states, computed overdue,
checklists/progress, subtasks/cycle guards, dependency DAG/counters, tag RBAC,
and idempotent recurrence. QTask frontend Phase 2 is implemented: typed task
adapter, Bảng/Thẻ/Kanban modes, pointer and keyboard Kanban movement, and
checklist/subtask detail UI. QTask Phase 3 is implemented and merged: dependencies
soft-guard (`ConfirmDialog`, `Bị chặn (N)` badge, `409 DEPENDENCY_CYCLE` toast),
company tags catalog CRUD dialog (`DIRECTOR`/`MANAGER` RBAC) & filters (`?tagId=`,
`?blocked=true`), task recurrence controls (`DAILY`, `WEEKLY`, `MONTHLY` + end date),
and Playwright E2E coverage.

QHRM has user/department/leave/attendance/event flows. QCRM customer CRUD and
summary are API-backed, while opportunity/contact/report screens are currently
frontend flows with no matching OrgController endpoints. QSocial, files, and
notifications have API-backed persistence and scope checks.

## Verified command status

- contracts typecheck: pass; contracts tests: 10/10 pass.
- API typecheck: pass.
- Web typecheck: pass; web production build: pass.
- Web tests: QTask & adapters suites are 100% green (51/51 pass across `adapters.spec.ts`,
  `qtask.spec.tsx`, `qtask-kanban.spec.tsx`, `qtask-checklist-subtasks.spec.tsx`,
  `qtask-phase3.spec.tsx`). Playwright E2E `e2e/qtask-expansion.spec.ts`: 2/2 pass.
  Older baseline failures remain in unrelated suites (`app-shell`, `qcrm`, `qhrm`, `qsocial`).
- API tests: QTask Phase 1 suite 7/7 pass; with `RLS_OWNER_URL` and `QSYSTEM_APP_PASSWORD`,
  69 tests pass. (3 tests check non-superuser `qsystem_app` role against PostgreSQL RLS,
  1 readiness check returns 503 for unprovisioned local S3/Meilisearch).

Do not describe the repository as fully green until the recorded web failures
and API environment/readiness failures are resolved.
