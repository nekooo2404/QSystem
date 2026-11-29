# QSystem Architecture Overview

## 1. Architectural Style
QSystem is a **Modular Monolith** backed by a single PostgreSQL 16 database with Row-Level Security (RLS), paired with a **Feature-Based Next.js 15 Frontend** and a standalone **Background Worker** runtime.

We intentionally stay on a Modular Monolith rather than splitting into microservices today:
- Strong compile-time contracts (`@qsystem/contracts`, `@qsystem/domain-events`).
- ACID transactions and PostgreSQL RLS across domain boundaries without distributed-transaction complexity.
- Clean module boundaries (`index.ts` public APIs + automated CI enforcement) so any domain (e.g., `social`, `hrm`, `notify`) can be extracted into a separate service later if scale requires it.

## 2. High-Level Topology

```text
  Next.js 15 Web (apps/web)
    ├── app/               (Thin route & layout orchestrators)
    ├── features/<domain>/ (Domain API clients, hooks, types, utils, components)
    ├── components/        (Domain UI & shared Astryx primitives)
    └── shared/ + lib/     (Auth session, API transport/cache, query keys, UI tokens)
           │  HTTPS / REST + SSE + Socket.IO (JWT in-memory + httpOnly refresh cookie)
           ▼
  NestJS 12 API (apps/api)
    ├── Presentation       (Controllers, DTO/Zod validation, HTTP mapping)
    ├── Application        (Use-case services & workflow orchestration)
    ├── Domain             (Pure business rules, policies, domain events)
    └── Infrastructure     (Prisma RLS client, Redis cache, S3 SigV4, Meilisearch, Outbox)
           │
           ├── PostgreSQL 16 (RLS enforced via `qsystem_app` least-privilege role)
           ├── Redis 7       (Cache + Socket.IO/SSE pub-sub + rate limit)
           ├── Meilisearch   (Scoped full-text search index)
           └── RustFS / S3   (Binary object storage — no large binaries in PostgreSQL)
           ▲
  Background Worker (apps/worker)
    └── Consumes outbox, notification delivery, search sync, and async payroll jobs
```

## 3. Documentation Classification (Single Source of Truth)
| Category | Location | Status |
| :--- | :--- | :--- |
| **Current Architecture** | `AGENTS.md`, `docs/architecture/` | Active — authoritative |
| **Operations & Go-Live** | `docs/ops/` | Active — production runbooks |
| **Product & UI Design** | `PRODUCT.md`, `DESIGN.md`, `qsystem-packages/apps/web/AGENTS.md` | Active — UI reference |
| **Historical Plans & Specs** | `docs/superpowers/`, `docs/harness/` | Archived — do not load by default |

## 4. Key Architectural Invariants
1. **Zero circular dependencies** across API, Web, Worker, and Shared Packages.
2. **No cross-module deep imports** in `apps/api/src/` — all cross-module access goes through `<module>/index.ts`.
3. **Database ownership**: Each module owns its Prisma models (see [MODULE_MAP.md](./MODULE_MAP.md)); cross-module side effects use application services or outbox domain events (`@qsystem/domain-events`).
4. **Security by default**: Every request resolves a `ScopeViewer` via `AbilitiesFactory` (`common/abilities.factory.ts`) and runs queries inside RLS-scoped transactions (`PrismaService.runAsUser` / `scoped(viewer)`).
