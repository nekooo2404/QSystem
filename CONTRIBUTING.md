# Contributing to QSystem

## Workflow & Quality Gates

1. Read [AGENTS.md](AGENTS.md) and [docs/architecture/MODULE_MAP.md](docs/architecture/MODULE_MAP.md) before making changes.
2. Create a feature branch from `main` and keep pull requests focused and small.
3. Never commit `.env` files, private keys, or personal local paths.
4. Ensure all local checks pass inside `qsystem-packages/` before opening a PR:
   ```bash
   corepack pnpm check:arch
   corepack pnpm typecheck
   corepack pnpm --filter @qsystem/sso-client test
   corepack pnpm --filter @qsystem/sso-api test
   corepack pnpm --filter api test
   corepack pnpm --filter web test
   ```
5. Every pull request must pass the full **CI Release Gate** (`contracts`, `api`, `worker`, `web`, `sso`, `playwright`, `security`, `containers`). Production deploys to `192.168.1.102` are gated strictly on green `CI` completion on `main`.

## Security & Architecture Rules

- Cross-module backend imports MUST go through `<module>/index.ts`.
- Shared validation schemas live in `@qsystem/contracts`.
- Visible UI text and ARIA labels are written in natural Vietnamese.
- Never weaken PostgreSQL RLS policies, least-privilege DB roles, CSRF checks, or rate limiting.
- Any change to `apps/sso-api`, `packages/sso-client`, `infra/docker-compose.prod.yml`, or `.github/workflows/` requires security review per [.github/CODEOWNERS](.github/CODEOWNERS).
