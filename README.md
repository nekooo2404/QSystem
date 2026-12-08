# QSystem — Enterprise Operations & Identity Platform

QSystem is an enterprise operations platform (**QTask**, **QHRM**, **QCRM**, **QSocial**, **Files**, **Notifications**, **Reporting**, **Workflow**) paired with a hardened **Enterprise SSO / OIDC Identity Provider** (`apps/sso-api`, `apps/sso-web`, `@qsystem/sso-client`).

## Architecture Highlights

- **Modular Monolith + Strict PostgreSQL RLS:** `apps/api` runs under the least-privilege `qsystem_app` database role with tenant/user Row-Level Security policies; `apps/worker` runs under `qsystem_worker`.
- **Enterprise SSO (`apps/sso-api` + `apps/sso-web`):**
  - OAuth 2.0 / OIDC Authorization Code + PKCE S256, `panva/jose` RS256 JWKS signing & verification, Back-Channel Single Logout (RFC 8962), Token Introspection (RFC 7662), Token Revocation (RFC 7009).
  - **KMS Envelope Encryption (AES-256-GCM / OpenBao-Vault Transit):** Private signing keys and TOTP MFA secrets are never stored plaintext in PostgreSQL.
  - **Least-Privilege DB Role (`qsystem_sso_runtime`):** DML-only access scoped strictly to schema `sso`; zero DDL and zero access to `public.*`.
  - **FIDO2 Passkeys / WebAuthn + TOTP MFA + Step-Up Auth:** Phishing-resistant authentication and fresh step-up verification for sensitive admin mutations.
  - **Redis-Backed Distributed State:** Multi-replica rate limiting, MFA/WebAuthn challenges, and cookie-bound upstream federation state.
  - **Tamper-Evident Audit Hash-Chain + Multi-Tenant SCIM 2.0 + HMAC Webhooks.**
- **Zero-JS-Token Browser Auth:** `httpOnly` session cookies with CSRF double-guard (`Origin` + `X-Requested-With`), independent application sessions, and audited Break-Glass emergency access.

## Repository Structure

```text
qsystem-packages/
  apps/
    api/          # NestJS Modular Monolith (PostgreSQL 16 RLS, Redis, Meilisearch, S3)
    worker/       # Background job & outbox processor
    web/          # Next.js 15 + Astryx + StyleX web platform
    sso-api/      # Enterprise OIDC/OAuth2/SCIM/WebAuthn Identity Provider
    sso-web/      # SSO Login, Consent, Account & Admin Security Console
  packages/
    contracts/      # Shared Zod schemas & HTTP contracts
    domain-events/  # Typed domain event envelopes
    sso-client/     # Reusable OIDC/PKCE/JWKS client library (panva/jose)
  infra/          # Production Docker Compose & reverse-proxy templates
docs/
  architecture/   # System overview, module map, dependency rules, ADRs
  ops/            # Production operations, Go-Live & SSO DR/UAT runbooks
```

## Quick Commands (inside `qsystem-packages/`)

```bash
corepack pnpm install --frozen-lockfile
corepack pnpm check:arch                 # Architecture boundary & circular dependency gate
corepack pnpm typecheck                  # TypeScript verification across workspaces
corepack pnpm --filter @qsystem/sso-client test
corepack pnpm --filter @qsystem/sso-api test
corepack pnpm --filter api test
corepack pnpm --filter web test
corepack pnpm build
```

## Documentation

- Architecture Overview: [docs/architecture/OVERVIEW.md](docs/architecture/OVERVIEW.md)
- Module Map: [docs/architecture/MODULE_MAP.md](docs/architecture/MODULE_MAP.md)
- Enterprise SSO ADR: [docs/architecture/adr/0005-enterprise-sso-architecture.md](docs/architecture/adr/0005-enterprise-sso-architecture.md)
- Production Operations: [docs/ops/PRODUCTION_OPERATIONS.md](docs/ops/PRODUCTION_OPERATIONS.md)
- SSO DR & UAT Runbook: [docs/ops/SSO_DR_AND_UAT_RUNBOOK.md](docs/ops/SSO_DR_AND_UAT_RUNBOOK.md)
- Security Policy: [SECURITY.md](SECURITY.md)
- Contributing Guide: [CONTRIBUTING.md](CONTRIBUTING.md)
