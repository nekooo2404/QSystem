---
name: acceptance-criteria
description: Current QSystem verification gates and known baseline failures
metadata:
  type: reference
  last_verified: 2026-11-26
---

# Verification gates

These gates describe the current repository, not the historical `packages/ui`
layout. Run from `qsystem-packages/`.

## Required package gates

1. `corepack pnpm --filter @qsystem/contracts typecheck`
2. `corepack pnpm --filter @qsystem/contracts test` — currently 10/10 pass.
3. `corepack pnpm --filter api typecheck` — currently pass.
4. `corepack pnpm --filter api test` — requires PostgreSQL with migrations and
   RLS owner credentials, plus Redis/Meilisearch/S3 for the full suite.
5. `corepack pnpm --filter web typecheck` — currently pass.
6. `corepack pnpm --filter web test` — 18 spec files / 160 tests; QTask & adapter suites are 51/51 pass. Pre-existing baseline failures in older suites are 11 (app-shell, qcrm, qhrm, qsocial).
7. `corepack pnpm --filter web build` — currently pass; watch for the Next.js
   multiple-lockfile workspace-root warning.
8. Playwright E2E in CI or local Next.js server (`e2e/qtask-expansion.spec.ts` passes 2/2 with in-memory API mocks; full stack E2E requires API + PostgreSQL + Redis + Meilisearch + RustFS/S3).

## Web behaviour requirements

- Routes must render in Vietnamese, including labels, errors, placeholders,
  titles, and ARIA names.
- No native `<select>`, `animate__`, `transition: all`, or legacy `.qs-*` /
  `.qx-*` classes in the web application.
- Technical roles/statuses may exist in adapters and authorization logic, but
  must be translated before they reach visible UI.
- QTask exposes only the four canonical workflow states in controls; overdue is
  a computed condition/filter, not a fifth stored workflow state.
- QTask table/card/Kanban modes, optimistic versioned updates, checklist
  progress, subtask hierarchy, IME-safe forms, and parent/child navigation must
  remain covered.
- QTask Phase 3 soft-guard warning (`ConfirmDialog`) before moving blocked tasks
  to `Chờ duyệt` or `Hoàn thành`, company tag management dialog gated for
  `DIRECTOR`/`MANAGER` only, and recurrence frequency/end-date controls.
- Mobile drawer and desktop split-pane behaviour must preserve Escape ordering,
  focus return, and no horizontal overflow.
- Theme persistence must cover dark/light/system and the qsystem/stone/neutral
  presets without hydration/first-paint flicker.

## API and data requirements

- All authenticated reads/writes resolve a viewer and use scoped Prisma access;
  PostgreSQL RLS remains the backstop.
- Error responses use the coded `{ code, message, details? }` contract and do
  not leak raw Prisma/Zod/internal details.
- QTask Phase 1 invariants remain enforced: checklist progress, parent/dependency
  cycle rejection, dependency visibility, tag RBAC, recurrence idempotency,
  optimistic versioning, and date validation.
- Refresh/logout preserve same-origin CSRF checks and secure cookie rules.
- Files keep presigned URLs and scope checks; notifications keep read state and
  SSE/polling fallback; search scope comes from the authenticated viewer rather
  than a request-supplied scope.

## Current failures to resolve before claiming green

- Web: QTask test suites are 100% green (51/51 across `adapters.spec.ts`,
  `qtask.spec.tsx`, `qtask-kanban.spec.tsx`, `qtask-checklist-subtasks.spec.tsx`,
  `qtask-phase3.spec.tsx`). 11 pre-existing failures remain in older unrelated
  suites (`app-shell.spec.tsx`, `qcrm.spec.tsx`, `qhrm.spec.tsx`, `qsocial.spec.tsx`).
- API: one readiness assertion returns 503 in the current local environment;
  six suites require non-superuser `qsystem_app` role credentials and
  `RLS_OWNER_URL` setup. QTask Phase 1 API tests are 100% green (7/7).
- Test output contains repeated JSDOM/Astryx CSS parsing warnings and jsdom
  navigation warnings; distinguish those warnings from assertion failures.
- The production web build succeeds but reports multiple lockfiles because the
  repository root has an outer `package-lock.json` alongside the workspace
  `pnpm-lock.yaml`. Do not delete either without explicit scope.

## Non-goals for routine UI work

- Do not create `packages/ui`; Astryx is the active component library.
- Do not replace API-backed production data with localStorage fixtures.
- QTask Phase 1, Phase 2, and Phase 3 expansions are complete and verified;
  preserve all cycle guards, soft-guards, RBAC, and test assertions.
