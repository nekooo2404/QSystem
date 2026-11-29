# IAM Module

## Responsibility
Authentication, JWT + httpOnly refresh token rotation, session management, MFA TOTP, OIDC SSO provider configuration, and RBAC+ABAC policy evaluation.

## Entry Points
- Public API: `src/iam/index.ts`
- NestJS Module: `src/iam/iam.module.ts`
- HTTP Controller: `src/iam/iam.controller.ts` (`/auth/*`, `/me`, `/me/password`, `/me/avatar`, `/api/v1/auth/sso/providers`)

## Public API
- `IamModule`, `IamService`, `JwtAuthGuard`, `Public`, `CurrentUser`, `type RequestViewer`
- `execRedisCommands`, `mfa-totp`, `policy-engine`, `sso-oidc`

## Dependencies
- Shared kernel: `prisma/`, `common/audit.service.ts`

## Owned Data
- `RefreshToken`, `RateLimitHit`, auth entries in `AuditLog`

## Business Rules
- Refresh tokens rotate on every `/auth/refresh`; reuse of a revoked token invalidates the token family.
- Password hashing uses Argon2; failed logins are rate-limited via Redis/PostgreSQL.

## Security Constraints
- `JwtAuthGuard` is applied globally; only routes decorated with `@Public()` are unauthenticated.
- Refresh token MUST remain `httpOnly` cookie; access token MUST stay memory-only on web clients.

## Tests
- `apps/api/test/iam.spec.ts`
- `apps/api/test/security-hardening.spec.ts`
- `apps/api/test/enterprise-workflow-mfa-openapi.spec.ts`

## Related Modules
- `common/abilities.factory.ts` (resolves `ScopeViewer` for all business modules)
- `modules/organization/` (owns `User` and `Department`)
