import 'dotenv/config';
import { readFileSync } from 'node:fs';
import argon2 from 'argon2';
import { PrismaClient } from '../src/generated/prisma';

const prisma = new PrismaClient();

function readSecret(envKey: string, fileEnvKey: string): string | undefined {
  const direct = process.env[envKey]?.trim();
  if (direct) return direct;
  const filePath = process.env[fileEnvKey]?.trim();
  if (filePath) {
    try {
      return readFileSync(filePath, 'utf8').trim() || undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

async function main() {
  const isProd = process.env.NODE_ENV === 'production';

  // P0.1: Zero hardcoded default credentials in production — fail-fast if missing!
  const adminPassword = readSecret('SSO_SEED_ADMIN_PASSWORD', 'SSO_SEED_ADMIN_PASSWORD_FILE');
  const qsystemSecret = readSecret('SSO_SEED_QSYSTEM_CLIENT_SECRET', 'SSO_SEED_QSYSTEM_CLIENT_SECRET_FILE');

  if (isProd && !qsystemSecret) {
    throw new Error(
      'SECURITY ERROR (P0.1): SSO_SEED_QSYSTEM_CLIENT_SECRET(_FILE) is required in production. Refusing to seed with default secret.',
    );
  }

  const defaultTenant = await prisma.ssoTenant.upsert({
    where: { id: 'default' },
    update: { status: 'ACTIVE' },
    create: {
      id: 'default',
      slug: 'default',
      name: 'QSystem Organization',
      status: 'ACTIVE',
      maxConcurrentSessions: 5,
      sessionIdleSeconds: 1800,
      sessionAbsoluteSeconds: 43200,
      adminIdleSeconds: 900,
      requireMfaForAdmins: false,
    },
  });

  const adminEmail = (process.env.SSO_SEED_ADMIN_EMAIL ?? 'admin@qsystem.vn').trim().toLowerCase();
  const existingAdmin = await prisma.ssoUser.findUnique({ where: { email: adminEmail } });

  if (!existingAdmin) {
    if (isProd && !adminPassword) {
      throw new Error(
        'SECURITY ERROR (P0.1): SSO_SEED_ADMIN_PASSWORD(_FILE) is required for initial production admin bootstrap.',
      );
    }
    const resolvedAdminPw = adminPassword ?? 'DevOnly#ChangeMe123';
    const adminHash = await argon2.hash(resolvedAdminPw, { type: argon2.argon2id });
    await prisma.ssoUser.create({
      data: {
        tenantId: defaultTenant.id,
        email: adminEmail,
        emailVerified: true,
        name: 'Quản trị viên SSO',
        passwordHash: adminHash,
        groups: ['sso-admins', 'qsystem-users'],
        ssoRole: 'SSO_SUPER_ADMIN',
        isAdmin: true,
        status: 'ACTIVE',
        mustChangePassword: isProd,
      },
    });
    console.log(`Bootstrapped initial SSO Super Admin (${adminEmail}).`);
  } else {
    await prisma.ssoUser.update({
      where: { id: existingAdmin.id },
      data: { isAdmin: true, ssoRole: 'SSO_SUPER_ADMIN', status: 'ACTIVE', tenantId: defaultTenant.id },
    });
  }

  const resolvedClientSecret = qsystemSecret ?? 'dev-only-local-client-secret';
  const qsystemSecretHash = await argon2.hash(resolvedClientSecret, { type: argon2.argon2id });

  const extraRedirects = (process.env.SSO_SEED_REDIRECT_URIS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const redirectUris = Array.from(
    new Set([
      'http://localhost:3000/api/auth/sso/callback',
      'http://localhost:3000/auth/sso/callback',
      'http://localhost:3001/auth/sso/callback',
      'https://192.168.1.102/api/auth/sso/callback',
      'https://103.75.185.136/api/auth/sso/callback',
      'https://qsystem.is-local.org/api/auth/sso/callback',
      ...extraRedirects,
    ]),
  );
  const postLogoutRedirectUris = [
    'http://localhost:3000/login',
    'https://192.168.1.102/login',
    'https://103.75.185.136/login',
    'https://qsystem.is-local.org/login',
  ];
  const backchannelLogoutUri =
    process.env.SSO_SEED_QSYSTEM_BACKCHANNEL_URI?.trim() ||
    'http://api:3001/auth/sso/backchannel-logout';

  await prisma.ssoClient.upsert({
    where: { clientId: 'qsystem-web' },
    update: {
      active: true,
      clientSecretHash: qsystemSecretHash,
      redirectUris,
      postLogoutRedirectUris,
      backchannelLogoutUri,
    },
    create: {
      clientId: 'qsystem-web',
      clientSecretHash: qsystemSecretHash,
      name: 'QSystem Enterprise Platform',
      description: 'Hệ thống điều hành doanh nghiệp QSystem (QTask, QHRM, QCRM, QSocial)',
      ownerEmail: adminEmail,
      tenantId: defaultTenant.id,
      allowedTenants: [defaultTenant.id],
      redirectUris,
      postLogoutRedirectUris,
      backchannelLogoutUri,
      allowedGrantTypes: ['authorization_code', 'refresh_token'],
      allowedScopes: ['openid', 'profile', 'email', 'groups', 'offline_access'],
      allowedAudiences: ['qsystem-web', 'qsystem-api'],
      mfaPolicy: 'OPTIONAL',
      trusted: true,
      active: true,
    },
  });

  console.log(`Seeded tenant (${defaultTenant.slug}) and client (qsystem-web).`);

  // Sync existing QSystem users (public.users) into sso.sso_users preserving Argon2 password_hash.
  const tableCheck = await prisma.$queryRaw<Array<{ reg: string | null }>>`
    SELECT to_regclass('public.users')::text AS reg
  `;
  if (tableCheck[0]?.reg) {
    const qUsers = await prisma.$queryRaw<
      Array<{
        id: string;
        email: string;
        name: string;
        avatar_url: string | null;
        password_hash: string;
        role: string;
        status: string;
      }>
    >`
      SELECT id, email, name, avatar_url, password_hash, role::text AS role, status
      FROM public.users
    `;

    let synced = 0;
    for (const u of qUsers) {
      const normalizedEmail = u.email?.trim().toLowerCase();
      if (!normalizedEmail) continue;
      const isDirector = u.role === 'DIRECTOR';
      const ssoStatus = u.status === 'ACTIVE' ? 'ACTIVE' : 'DISABLED';
      const existing = await prisma.ssoUser.findUnique({ where: { email: normalizedEmail } });
      if (!existing) {
        await prisma.ssoUser.create({
          data: {
            tenantId: defaultTenant.id,
            email: normalizedEmail,
            emailVerified: true,
            name: u.name || normalizedEmail.split('@')[0],
            avatarUrl: u.avatar_url,
            externalId: u.id,
            passwordHash: u.password_hash,
            groups: ['qsystem-users', u.role.toLowerCase()],
            ssoRole: isDirector ? 'SSO_SUPER_ADMIN' : 'SSO_USER',
            isAdmin: isDirector,
            status: ssoStatus,
          },
        });
      } else {
        await prisma.ssoUser.update({
          where: { id: existing.id },
          data: {
            name: u.name || existing.name,
            externalId: existing.externalId ?? u.id,
            ...(existing.passwordHash ? {} : { passwordHash: u.password_hash }),
            ...(ssoStatus === 'DISABLED' ? { status: 'DISABLED', disabledAt: new Date() } : {}),
          },
        });
      }
      synced += 1;
    }
    console.log(`Synced ${synced} QSystem user(s) from public.users into sso.sso_users.`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
