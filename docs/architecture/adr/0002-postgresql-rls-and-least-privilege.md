# ADR-0002: PostgreSQL Row-Level Security (RLS) & Least-Privilege Runtime Roles

- **Status**: Accepted
- **Date**: 2026-11-29

## Context
Multi-role enterprise data (tasks, HRM profiles, payroll, CRM, files, notifications) must enforce strict visibility boundaries (`DIRECTOR`, `MANAGER`, `EMPLOYEE`, department scope, direct-flow monitoring) that cannot be bypassed by a missed `WHERE` clause.

## Decision
1. Enforce PostgreSQL RLS on tenant/role-scoped tables and run runtime API/worker traffic under the non-superuser `qsystem_app` role (never `RLS_OWNER_URL`).
2. Resolve every authenticated request's `ScopeViewer` via `AbilitiesFactory` and execute database queries through `PrismaService.scoped(viewer)` or `runAsUser(viewer)`.
3. Restrict payroll generation and sensitive aggregate writes via audited `SECURITY DEFINER` database functions.

## Consequences
- Defense-in-depth at both application and database layers.
- CI verifies least-privilege Docker secrets and runs real PostgreSQL RLS integration tests against `qsystem_app`.
