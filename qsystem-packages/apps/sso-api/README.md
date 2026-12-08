# `@qsystem/sso-api`

Standalone OIDC / OAuth 2.0 Identity Provider for QSystem and any connected web applications.

## Endpoints
- `GET /.well-known/openid-configuration` — OIDC Discovery
- `GET /.well-known/jwks.json` — RS256 JWKS public keys
- `GET /oauth/authorize` — Authorization Code + PKCE S256
- `POST /oauth/token` — `authorization_code` + `refresh_token` rotation with reuse detection
- `GET /oauth/userinfo` — OIDC UserInfo
- `POST /oauth/revoke` — Token revocation
- `GET|POST /oauth/logout` — RP-Initiated Logout + Back-Channel Logout fan-out
- `/sso/auth/*`, `/sso/account/*` — Login, MFA TOTP, password, active sessions
- `/sso/federation/:provider/*` — Upstream Google & Microsoft OIDC federation
- `/sso/admin/*` — Admin CRUD for OAuth Clients, Users, Active Sessions, Audit Logs

## Setup
```bash
cp .env.example .env
corepack pnpm --filter @qsystem/sso-api db:generate
corepack pnpm --filter @qsystem/sso-api db:push
corepack pnpm --filter @qsystem/sso-api db:seed
corepack pnpm --filter @qsystem/sso-api dev
```
