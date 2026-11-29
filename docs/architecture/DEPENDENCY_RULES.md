# Dependency & Module Boundary Rules

All rules in this document are **automatically enforced** by `qsystem-packages/scripts/architecture/check-architecture.mjs` (`corepack pnpm check:arch`) and gated in GitHub Actions CI (`Security & Ops Policy Gate`).

## 1. Universal Rules
- **Zero circular dependencies** across `apps/api/src`, `apps/web/src`, `apps/worker/src`, `packages/contracts/src`, and `packages/domain-events/src`.
- Prefer explicit named imports over wildcard re-exports (`export *`) for large internal folders.

## 2. Backend (`apps/api/src/`)
### Layering Direction (within a module)
```text
presentation/  ──▶  application/  ──▶  domain/
infrastructure/ ──▶ application/ , domain/
```
- `domain/` must remain pure TypeScript rules/types (no NestJS HTTP decorators or Prisma queries when avoidable).
- `presentation/` (controllers) validates inputs and delegates to `application/` services; no direct Prisma queries in controllers.

### Cross-Module Boundaries
- Every business module MUST expose an explicit, minimal `index.ts`.
- Cross-module imports MUST import from the target module's `index.ts` (e.g., `import { IamModule, CurrentUser } from '../../iam'`).
- Deep imports into another module's internal files (e.g., `../../iam/iam.service`) are **forbidden** and fail `check:arch`.
- Shared kernel directories (`common/`, `config/`, `prisma/`, `infrastructure/`) may be imported by any module.
- `common/` (such as `AbilitiesFactory` and `AuditService`) MUST NOT import business modules.

## 3. Frontend (`apps/web/src/`)
### Direction
```text
app/  ──▶  features/<domain>/  ──▶  shared/ , lib/ , components/ui/
```
- Route files in `app/` orchestrate page/layout composition only — never put 500+ lines of business logic or direct `apiFetch` calls directly in `app/**/page.tsx`.
- Every feature directory under `src/features/*` MUST expose a public `index.ts`.
- `src/shared/` MUST NOT import from `src/features/` or `src/app/`.
- API transport (`lib/api/transport.ts`) and SWR cache (`lib/api/cache.ts`) remain strictly acyclic (`client.ts -> cache.ts -> transport.ts`).

## 4. Running the Gate Locally
```bash
cd qsystem-packages
corepack pnpm check:arch
```
