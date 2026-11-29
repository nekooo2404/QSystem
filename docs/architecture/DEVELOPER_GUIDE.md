# QSystem Developer Guide

## 1. Quick Orientation (5 Minutes)
1. Read root [AGENTS.md](../../AGENTS.md) for stack, conventions, and security rules.
2. Open [MODULE_MAP.md](./MODULE_MAP.md) to locate the module owning your feature.
3. Read that module's `README.md` to see entry points, owned tables, business rules, and tests.

## 2. Local Setup
All workspace commands run inside `qsystem-packages/`:
```bash
cd qsystem-packages
corepack pnpm install --frozen-lockfile
corepack pnpm --filter @qsystem/contracts build
corepack pnpm --filter @qsystem/domain-events build
corepack pnpm --filter api db:generate
```
Environment templates live in `qsystem-packages/apps/api/.env.example` and `qsystem-packages/infra/`.

## 3. Daily Development Commands
```bash
# Architecture & type safety
corepack pnpm check:arch
corepack pnpm typecheck

# Targeted unit tests (fast, no Docker required)
corepack pnpm --filter @qsystem/contracts test
corepack pnpm --filter @qsystem/domain-events test
corepack pnpm --filter @qsystem/worker test
TZ=UTC corepack pnpm --filter web test

# Single web test file
corepack pnpm --filter web exec vitest run test/files.spec.tsx

# Full API integration + PostgreSQL RLS suite (requires PostgreSQL + Redis + Meili + S3)
corepack pnpm --filter api test

# Production builds
corepack pnpm --filter api build
corepack pnpm --filter @qsystem/worker build
corepack pnpm --filter web build
```

## 4. Adding a New Feature Safely
1. **Contract first**: Add or update Zod schemas in `packages/contracts/src/` and rebuild `@qsystem/contracts`.
2. **Backend**: Implement inside the owning module (`apps/api/src/modules/<domain>/` or `src/<domain>/`), keeping controllers thin and exporting only public symbols in `index.ts`.
3. **Database**: If schema changes are required, add an additive Prisma migration with RLS policies — never bypass `PrismaService.scoped(viewer)` or `runAsUser(viewer)`.
4. **Frontend**: Place API calls, types, hooks, and workspace UI under `apps/web/src/features/<domain>/`, export via `index.ts`, and render from a thin `apps/web/src/app/(workspace)/<route>/page.tsx`.
5. **Verify**: Run `corepack pnpm check:arch`, `typecheck`, targeted `vitest`, and `build`.
