import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

function resolveSsoDatabaseUrl() {
  const direct = process.env.SSO_DATABASE_URL?.trim();
  if (direct) return direct;

  const filePath = process.env.SSO_DATABASE_URL_FILE?.trim() || process.env.DATABASE_URL_FILE?.trim();
  if (!filePath) {
    throw new Error('SSO_DATABASE_URL or DATABASE_URL_FILE is required');
  }
  const raw = readFileSync(filePath, 'utf8').trim();
  const url = new URL(raw);
  url.searchParams.set('schema', process.env.SSO_DB_SCHEMA?.trim() || 'sso');
  return url.toString();
}

const [cmd, ...args] = process.argv.slice(2);
if (!cmd) {
  console.error('Usage: node run-with-secret-db.mjs <command> [...args]');
  process.exit(1);
}

const ssoDbUrl = resolveSsoDatabaseUrl();
const res = spawnSync(cmd, args, {
  stdio: 'inherit',
  env: {
    ...process.env,
    SSO_DATABASE_URL: ssoDbUrl,
  },
});

process.exit(res.status ?? 1);
