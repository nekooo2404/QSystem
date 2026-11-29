# QCRM Module

## Responsibility
Customer directory, sales opportunities/deals pipeline, point-of-contact records, and customer interaction history.

## Entry Points
- Public API: `src/modules/crm/index.ts`
- NestJS Module: `src/modules/crm/crm.module.ts`
- Controller: `src/modules/crm/crm.controller.ts` (`/api/v1/crm/*`, `/org/crm/*`)

## Public API
- `CrmModule`, `CrmService`, and exported CRM record/enum types

## Dependencies
- `iam/`, `modules/task/` (`assertIsoDate`, `todayIsoDate`), `common/`, `infrastructure/`, `prisma/`

## Owned Data
- `CrmCustomer`, `CrmOpportunity`, `CrmContact`, `CrmContactInteraction`

## Business Rules
- Supports cursor-based pagination (`buildCursorPage`, `parseCursorOrThrow`) on large customer/deal lists.
- Publishes domain events via `OutboxService` on customer/opportunity mutations.

## Security Constraints
- All queries run through `PrismaService.scoped(viewer)` with PostgreSQL RLS and `AuditService` logging.

## Tests
- `apps/api/test/crm.spec.ts`

## Related Modules
- `modules/reporting/` (CRM summary KPIs)
