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

  await prisma.ssoClient.upsert({
    where: { clientId: 'qsystem-web' },
    update: { active: true },
    create: {
      clientId: 'qsystem-web',
      clientSecretHash: qsystemSecretHash,
      name: 'QSystem Enterprise Platform',
      description: 'Hệ thống điều hành doanh nghiệp QSystem (QTask, QHRM, QCRM, QSocial)',
      redirectUris: [
        'http://localhost:3000/api/auth/sso/callback',
        'http://localhost:3000/auth/sso/callback',
        'http://localhost:4000/auth/sso/callback',
      ],
      postLogoutRedirectUris: ['http://localhost:3000/login'],
      backchannelLogoutUri: 'http://localhost:3001/auth/sso/backchannel-logout',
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
