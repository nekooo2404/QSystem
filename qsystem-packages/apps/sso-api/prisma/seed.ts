import 'dotenv/config';
import argon2 from 'argon2';
import { PrismaClient } from '../src/generated/prisma';

const prisma = new PrismaClient();

async function main() {
  const adminEmail = (process.env.SSO_SEED_ADMIN_EMAIL ?? 'admin@qsystem.vn').trim().toLowerCase();
  const adminPassword = process.env.SSO_SEED_ADMIN_PASSWORD ?? 'Admin@123456';
  const adminHash = await argon2.hash(adminPassword, { type: argon2.argon2id });

  const admin = await prisma.ssoUser.upsert({
    where: { email: adminEmail },
    update: { isAdmin: true, status: 'ACTIVE' },
    create: {
      email: adminEmail,
      emailVerified: true,
      name: 'Quản trị viên SSO',
      passwordHash: adminHash,
      groups: ['sso-admins', 'qsystem-users'],
      isAdmin: true,
      status: 'ACTIVE',
    },
  });

  const qsystemSecret = process.env.SSO_SEED_QSYSTEM_CLIENT_SECRET ?? 'qsystem-dev-sso-secret';
  const qsystemSecretHash = await argon2.hash(qsystemSecret, { type: argon2.argon2id });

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
      redirectUris,
      postLogoutRedirectUris,
      backchannelLogoutUri,
    },
    create: {
      clientId: 'qsystem-web',
      clientSecretHash: qsystemSecretHash,
      name: 'QSystem Enterprise Platform',
      description: 'Hệ thống điều hành doanh nghiệp QSystem (QTask, QHRM, QCRM, QSocial)',
      redirectUris,
      postLogoutRedirectUris,
      backchannelLogoutUri,
      allowedScopes: ['openid', 'profile', 'email', 'groups', 'offline_access'],
      trusted: true,
      active: true,
    },
  });

  console.log(`Seeded SSO admin (${admin.email}) and default OAuth client (qsystem-web).`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
