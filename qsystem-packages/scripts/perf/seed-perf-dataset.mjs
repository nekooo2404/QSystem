/**
 * Realistic Multi-Department, Multi-Role Benchmark Dataset Seeder (Section 8.2)
 *
 * Seeds:
 *   - 6 departments (Engineering, Sales, HRM, Finance, Operations, Executive)
 *   - 60 users (~70% EMPLOYEE, ~20% MANAGER, ~10% DIRECTOR) across all departments
 *   - 300 QTask records (mixed statuses, overdue, completedAt, assignees)
 *   - 150 CRM Customers + 120 Opportunities/Deals + 120 Contacts (exercises cursor pagination)
 *   - 60 HRM Employee Profiles + 60 Active Contracts + 180 Attendance Records
 *   - 40 QSocial Posts + 80 Messenger Conversations (1-1 & group) + 400 Messages
 *
 * Outputs `scripts/perf/.perf-users.json` with credentials & metadata so k6 and
 * WebSocket load tests assign DISTINCT user identities per VU instead of
 * recycling 1–3 accounts.
 *
 * Usage:
 *   node scripts/perf/seed-perf-dataset.mjs              # seed dataset (idempotent)
 *   node scripts/perf/seed-perf-dataset.mjs --cleanup    # remove all perf-* data
 *
 * Env:
 *   PERF_USER_COUNT=60 (default 60; supports up to 500)
 *   PERF_PASSWORD=PerfBench!2026
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const apiDir = path.resolve(process.cwd(), 'apps/api');
const { PrismaClient } = require(path.join(apiDir, 'node_modules/@prisma/client'));
const argon2 = require(path.join(apiDir, 'node_modules/argon2'));

// Load apps/api/.env if DATABASE_URL not already set
if (!process.env.DATABASE_URL) {
  const envPath = path.join(apiDir, '.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
      }
    }
  }
}

const prisma = new PrismaClient();
const PERF_TAG = 'perf-bench';
const PERF_PASSWORD = process.env.PERF_PASSWORD || 'PerfBench!2026';
const USER_COUNT = Math.max(12, Math.min(500, Number(process.env.PERF_USER_COUNT || 60)));
const MANIFEST_PATH = path.resolve(process.cwd(), 'scripts/perf/.perf-users.json');

const DEPARTMENTS = [
  { key: 'eng', name: 'Perf-Engineering', type: 'ENGINEERING' },
  { key: 'sales', name: 'Perf-Sales', type: 'SALES' },
  { key: 'hrm', name: 'Perf-HRM', type: 'HR' },
  { key: 'fin', name: 'Perf-Finance', type: 'FINANCE' },
  { key: 'ops', name: 'Perf-Operations', type: 'OPERATIONS' },
  { key: 'exec', name: 'Perf-Executive', type: 'GENERAL' },
];

async function cleanup() {
  console.log('Cleaning up perf-bench dataset...');
  const perfUsers = await prisma.user.findMany({
    where: { email: { startsWith: `${PERF_TAG}-` } },
    select: { id: true },
  });
  const userIds = perfUsers.map((u) => u.id);

  const perfDepts = await prisma.department.findMany({
    where: { name: { startsWith: 'Perf-' } },
    select: { id: true },
  });
  const deptIds = perfDepts.map((d) => d.id);

  if (userIds.length > 0) {
    await prisma.socialMessage.deleteMany({ where: { senderId: { in: userIds } } });
    await prisma.socialConversationMember.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.socialConversation.deleteMany({ where: { createdById: { in: userIds } } });
    await prisma.socialPost.deleteMany({ where: { authorId: { in: userIds } } });
    await prisma.crmContact.deleteMany({ where: { ownerId: { in: userIds } } });
    await prisma.crmDeal.deleteMany({ where: { ownerId: { in: userIds } } });
    await prisma.crmCustomer.deleteMany({ where: { ownerId: { in: userIds } } });
    await prisma.task.deleteMany({
      where: {
        OR: [
          { ownerId: { in: userIds } },
          { assigneeId: { in: userIds } },
          { departmentId: { in: deptIds } },
        ],
      },
    });
    await prisma.attendanceRecord.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.hrmContract.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.hrmEmployeeProfile.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.department.updateMany({
      where: { id: { in: deptIds } },
      data: { managerId: null },
    });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }
  if (deptIds.length > 0) {
    await prisma.department.deleteMany({ where: { id: { in: deptIds } } });
  }
  if (fs.existsSync(MANIFEST_PATH)) {
    fs.unlinkSync(MANIFEST_PATH);
  }
  console.log(`Cleanup complete (${userIds.length} users, ${deptIds.length} departments removed).`);
}

function roleForIndex(i) {
  // Realistic enterprise distribution: 10% DIRECTOR, 20% MANAGER, 70% EMPLOYEE
  const slot = i % 10;
  if (slot === 0) return 'DIRECTOR';
  if (slot <= 2) return 'MANAGER';
  return 'EMPLOYEE';
}

async function seed() {
  const startedAt = Date.now();
  await cleanup();

  console.log(`Seeding realistic perf dataset (${USER_COUNT} users across ${DEPARTMENTS.length} departments)...`);
  const passwordHash = await argon2.hash(PERF_PASSWORD);

  // 1. Departments
  const createdDepts = [];
  for (const d of DEPARTMENTS) {
    const row = await prisma.department.create({ data: { name: d.name, type: d.type } });
    createdDepts.push({ ...d, id: row.id });
  }

  // 2. Users (distributed across all 6 departments)
  const users = [];
  for (let i = 0; i < USER_COUNT; i += 1) {
    const role = roleForIndex(i);
    const dept = createdDepts[i % createdDepts.length];
    const email = `${PERF_TAG}-${role.toLowerCase()}-${String(i + 1).padStart(3, '0')}@qsystem.local`;
    const name = `Perf ${role} ${String(i + 1).padStart(3, '0')} (${dept.key.toUpperCase()})`;
    const user = await prisma.user.create({
      data: {
        email,
        name,
        passwordHash,
        role,
        departmentId: dept.id,
        status: 'ACTIVE',
        jobTitle: role === 'DIRECTOR' ? 'Giám đốc khối' : role === 'MANAGER' ? 'Trưởng phòng' : 'Chuyên viên',
      },
    });
    users.push({
      id: user.id,
      email,
      password: PERF_PASSWORD,
      role,
      departmentId: dept.id,
      departmentName: dept.name,
      name,
    });
  }

  // Assign a MANAGER as each department's manager
  for (const dept of createdDepts) {
    const mgr = users.find((u) => u.departmentId === dept.id && u.role === 'MANAGER')
      ?? users.find((u) => u.role === 'DIRECTOR');
    if (mgr) {
      await prisma.department.update({ where: { id: dept.id }, data: { managerId: mgr.id } });
    }
  }

  const managersAndDirectors = users.filter((u) => u.role !== 'EMPLOYEE');

  // 3. HRM Profiles, Contracts & Attendance
  const todayStr = new Date().toISOString().slice(0, 10);
  await prisma.hrmEmployeeProfile.createMany({
    data: users.map((u, i) => ({
      userId: u.id,
      employeeCode: `PERF-${String(i + 1).padStart(4, '0')}`,
      hireDate: new Date(Date.UTC(2022 + (i % 4), i % 12, 1)),
      dependentsCount: i % 3,
    })),
    skipDuplicates: true,
  });

  await prisma.hrmContract.createMany({
    data: users.map((u, i) => ({
      userId: u.id,
      contractNo: `HD-PERF-${String(i + 1).padStart(4, '0')}`,
      type: i % 5 === 0 ? 'PROBATION' : i % 2 === 0 ? 'INDEFINITE' : 'FIXED_TERM',
      status: 'ACTIVE',
      startDate: new Date(Date.UTC(2024, i % 12, 1)),
      endDate: i % 2 === 0 ? null : new Date(Date.UTC(2027, i % 12, 1)),
      baseSalaryVnd: 15_000_000 + (i % 10) * 2_000_000,
      allowanceVnd: 1_500_000,
      createdById: managersAndDirectors[0].id,
    })),
    skipDuplicates: true,
  });

  await prisma.attendanceRecord.createMany({
    data: users.map((u, i) => ({
      userId: u.id,
      date: todayStr,
      checkInAt: new Date(),
      lateMinutes: i % 5 === 0 ? 12 : 0,
      status: i % 5 === 0 ? 'Đi muộn' : 'Đúng giờ',
    })),
    skipDuplicates: true,
  });

  // 4. Tasks (2500 tasks across departments & assignees for 500 users)
  const statuses = ['Cần làm', 'Đang làm', 'Chờ duyệt', 'Hoàn thành'];
  const priorities = ['LOW', 'NORMAL', 'HIGH'];
  const taskCount = Math.max(300, USER_COUNT * 5);
  const taskRows = [];
  for (let i = 0; i < taskCount; i += 1) {
    const assignee = users[i % users.length];
    const status = statuses[i % statuses.length];
    const isDone = status === 'Hoàn thành';
    const dayOffset = (i % 40) - 15;
    const dueDate = new Date(Date.now() + dayOffset * 86_400_000).toISOString().slice(0, 10);
    taskRows.push({
      code: `PERF-T${String(i + 1).padStart(4, '0')}`,
      title: `Perf Task #${i + 1} — ${assignee.departmentName}`,
      what: `Benchmark task for load testing (${assignee.email})`,
      who: assignee.name,
      when: dueDate,
      where: assignee.departmentName,
      ownerId: assignee.id,
      assigneeId: assignee.id,
      assigneeName: assignee.name,
      departmentId: assignee.departmentId,
      dueDate,
      status,
      completedAt: isDone ? new Date(Date.now() - (i % 90) * 86_400_000) : null,
      priority: priorities[i % priorities.length],
    });
  }
  await prisma.task.createMany({ data: taskRows, skipDuplicates: true });

  // 5. CRM Customers (150), Deals (120), Contacts (120) -> exercises cursor pagination > 50
  const crmStages = ['Tiềm năng', 'Đang chăm sóc', 'Đàm phán', 'Mới'];
  const crmSegments = ['enterprise', 'individual'];
  const crmIndustries = ['Công nghệ', 'Tài chính', 'Sản xuất', 'Y tế'];
  const customerIds = [];
  for (let i = 0; i < 150; i += 1) {
    const owner = users[i % users.length];
    const cust = await prisma.crmCustomer.create({
      data: {
        code: `PF${String(i + 1).padStart(3, '0')}`,
        name: `Perf Customer Corp #${String(i + 1).padStart(3, '0')}`,
        email: `contact-${i + 1}@perf-customer.local`,
        industry: crmIndustries[i % crmIndustries.length],
        segment: crmSegments[i % crmSegments.length],
        ownerInitials: 'PF',
        ownerName: owner.name,
        ownerId: owner.id,
        createdById: owner.id,
        departmentId: owner.departmentId,
        stage: crmStages[i % crmStages.length],
        lastContact: todayStr,
      },
    });
    customerIds.push({ id: cust.id, name: cust.name, ownerId: owner.id, ownerName: owner.name });
  }

  const oppStages = ['Tiếp cận', 'Khảo sát', 'Báo giá', 'Đàm phán', 'Chốt thành công'];
  await prisma.crmDeal.createMany({
    data: Array.from({ length: 120 }, (_, i) => {
      const cust = customerIds[i % customerIds.length];
      return {
        code: `PERF-OPP-${String(i + 1).padStart(4, '0')}`,
        name: `Perf Deal #${i + 1} — ${cust.name}`,
        customerId: cust.id,
        ownerId: cust.ownerId,
        ownerName: cust.ownerName,
        ownerInitials: 'PF',
        amountCents: BigInt((100 + (i % 50)) * 1_000_000 * 100),
        currency: 'VND',
        closeDate: new Date('2026-12-31T00:00:00.000Z'),
        stage: oppStages[i % oppStages.length],
        probability: 20 + (i % 4) * 20,
      };
    }),
    skipDuplicates: true,
  });

  await prisma.crmContact.createMany({
    data: Array.from({ length: 120 }, (_, i) => {
      const cust = customerIds[i % customerIds.length];
      return {
        fullName: `Perf Contact #${i + 1}`,
        jobTitle: 'Trưởng phòng mua hàng',
        customerId: cust.id,
        ownerId: cust.ownerId,
        ownerName: cust.ownerName,
        ownerInitials: 'PF',
        createdById: cust.ownerId,
        phone: `090${String(1000000 + i)}`,
        email: `contact-person-${i + 1}@perf-customer.local`,
        contactRole: 'Đầu mối chính',
        channel: 'Email',
        lastInteraction: new Date(),
      };
    }),
    skipDuplicates: true,
  });

  // 6. QSocial Posts (40) & Messenger Conversations (80) + Messages (400)
  await prisma.socialPost.createMany({
    data: Array.from({ length: 40 }, (_, i) => {
      const author = users[i % users.length];
      return {
        authorId: author.id,
        authorName: author.name,
        authorRole: author.role,
        departmentId: author.departmentId,
        departmentName: author.departmentName,
        category: 'SHARING',
        visibility: 'COMPANY',
        content: `Perf benchmark internal update #${i + 1} from ${author.departmentName}`,
      };
    }),
  });

  const conversationPairs = [];
  for (let i = 0; i < Math.min(80, USER_COUNT); i += 1) {
    const a = users[i % users.length];
    const b = users[(i + 1) % users.length];
    const directKey = [a.id, b.id].sort().join(':');
    const conv = await prisma.socialConversation.create({
      data: {
        type: 'DIRECT',
        directKey,
        createdById: a.id,
        members: {
          create: [
            { userId: a.id, role: 'MEMBER' },
            { userId: b.id, role: 'MEMBER' },
          ],
        },
      },
    });
    let lastMsgId = null;
    for (let m = 0; m < 5; m += 1) {
      const sender = m % 2 === 0 ? a : b;
      const msg = await prisma.socialMessage.create({
        data: {
          conversationId: conv.id,
          senderId: sender.id,
          content: `Perf message #${m + 1} in conversation ${i + 1}`,
        },
      });
      lastMsgId = msg.id;
    }
    await prisma.socialConversation.update({
      where: { id: conv.id },
      data: { lastMessageId: lastMsgId, lastMessageAt: new Date() },
    });
    conversationPairs.push({
      conversationId: conv.id,
      userAId: a.id,
      userBId: b.id,
    });
  }

  // Write manifest for k6 & WebSocket load tests
  const manifest = {
    generatedAt: new Date().toISOString(),
    userCount: users.length,
    departments: createdDepts,
    users,
    conversations: conversationPairs,
  };
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');

  const elapsedMs = Date.now() - startedAt;
  console.log(
    `Seeded ${users.length} users, ${taskCount} tasks, 150 customers, 120 deals, 120 contacts, ${conversationPairs.length} conversations in ${elapsedMs}ms.`,
  );
  console.log(`Manifest written to ${MANIFEST_PATH}`);
}

const isCleanup = process.argv.includes('--cleanup');
(isCleanup ? cleanup() : seed())
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
