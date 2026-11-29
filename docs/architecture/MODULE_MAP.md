# QSystem Module Map (Level 1 Context)

> Start here to locate the exact backend module, frontend feature, owned database tables, and tests for any business task without scanning the entire repository.

## 1. Backend Business Modules (`qsystem-packages/apps/api/src/`)

| Module | Responsibility | Source Path | Public Entry Point | Owned DB Models (Prisma) | Key Dependencies | Test Path (`apps/api/test/`) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **IAM** | Login, JWT/Refresh rotation, sessions, MFA TOTP, OIDC SSO, ABAC policy engine | `src/iam/` (`src/modules/iam/` shim) | `src/iam/index.ts` | `RefreshToken`, `AuditLog` (auth), `RateLimitHit` | `prisma`, `common` | `iam.spec.ts`, `security-hardening.spec.ts`, `enterprise-workflow-mfa-openapi.spec.ts` |
| **Organization** | Company departments, users directory, roles, reporting lines | `src/modules/organization/` | `src/modules/organization/index.ts` | `Department`, `User` | `iam`, `common`, `prisma` | `org.spec.ts`, `modular-architecture.spec.ts` |
| **QTask** | Tasks, projects, work packages, tags, checklists, subtasks, dependency DAG, recurrence | `src/modules/task/` | `src/modules/task/index.ts` | `Project`, `WorkPackage`, `Task`, `TaskComment`, `TaskHistory`, `TaskAttachment`, `TaskChecklistItem`, `TaskDependency`, `Tag`, `TaskTag` | `iam`, `storage`, `common`, `infrastructure` | `qtask-phase1.spec.ts`, `enterprise-golive-authz-payroll.integration.spec.ts` |
| **QHRM** | Employee profiles, contracts, attendance/shifts, leave balances, payroll (`SECURITY DEFINER`), recruitment, performance, HRM analytics & privacy | `src/modules/hrm/` | `src/modules/hrm/index.ts` | `HrmEmployeeProfile`, `HrmContract`, `HrmDocument`, `HrmShift`, `Attendance`, `HrmOvertime`, `LeaveRequest`, `HrmLeaveBalance`, `HrmHoliday`, `HrmPayrollRun`, `HrmPayslip`, `HrmJobPosting`, `HrmCandidate`, `HrmInterview`, `HrmOnboarding*`, `HrmPerformance*`, `HrmTraining*`, `Event` | `iam`, `common`, `infrastructure` | `hrm.spec.ts`, `payroll-consistency.spec.ts`, `performance-hardening.spec.ts`, `enterprise-golive-authz-payroll.integration.spec.ts` |
| **QCRM** | Customers, opportunities/deals pipeline, contacts, interactions | `src/modules/crm/` | `src/modules/crm/index.ts` | `CrmCustomer`, `CrmOpportunity`, `CrmContact`, `CrmContactInteraction` | `iam`, `modules/task` (date rules), `common`, `infrastructure` | `crm.spec.ts` |
| **QSocial** | Company feed, posts, reactions, comments, saves, hides, profiles, follows, friends, groups, albums/media, stories, floating chat | `src/social/` (`src/modules/social/` shim) | `src/social/index.ts` | `SocialPost`, `SocialPostLike`, `SocialPostComment`, `SocialPostSave`, `SocialPostHide`, `SocialAlbum`, `SocialPostMedia`, `SocialProfile`, `SocialFollow`, `SocialFriendship`, `SocialGroup*`, `SocialConversation*`, `SocialMessage`, `SocialStory*`, `SocialEvent*` | `iam`, `storage`, `common`, `infrastructure` | `social.spec.ts` |
| **Notifications** | Notification outbox, read state, SSE stream, Redis pub-sub fan-out, worker delivery | `src/notify/` | `src/notify/index.ts` | `Notification` | `iam`, `common`, `prisma` | `notify.spec.ts`, `enterprise-golive-outbox-contracts.integration.spec.ts` |
| **Files (Storage)** | Presigned S3/RustFS uploads/downloads (SigV4), file metadata CRUD | `src/storage/` | `src/storage/index.ts` | `File` | `iam`, `search`, `common` | `search-storage.spec.ts` |
| **Search** | Scoped Meilisearch indexing, sync worker, global search | `src/search/` | `src/search/index.ts` | Reads `File` + indexed docs | `iam`, `common` | `search-storage.spec.ts` |
| **Reporting** | Cross-domain executive KPIs for tasks, CRM, HRM | `src/modules/reporting/` | `src/modules/reporting/index.ts` | Read-only aggregations | `iam`, `modules/task`, `modules/hrm`, `modules/crm` | `production-readiness.spec.ts` |
| **Workflow** | Approval templates, delegation rules, multi-step workflow engine | `src/modules/workflow/` | `src/modules/workflow/index.ts` | `WorkflowDelegation` | `iam`, `common` | `enterprise-workflow-mfa-openapi.spec.ts` |
| **Health / Registry** | `/health/live`, `/health/ready`, module registry metadata | `src/health/`, `src/registry/` | `src/health/index.ts`, `src/registry/index.ts` | None | `iam`, `search`, `storage`, `prisma` | `production-readiness.spec.ts` |
| **Org (Transitional)** | Legacy `OrgModule` aggregator + `SensorsInterceptor` | `src/org/` | `src/org/index.ts` | None (delegates to `modules/*`) | `iam`, `modules/*` | `sensors.spec.ts` |

