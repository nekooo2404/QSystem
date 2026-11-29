# ADR-0001: Modular Monolith with Enforced Module Boundaries

- **Status**: Accepted
- **Date**: 2026-11-29

## Context
QSystem serves multiple enterprise domains (IAM, Organization, QTask, QHRM, QCRM, QSocial, Notifications, Files, Search, Reporting, Workflow) with shared PostgreSQL RLS and transactional integrity. Previous growth introduced 169 cross-module deep imports in `apps/api`, split HRM files across `src/org/` and `src/modules/hrm/`, and 4 circular dependencies in `apps/web`.

## Decision
1. Stay on a **Modular Monolith** (single API deployable + standalone background worker + Next.js web app) rather than premature microservices.
2. Require every backend module and frontend feature to expose a minimal `index.ts` public API.
3. Move shared authorization (`AbilitiesFactory`) to `apps/api/src/common/` and consolidate all HRM files into `apps/api/src/modules/hrm/`.
4. Enforce zero circular dependencies and zero cross-module deep imports via `scripts/architecture/check-architecture.mjs` in CI.

## Consequences
- Modules can be understood, tested, and modified in isolation.
- Extracting a high-scale module (e.g., `social` or `notify`) into a separate service in the future only requires replacing in-process `index.ts` calls with HTTP/queue adapters.
