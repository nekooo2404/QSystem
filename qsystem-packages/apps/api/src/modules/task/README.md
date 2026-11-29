# QTask Module

## Responsibility
Task management, projects, work packages, tags, checklists, subtasks with hierarchy cycle protection, dependency DAGs, comments, history, attachments, and idempotent recurring tasks.

## Entry Points
- Public API: `src/modules/task/index.ts`
- NestJS Module: `src/modules/task/task.module.ts`
- Controllers: `presentation/task.controller.ts`, `presentation/project.controller.ts`, `presentation/tag.controller.ts`

## Public API
- `TaskModule`, `TaskService`, `ProjectService`, `TagService`, `assertIsoDate`, `todayIsoDate`

## Internal Structure
- `domain/task.rules.ts`: Pure status transitions, overdue calculation, recurrence date math, serialization.
- `application/`: `TaskService` (core lifecycle), `TaskAccessHelper`, `TaskCollaborationService`, `TaskChecklistService`, `TaskDependencyService`, `ProjectService`, `TagService`.
- `infrastructure/task.repository.ts`: Scoped Prisma queries + recursive CTE cycle checks.
- `presentation/`: Thin NestJS controllers delegating to application services.

## Dependencies
- `iam/` (auth decorators), `storage/` (attachment presigned URLs), `common/`, `infrastructure/`, `prisma/`

## Owned Data
- `Project`, `WorkPackage`, `Task`, `TaskComment`, `TaskHistory`, `TaskAttachment`, `TaskChecklistItem`, `TaskDependency`, `Tag`, `TaskTag`

## Business Rules
- Direct-flow (`DIRECT`) tasks are monitor-only for `MANAGER` (`403 FLOW2_MONITOR_ONLY`, audited as `FLOW2_BLOCKED`).
- Self/circular parent hierarchy (`HIERARCHY_CYCLE`) and circular dependencies (`DEPENDENCY_CYCLE`) return `409 Conflict`.
- Checklist updates atomically recalculate task `progress` and bump `version`.

## Security Constraints
- All queries run through `TaskRepository.scoped(viewer)` / `runAsUser(viewer)` under PostgreSQL RLS.
- Company tag catalog mutations require `DIRECTOR` or `MANAGER`.

## Tests
- `apps/api/test/qtask-phase1.spec.ts`
- `apps/api/test/enterprise-golive-authz-payroll.integration.spec.ts`

## Related Modules
- `modules/reporting/` (task overview KPIs), `storage/` (attachments)
