# Security Policy

## Reporting a Vulnerability

Please **do not** open public GitHub issues for security vulnerabilities.
Report suspected vulnerabilities privately via GitHub Security Advisories or contact the QSystem Security Engineering team directly with:

- Affected component (`api`, `sso-api`, `sso-web`, `web`, `worker`, or `sso-client`)
- Reproduction steps or proof-of-concept
- Potential impact and suggested remediation (if available)

We acknowledge security reports within 24 hours and target critical/P0 patches within 72 hours.

## Core Security Controls

1. **Zero Default Production Credentials:** All production secrets (`sso_master_key`, `sso_client_secret`, `sso_admin_bootstrap_password`, `sso_database_url`, `jwt_secret`, `database_url`, `worker_database_url`) are injected exclusively via Docker Secrets (`*_FILE`). Missing secrets fail startup fast.
2. **Envelope Encryption / KMS:** RSA signing private keys and TOTP MFA secrets are encrypted at rest with AES-256-GCM (or OpenBao/Vault Transit) before hitting PostgreSQL.
3. **Database Least Privilege & RLS:** Runtime services (`api`, `worker`, `sso-api`) never use owner credentials. `sso-api` is confined to DML-only operations inside schema `sso`.
4. **OIDC & Session Hygiene:** Strict PKCE S256, exact `redirect_uri` match, `panva/jose` RS256 verification, refresh token rotation with family reuse detection, and authoritative session absolute/idle timeout enforcement across all token grants.
5. **Admin MFA & Step-Up Auth:** Sensitive admin actions (signing key rotation, client secret rotation, SCIM token creation, MFA reset, admin privilege elevation) require fresh Step-Up verification and honor tenant `requireMfaForAdmins`.
6. **Automated CI Security Gate:** Every push and PR runs Gitleaks secret scanning, `pnpm audit --audit-level=high --prod`, architecture boundary checks, least-privilege Compose policy validation, and real PostgreSQL/Redis integration tests before any deployment can run.
