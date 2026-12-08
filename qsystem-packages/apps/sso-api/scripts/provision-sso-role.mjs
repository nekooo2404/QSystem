import { readFileSync } from 'node:fs';
import { PrismaClient } from '../src/generated/prisma/index.js';

/**
 * Idempotently provisions the least-privilege PostgreSQL role `qsystem_sso_runtime` (P0.3):
 * - Allowed: USAGE on schema `sso`, SELECT/INSERT/UPDATE/DELETE on all tables in schema `sso`
 * - Denied: DDL (CREATE/DROP/ALTER), access to `public.*` business tables, superuser
 *
 * Uses the owner connection (`DATABASE_URL_FILE` / `SSO_DATABASE_URL`) during `sso-migrate`
 * and extracts the runtime password from `SSO_RUNTIME_DATABASE_URL_FILE` (`sso_database_url`).
 */
async function main() {
  const runtimeUrlFile = process.env.SSO_RUNTIME_DATABASE_URL_FILE?.trim();
  const runtimeUrlRaw =
    process.env.SSO_RUNTIME_DATABASE_URL?.trim() ||
    (runtimeUrlFile ? readFileSync(runtimeUrlFile, 'utf8').trim() : '');

  if (!runtimeUrlRaw) {
    console.log('SSO_RUNTIME_DATABASE_URL(_FILE) not set; skipping least-privilege role provisioning.');
    return;
  }

  const parsed = new URL(runtimeUrlRaw);
  const roleName = decodeURIComponent(parsed.username || 'qsystem_sso_runtime');
  const rolePassword = decodeURIComponent(parsed.password || '');
  const schema = parsed.searchParams.get('schema') || 'sso';

  if (!/^[a-z_][a-z0-9_]*$/i.test(roleName) || !/^[a-z_][a-z0-9_]*$/i.test(schema)) {
    throw new Error('Invalid SQL identifier for SSO runtime role or schema');
  }
  if (!rolePassword) {
    throw new Error('SSO runtime database URL must include a password');
  }

  const escapedPw = rolePassword.replace(/'/g, "''");
  const prisma = new PrismaClient();
  try {
    await prisma.$executeRawUnsafe(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${roleName}') THEN
          CREATE ROLE "${roleName}" LOGIN PASSWORD '${escapedPw}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
        ELSE
          ALTER ROLE "${roleName}" WITH LOGIN PASSWORD '${escapedPw}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
        END IF;
      END
      $$;
    `);
    await prisma.$executeRawUnsafe(`REVOKE ALL ON SCHEMA public FROM "${roleName}"`);
    await prisma.$executeRawUnsafe(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM "${roleName}"`);
    await prisma.$executeRawUnsafe(`GRANT USAGE ON SCHEMA "${schema}" TO "${roleName}"`);
    await prisma.$executeRawUnsafe(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "${schema}" TO "${roleName}"`,
    );
    await prisma.$executeRawUnsafe(
      `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA "${schema}" TO "${roleName}"`,
    );
    await prisma.$executeRawUnsafe(
      `ALTER DEFAULT PRIVILEGES IN SCHEMA "${schema}" GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "${roleName}"`,
    );
    console.log(`Provisioned least-privilege DB role "${roleName}" scoped strictly to schema "${schema}".`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
