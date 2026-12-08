# ADR 0005: Enterprise SSO Security Hardening & OIDC Protocol Strategy

- **Status:** Accepted
- **Date:** 2026-12-08
- **Decision Makers:** QSystem Engineering & Security

## Context

Following an Enterprise SSO security audit of QSystem's standalone identity provider (`apps/sso-api`, `apps/sso-web`, `@qsystem/sso-client`), several P0/P1 production blockers were identified:
1. Default credential fallbacks in `docker-compose.prod.yml` and `prisma/seed.ts`.
2. Plaintext storage of RS256 `privateKeyPem` and TOTP `mfaSecret` in PostgreSQL.
3. `sso-api` running under database owner credentials (`rls_owner_url`).
4. Custom low-level JWT parsing/verification instead of a battle-tested JOSE library (`panva/jose`).
5. In-memory ephemeral stores for rate limiting, MFA challenges, and upstream federation state.
6. Gaps in session timeout enforcement during refresh grants, admin MFA enforcement, real Step-Up freshness, Consent state binding, Client DTO hygiene, SSRF DNS rebinding protection, distributed audit hash-chaining, and CI/CD release gating.

## Decisions

### 1. Cryptographic & Secret Management
- **JOSE Library (`panva/jose`):** All JWT signing and verification in both `apps/sso-api` (`JwksService`) and `@qsystem/sso-client` (`verifyRs256JwtWithJose`) now use `panva/jose` with strict `RS256` algorithm allowlisting and explicit rejection of `jku`/`x5u`/`jwk`/`x5c` header injection.
- **KMS Envelope Encryption (`SsoKmsService`):** Every RSA private signing key and TOTP MFA secret is encrypted before persistence using AES-256-GCM with an external Master Key loaded via Docker Secret (`SSO_MASTER_KEY_FILE`) or via OpenBao/HashiCorp Vault Transit (`SSO_KMS_PROVIDER=vault`).
- **Zero Fallback Credentials:** Production startup and seeding fail fast if secrets are absent. Bootstrap admins require immediate password change (`mustChangePassword: true`) and MFA enrollment.

### 2. Least-Privilege Database Role
- `sso-migrate` idempotently provisions `qsystem_sso_runtime` with `REVOKE ALL ON SCHEMA public` and DML-only (`SELECT, INSERT, UPDATE, DELETE`) privileges strictly inside schema `sso`.
- `sso-api` mounts only `sso_database_url` (never `rls_owner_url`), enforced automatically in CI's `Security & Ops Policy Gate`.

### 3. Distributed State, Sessions & Identity Lifecycle
- **Redis (`SsoRedisService`):** Rate limits, MFA challenges, WebAuthn challenges, and cookie-bound upstream federation transactions live in Redis for multi-replica safety.
- **Authoritative Session Validation (`validateActiveSession`):** Enforced uniformly across `resolveSession`, Authorization Code exchange, Refresh Token grant, UserInfo, and Token Introspection so refresh tokens cannot outlive session idle/absolute timeouts.
- **WebAuthn / Passkeys (FIDO2):** Implemented via `@simplewebauthn/server` & `@simplewebauthn/browser` with discoverable credentials, Signal API (`signalUnknownCredential`) cleanup, and `amr: ['webauthn', 'mfa']`.
- **Multi-Tenant SCIM 2.0 & Durable Email Outbox:** Per-tenant hashed `SsoScimToken` credentials + `SsoEmailOutbox` for reliable password reset delivery.

### 4. OIDC Protocol Engine Roadmap (`node-oidc-provider` Evaluation)
- **Current Phase (Production-Ready):** Hardened NestJS OIDC provider using `panva/jose`, strict PKCE S256, RFC 9068 `at+jwt` access tokens, RFC 7662 introspection, RFC 7009 revocation, RFC 8962 back-channel logout, and comprehensive unit + real PG/Redis integration conformance tests.
- **Future Certification Path (OpenID Connect Certified):** If external regulatory certification (e.g., FAPI 2.0, PAR, JAR, DPoP, OpenID Foundation Conformance Suite certification) becomes a business requirement, adopt `oidc-provider` (`panva/node-oidc-provider`) backed by a Prisma/Redis adapter while preserving the existing `SsoUser`, `SsoTenant`, `SsoAuditLog`, `SsoKmsService`, and `@qsystem/sso-client` contracts unchanged.

## Consequences

- **Positive:** Eliminates all P0/P1 audit blockers, enforces least-privilege DB isolation, supports horizontal replicas via Redis + DB advisory locks, and prevents unverified code from reaching production via CI-gated deploys.
- **Operational Requirement:** Deployments must provide Docker secret files (`sso_master_key`, `sso_client_secret`, `sso_admin_bootstrap_password`, `sso_database_url`) and back up `sso_master_key` separately from PostgreSQL backups.
