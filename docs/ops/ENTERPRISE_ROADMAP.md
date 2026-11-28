# QSystem Senior / Enterprise Upgrade Roadmap

Trạng thái đối chiếu theo từng giai đoạn ưu tiên (**P0 → P3**).

## P0 — Sprint 1: Release Blockers
- [x] **CI/CD toàn hệ thống & cố định timezone (`TZ=UTC`)**: `.github/workflows/ci.yml` kiểm thử đầy đủ `contracts`, `@qsystem/domain-events`, `api`, `worker`, `web`, `playwright`, `security`, `containers` (gồm cả `qsystem-worker`), cố định `TZ: UTC`.
- [x] **Aggregate & phân quyền bảng lương**: Migration `20261129050000_payroll_security_definer_totals` (`app_recompute_payroll_period_totals`), bảo vệ `inputSnapshot`, state machine một chiều `DRAFT -> FINALIZED -> PAID`, field-level `totalsScope` (`COMPANY`/`DEPARTMENT`/`SELF`).
- [x] **Hardening Idempotency**: Opt-in `@Idempotent()`, loại trừ toàn bộ `/auth/*`, từ chối `anonymous`, lọc trường nhạy cảm trước khi lưu replay.
- [x] **WebSocket RLS regressions**: `social-chat.gateway.ts` dùng `prisma.forIdentity(viewer.id)` cho `chat:join` và `chat:typing`.
- [ ] **Branch protection trên GitHub**: Cần bật thủ công tại *GitHub Repo → Settings → Branches → `main`* (bắt buộc status check `Release gate`, cấm force-push, yêu cầu review PR).
- [ ] **Chạy lại toàn bộ test suite trên PostgreSQL 16 thật**: Xác nhận xanh toàn bộ sau khi push lên GitHub Actions (hoặc chạy local khi mở Docker Desktop).

## P1 — Sprint 2: Correctness & Reliability
- [x] **Proxy API v1 & OpenAPI 3.1**: Sửa thứ tự rewrite `/api/v1/:path*` trước `/api/:path*` trong `apps/web/next.config.mjs`; hoàn thiện OpenAPI 3.1 (`GET /api/v1/openapi.json`) với đầy đủ routes v1 (DLQ, Payroll scoped, Workflow, SSO, Observability) và canonical schemas (`MoneyVnd`, `IsoDateUtc`, `PayrollPeriodStatus`, `PayrollTotalsScope`).
- [x] **Đồng bộ pagination FE/BE**: Cursor pagination `{ items, pageInfo }` đồng bộ qua `crm.adapter.ts` và `CrmCustomers.tsx`.
- [x] **Sửa KPI Dashboard**: Tách KPI tổng hợp từ API khỏi danh sách preview `.slice()`, hiển thị `—` + trạng thái lỗi & nút thử lại khi API lỗi (không hiển thị giả `0 đ`).
- [x] **Outbox & Worker recovery**: Fencing token `lockedBy = leaseToken`, lease heartbeat, fail-closed `NO_HANDLER_REGISTERED -> DEAD`, dedup key, DLQ inspect/retry cho `DIRECTOR`.
- [x] **Integration test theo phạm vi phân quyền (PostgreSQL thật)**: `enterprise-golive-authz-payroll.integration.spec.ts`, `enterprise-golive-outbox-contracts.integration.spec.ts`, và `migration-upgrade-test.sh`.
- [ ] **Chuẩn hóa toàn bộ tiền tệ/ngày/trạng thái & OpenAPI spec**: Tiếp tục rà soát các module cũ chưa về chuẩn integer VND / ISO UTC / OpenAPI schema.

## P2 — Sprint 3–4: Enterprise Foundation
- [x] **Permission Engine (RBAC + ABAC 5 lớp)**: `apps/api/src/modules/iam/policy-engine.ts` + cross-instance viewer revocation qua `CacheService`.
- [x] **Observability tập trung**: Fail-closed `/metrics` (`METRICS_AUTH_TOKEN_FILE`), `prometheus.yml`, `alerts.yml` (SLO Mục 8.3), `otel-collector.yml`, `docker-compose.observability.yml`.
- [x] **Backup / Restore automation**: `scripts/ops/pg-backup.sh` & `scripts/ops/pg-restore-drill.sh` (SHA-256, RPO 5m / RTO 30m).
- [x] **Bộ kịch bản Benchmark 100–500 VU**: `scripts/perf/seed-perf-dataset.mjs`, `k6-load-test.js`, `ws-load-test.mjs` *(cần chạy thực tế trên staging/Docker để xuất báo cáo p95/p99 & EXPLAIN ANALYZE)*.
- [x] **Workflow Engine**: `apps/api/src/modules/workflow/workflow-engine.ts` hỗ trợ luồng phê duyệt đa cấp theo ngưỡng tiền/ngày (`LEAVE_REQUEST`, `EXPENSE_CLAIM`, `PAYROLL_APPROVAL`, `CONTRACT_APPROVAL`), separation of duties, ủy quyền (`delegation`), và endpoint `GET /api/v1/workflow/templates`.
- [x] **Enterprise SSO / MFA primitives**: `apps/api/src/modules/iam/mfa-totp.ts` (RFC 6238 TOTP + constant-time verify + recovery codes SHA-256) và `apps/api/src/modules/iam/sso-oidc.ts` (OIDC + PKCE S256 + `GET /api/v1/auth/sso/providers`).
- [ ] **UAT theo từng phân hệ**: HR, Manager, Sales, Director ký xác nhận theo `docs/ops/GO_LIVE_CHECKLIST.md`.

## P3 — Giai đoạn mở rộng (khi có nhu cầu & bằng chứng tải)
- [ ] **Multi-tenancy (SaaS)**: Bật `tenant_id` trên toàn bộ RLS policy & tenant switcher khi mở rộng SaaS.
- [ ] **Scale API & Worker độc lập**: Horizontal scaling nhiều replica `api` + `worker` với Redis pub/sub & rate limiter.
- [ ] **PostgreSQL Read Replicas**: Tách truy vấn báo cáo/dashboard khi có bằng chứng DB quá tải.
- [ ] **Fastify PoC hoặc Rust Worker**: Chỉ triển khai khi profile thực tế chỉ ra CPU bottleneck ở HTTP/worker.
