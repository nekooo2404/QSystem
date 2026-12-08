# Enterprise SSO — Disaster Recovery, Key Rotation & UAT Runbook

## 1. Emergency Signing Key Compromise Runbook

If a signing key or KMS key is suspected of compromise:

1. **Authenticate as `SSO_SUPER_ADMIN`** with MFA/Passkey and complete **Step-Up Authentication** at `/sso-portal/account`.
2. **Trigger Emergency Rotation** via Admin Console (`/sso-portal/admin` → **Khóa ký** → **Xoay khóa KHẨN CẤP**) or API:
   ```bash
   POST /sso/admin/keys/emergency-rotate
   ```
   This generates a new KMS-encrypted RS256 key (`K_new`), marks it primary, and **immediately retires all prior keys** from `/.well-known/jwks.json`.
3. **Flush JWKS Caches / Force Re-Auth:** All relying parties (`@qsystem/sso-client`) refresh JWKS on unknown `kid` and reject tokens signed by compromised keys immediately.
4. **Rotate KMS Master Key (if host/secret compromised):**
   - Generate new 32-byte key: `openssl rand -hex 32 > secrets/sso_master_key.new`
   - Deploy with OpenBao/Vault Transit or re-encrypt active rows during maintenance window, then replace `secrets/sso_master_key`.
5. **Verify Audit Trail Integrity:** Run `GET /sso/admin/audit-logs/verify` and export CSV/JSON evidence via `GET /sso/admin/audit-logs/export?format=json`.

## 2. Break-Glass Emergency Access Procedure

QSystem enforces SSO-Primary login (`SSO_ENFORCED=true`) with Independent Application Sessions:
- Existing user sessions in `apps/api` continue working even during an SSO outage.
- Only accounts explicitly listed in `BREAK_GLASS_EMAILS` may authenticate via local `POST /api/auth/login` when SSO is unreachable.
- **Operational Controls:**
  - Store break-glass credentials in a sealed password vault with split custody.
  - Monitor `LOGIN_SUCCESS` audit events for break-glass emails as **HIGH** severity alerts.
  - Rotate break-glass passwords after every emergency activation or quarterly drill.

## 3. Database Backup & Restore Drill (Including `sso` Schema)

1. Run scheduled backup (`qsystem-packages/scripts/ops/pg-backup.sh`) — captures both `public` and `sso` schemas.
2. Store `secrets/sso_master_key` in a **separate encrypted vault** from PostgreSQL dumps (a DB dump alone cannot decrypt `SsoSigningKey.privateKeyPem` or `SsoUser.mfaSecret`).
3. Monthly restore drill (`qsystem-packages/scripts/ops/pg-restore-drill.sh`):
   - Restore dump to isolated PostgreSQL instance.
   - Re-run `sso-migrate` (`provision-sso-role.mjs`) to verify `qsystem_sso_runtime` permissions.
   - Verify `GET /health/ready` returns `{"status":"ready","redis":"connected"}` and `GET /sso/admin/audit-logs/verify` returns `{"valid":true}`.

## 4. UAT & Pilot Rollout Checklist (Day 61–90)

| # | Verification Scenario | Expected Outcome |
|---|---|---|
| 1 | Login via QSystem `/login` → OIDC PKCE → `/sso-portal/login` | Redirects seamlessly to `/ ?muc=tong-quan` with `httpOnly` independent app session |
| 2 | Register & login with FIDO2 Passkey on `/sso-portal/account` & `/sso-portal/login` | Passwordless login succeeds (`amr: ["webauthn", "mfa"]`); deleted credential triggers Signal API cleanup |
| 3 | Enroll TOTP MFA & verify DB row `sso.sso_users.mfa_secret` | Stored value begins with `enc:v1:` (never plaintext Base32) |
| 4 | Admin sensitive mutation (`rotate-secret`, `keys/rotate`) without fresh Step-Up | Blocked with `403 STEP_UP_REQUIRED`; succeeds after `/sso/account/step-up` |
| 5 | Tenant with `requireMfaForAdmins=true` + password-only admin login | Blocked with `403 ADMIN_MFA_REQUIRED` |
| 6 | Idle-expired SSO session attempts `grant_type=refresh_token` | Rejected with `400 invalid_grant` |
| 7 | Single Logout (`/oauth/logout`) | Revokes SSO session + dispatches signed `logout+jwt` back-channel logout to `api` |
| 8 | SCIM 2.0 Joiner/Mover/Leaver (`POST/PATCH/DELETE /scim/v2/Users`) | Scoped strictly to token's `tenantId`; deactivation immediately kills all sessions & refresh tokens |
| 9 | Least-privilege DB role check (`qsystem_sso_runtime`) | Cannot execute DDL or query `public.users`; `sso-api` serves traffic normally |
| 10 | Security Dashboard, Access Review & Audit CSV/JSON export | Loads KPIs, exports logs, and `verifyIntegrity()` confirms intact hash-chain |
