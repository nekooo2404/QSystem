# QSystem — Repository Context (Level 0)

> Single source of truth for developers and AI agents. Follow Progressive Disclosure:
> **Level 0** (`AGENTS.md`) → **Level 1** (`docs/architecture/MODULE_MAP.md`) → **Level 2** (`<module>/README.md`) → **Level 3** (source, tests, ADRs).

## 1. System Purpose
QSystem is an enterprise operations platform (QTask, QHRM, QCRM, QSocial, Files, Notifications, Reporting, Workflow) built as a **Modular Monolith** with strict PostgreSQL Row-Level Security (RLS).

## 2. Tech Stack
- **Monorepo**: pnpm 10 + Turborepo (`qsystem-packages/` is the workspace root).
- **Backend (`apps/api`)**: NestJS 12, TypeScript, Prisma 5, PostgreSQL 16 (RLS + `qsystem_app` least-privilege role), Redis (`ioredis`), Meilisearch, S3/RustFS (SigV4).
- **Worker (`apps/worker`)**: Standalone Node.js background processor consuming outbox, notifications, search sync, and payroll jobs.
- **Frontend (`apps/web`)**: Next.js 15, React 19, Astryx 0.7.17, StyleX, Lucide.
- **Shared Packages**: `@qsystem/contracts` (Zod schemas & OpenAPI), `@qsystem/domain-events` (event envelopes).

## 3. Repository Structure
```text
qsystem-packages/
  apps/
    api/src/         # NestJS Modular Monolith (modules/* + iam, social, notify, storage, search, health, registry)
    web/src/         # Next.js App Router (app/ routes, features/*, components/*, shared/*, lib/*)
    worker/src/      # Standalone background worker runtime
  packages/
    contracts/       # Shared Zod validation schemas & HTTP contracts
    domain-events/   # Typed domain event envelopes
  scripts/architecture/check-architecture.mjs  # Automated boundary & cycle enforcer
docs/
  architecture/      # Current architecture (OVERVIEW, MODULE_MAP, DEPENDENCY_RULES, DEVELOPER_GUIDE, adr/)
  ops/               # Production operations, Go-Live checklist, enterprise roadmap
  harness/           # Historical delivery logs & specs
  superpowers/       # Archived feature plans & design specs (do NOT load by default)
```

## 4. Architecture Boundaries (Enforced by CI)
- **Backend**: Every business module exposes a minimal `index.ts`. Cross-module imports MUST go through `<module>/index.ts` — deep imports into another module's internals are forbidden. Shared kernel: `common/`, `config/`, `prisma/`, `infrastructure/`.
- **Frontend**: `app/` routes orchestrate pages/layouts only; domain logic and API calls live in `features/<domain>/`. `shared/` MUST NOT import from `features/` or `app/`. Every `features/*` exposes `index.ts`.
- **Cycles**: Zero circular dependencies across `apps/api`, `apps/web`, `apps/worker`, and `packages/*`.
- **UI-specific rules**: Read `qsystem-packages/apps/web/AGENTS.md` (Astryx + StyleX) and `DESIGN.md` before editing UI.

## 5. Coding & Naming Conventions
- Use domain-meaningful names (`createTask`, `approveLeaveRequest`, `calculatePayroll`, `revokeUserSession`); avoid vague names (`handleData`, `processItem`, `commonService`).
- Prefer early returns, composition over inheritance, and explicit TypeScript types (avoid `any`).
- Keep visible UI text and ARIA copy in natural Vietnamese; translate technical API enums/errors at the adapter boundary.
- Never duplicate validation schemas — define shared contracts in `@qsystem/contracts`.

## 6. Essential Commands (Run inside `qsystem-packages/`)
```bash
corepack pnpm check:arch                 # Architecture boundaries + circular dependency gate
corepack pnpm typecheck                  # TypeScript check across workspaces
corepack pnpm --filter @qsystem/contracts test
corepack pnpm --filter @qsystem/domain-events test
corepack pnpm --filter @qsystem/worker test
corepack pnpm --filter api test          # Integration + RLS + unit suite (needs PostgreSQL)
corepack pnpm --filter web test          # Vitest frontend suite (run with TZ=UTC)
corepack pnpm build                      # Full monorepo production build
```

## 7. Security & Data Constraints
- **Auth**: Zero-JS-Token for web — both `access_token` (15m JWT with `sid` checked against Redis for instant revocation) and `refresh_token` (30d persistent when `remember=true`, 12h session cookie when `remember=false`) are `httpOnly` cookies paired with CSRF double-guard (`Origin` + `X-CSRF-Token` / `X-Requested-With`). Never store tokens in `localStorage` or browser JS memory (`Bearer` remains supported for non-browser API clients/tests).
- **Database**: Preserve PostgreSQL RLS policies, `qsystem_app` least-privilege role, `AuditService` logs, and `SECURITY DEFINER` payroll RPCs. Never weaken CSRF, Helmet, rate limits, or production secret checks.
- **Migrations**: Never create destructive migrations or reset the database.

## 8. Context Navigation (Read Only What Your Task Needs)
- **Find a module**: `docs/architecture/MODULE_MAP.md`
- **System design**: `docs/architecture/OVERVIEW.md`
- **Boundary rules**: `docs/architecture/DEPENDENCY_RULES.md`
- **Onboarding & setup**: `docs/architecture/DEVELOPER_GUIDE.md`
- **Decisions**: `docs/architecture/adr/`
- **Operations**: `docs/ops/PRODUCTION_OPERATIONS.md`
