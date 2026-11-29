# Organization, Notifications, Storage, Search, Reporting & Workflow Modules

For concise Level 2 context on the remaining focused backend modules:
- **Organization** (`src/modules/organization/`): Manages `Department` and `User` CRUD/directory. Entry: `index.ts`. Tests: `test/org.spec.ts`.
- **Notifications** (`src/notify/`): Outbox-backed notification delivery (`EMAIL`, `VIBER`, `SOCKET`), SSE stream, and Redis pub-sub fan-out (`RedisSocketGateway`). Entry: `index.ts`. Tests: `test/notify.spec.ts`.
- **Storage / Files** (`src/storage/`): S3/RustFS SigV4 presigned URLs (`sigv4.ts`, no AWS SDK) and `File` metadata CRUD. Entry: `index.ts`. Tests: `test/search-storage.spec.ts`.
- **Search** (`src/search/`): Scoped Meilisearch indexing (`SearchService`, `SearchSyncWorker`). Entry: `index.ts`. Tests: `test/search-storage.spec.ts`.
- **Reporting** (`src/modules/reporting/`): Read-only cross-domain KPIs aggregating Task, CRM, and HRM. Entry: `index.ts`. Tests: `test/production-readiness.spec.ts`.
- **Workflow** (`src/modules/workflow/`): Approval workflow templates and delegation engine. Entry: `index.ts`. Tests: `test/enterprise-workflow-mfa-openapi.spec.ts`.