### Backend Shared Kernel (`apps/api/src/`)
- `common/`: `AbilitiesFactory`, `AuditService`, `ExceptionFilter`, `@Idempotent()` decorator.
- `prisma/`: `PrismaService`, RLS `prisma-scope.extension.ts`.
- `infrastructure/`: `CacheService`, `OutboxService`, `BackgroundJobsService`, `EventDispatcherService`, `MetricsService`, OpenAPI generator, pagination utils.
- `config/`: Startup env & secret validation.

## 2. Frontend Features (`qsystem-packages/apps/web/src/`)

| Feature | Responsibility | Feature Path | Route(s) (`src/app/`) | Public Entry Point | Test Path (`apps/web/test/`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Auth** | Login, forgot-password, session bootstrap | `src/features/auth/` + `src/components/auth/` | `/login`, `/forget-password` | `src/features/auth/index.ts` | `auth.spec.tsx` |
| **QTask** | Task table/cards/Kanban, detail drawer, checklists, subtasks, dependencies, tags, projects | `src/features/task/` + `src/components/qtask/` | `/`, `/tasks`, `/projects`, `/calendar`, `/analytics` | `src/features/task/index.ts` | `qtask.spec.tsx`, `qtask-kanban.spec.tsx`, `qtask-checklist-subtasks.spec.tsx`, `qtask-phase3.spec.tsx` |
| **QHRM** | Directory, org chart, attendance, leave, payroll, recruitment, performance, analytics | `src/features/hrm/` + `src/components/qhrm/` | `/org` | `src/features/hrm/index.ts` | `qhrm.spec.tsx` |
| **QCRM** | Customers, opportunities, contacts, CRM reports | `src/features/crm/` + `src/components/qcrm/` | `/crm` | `src/features/crm/index.ts` | `qcrm.spec.tsx` |
| **QSocial** | Feed, posts, groups, profiles, stories, floating Messenger | `src/features/social/` + `src/components/qsocial/` | `/social` | `src/features/social/index.ts` | `qsocial.spec.tsx` |
| **Notifications** | Notification inbox, filters, mark-read, channel preferences | `src/features/notifications/` + `src/components/notifications/` | `/notifications`, `/setting?muc=thong-bao` | `src/features/notifications/index.ts` | `notifications.spec.tsx` |
| **Files** | File list/grid, presigned S3 upload, rename, delete, quota | `src/features/files/` | `/files` | `src/features/files/index.ts` | `files.spec.tsx` |
| **Shared** | `apiFetch` transport/SWR cache, query keys, navigation config, Astryx UI wrappers, theme | `src/shared/` + `src/lib/` + `src/components/ui/` | Shared across all routes | `src/shared/*/index.ts` | `frontend-architecture.spec.ts`, `adapters.spec.ts`, `theme.spec.tsx`, `ui-primitives.spec.tsx` |

## 3. Worker & Shared Packages
- **Worker**: `qsystem-packages/apps/worker/src/` (`main.ts`, `worker-runner.ts`) — tests in `apps/worker/test/`.
- **Contracts**: `qsystem-packages/packages/contracts/src/` — tests in `packages/contracts/test/`.
- **Domain Events**: `qsystem-packages/packages/domain-events/src/` — tests in `packages/domain-events/test/`.
