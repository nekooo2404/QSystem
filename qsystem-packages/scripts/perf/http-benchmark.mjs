/**
 * QSystem Multi-User HTTP Benchmark Runner (Node.js counterpart to k6-load-test.js)
 *
 * Runs cold-cache and warm-cache mixed read/write waves across N distinct simulated
 * users from `scripts/perf/.perf-users.json` with strict response-body & data-correctness
 * assertions against Section 8.3 Enterprise SLO targets:
 *   - Standard Read API p95  < 300ms
 *   - Standard Write API p95 < 500ms
 *   - Complex Dashboard p95  < 1000ms
 *   - HTTP 5xx rate          < 0.1%
 *   - Data integrity rate    = 100%
 *
 * Usage:
 *   node scripts/perf/http-benchmark.mjs --url=http://127.0.0.1:3001 --vus=30 --waves=3
 */
import fs from 'node:fs';
import path from 'node:path';

function argValue(name, fallback) {
  const match = process.argv.find((a) => a.startsWith(`--${name}=`));
  return match ? match.slice(name.length + 3) : fallback;
}

const BASE_URL = argValue('url', process.env.BASE_URL || 'http://127.0.0.1:3001').replace(/\/+$/, '');
const VUS = Math.max(1, Number(argValue('vus', '30')));
const WAVES = Math.max(2, Number(argValue('waves', '3')));
const MANIFEST_PATH = path.resolve(
  process.cwd(),
  argValue('manifest', 'scripts/perf/.perf-users.json'),
);
const OUTPUT_PATH = path.resolve(
  process.cwd(),
  argValue('output', `scripts/perf/results/http-benchmark-${Date.now()}.json`),
);

function pct(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Number(sorted[idx].toFixed(1));
}

async function login(email, password) {
  const res = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(`Login failed for ${email}: HTTP ${res.status}`);
  const body = await res.json();
  return body.accessToken;
}

async function timedJson(url, init) {
  const t0 = performance.now();
  const res = await fetch(url, init);
  const ms = performance.now() - t0;
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, ms, body };
}

async function runPhase(label, sessions, isCold) {
  const readMs = [];
  const writeMs = [];
  const dashboardMs = [];
  let totalReqs = 0;
  let http5xx = 0;
  let integrityPass = 0;
  let integrityFail = 0;
  const failureSamples = [];

  const record = (bucket, res, ok, desc) => {
    totalReqs += 1;
    bucket.push(res.ms);
    if (res.status >= 500) http5xx += 1;
    if (ok) {
      integrityPass += 1;
    } else {
      integrityFail += 1;
      if (failureSamples.length < 5) {
        failureSamples.push({ desc, status: res.status, ms: Number(res.ms.toFixed(1)) });
      }
    }
  };

  const STAGGER_MS = Math.max(0, Number(argValue('stagger-ms', '0')));

  await Promise.all(
    sessions.map(async (session, vuIdx) => {
      if (STAGGER_MS > 0) {
        const delayMs = Math.floor((vuIdx / Math.max(1, sessions.length)) * STAGGER_MS);
        if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
      }
      const headers = {
        Authorization: `Bearer ${session.token}`,
        'Content-Type': 'application/json',
      };

      // 1. Read: Tasks list
      const taskUrl = isCold
        ? `${BASE_URL}/api/v1/tasks?page=1&pageSize=20&q=Perf+${vuIdx + 1}`
        : `${BASE_URL}/api/v1/tasks?page=1&pageSize=25`;
      const rTasks = await timedJson(taskUrl, { headers });
      record(
        readMs,
        rTasks,
        rTasks.status === 200 && Array.isArray(rTasks.body?.items) && typeof rTasks.body?.total === 'number',
        'GET /api/v1/tasks',
      );

      // 2. Read: CRM Customers page 1 -> page 2 cursor pagination
      const rCrm1 = await timedJson(`${BASE_URL}/api/v1/crm/customers?limit=25`, { headers });
      const hasNextFlag =
        typeof rCrm1.body?.pageInfo?.hasMore === 'boolean'
          ? rCrm1.body.pageInfo.hasMore
          : typeof rCrm1.body?.pageInfo?.hasNextPage === 'boolean'
            ? rCrm1.body.pageInfo.hasNextPage
            : null;
      const crm1Ok =
        rCrm1.status === 200 &&
        Array.isArray(rCrm1.body?.items) &&
        hasNextFlag !== null;
      record(readMs, rCrm1, crm1Ok, 'GET /api/v1/crm/customers p1');

      if (crm1Ok && hasNextFlag && rCrm1.body.pageInfo.nextCursor) {
        const rCrm2 = await timedJson(
          `${BASE_URL}/api/v1/crm/customers?limit=25&cursor=${encodeURIComponent(rCrm1.body.pageInfo.nextCursor)}`,
          { headers },
        );
        const p1Ids = new Set(rCrm1.body.items.map((x) => x.id));
        const crm2Ok =
          rCrm2.status === 200 &&
          Array.isArray(rCrm2.body?.items) &&
          rCrm2.body.items.every((x) => !p1Ids.has(x.id));
        record(readMs, rCrm2, crm2Ok, 'GET /api/v1/crm/customers p2');
      }

      // 3. Read: Messenger Conversations (batched)
      const rChat = await timedJson(`${BASE_URL}/api/v1/social/chat/conversations?limit=50`, {
        headers,
      });
      record(readMs, rChat, rChat.status === 200 && Array.isArray(rChat.body), 'GET chat conversations');

      // 4. Dashboard: Task Analytics Overview
      const rTaskDash = await timedJson(`${BASE_URL}/api/v1/reports/tasks/overview`, { headers });
      record(
        dashboardMs,
        rTaskDash,
        rTaskDash.status === 200 && typeof rTaskDash.body?.total === 'number',
        'GET /api/v1/reports/tasks/overview',
      );

      // 5. Dashboard: HRM Analytics (for MANAGER / DIRECTOR)
      if (session.role !== 'EMPLOYEE') {
        const rHrm = await timedJson(`${BASE_URL}/api/v1/hrm/analytics/dashboard`, { headers });
        record(
          dashboardMs,
          rHrm,
          rHrm.status === 200 && (rHrm.body?.headcount?.total ?? 0) > 0,
          'GET /api/v1/hrm/analytics/dashboard',
        );
      }

      // 6. Write: Chat send OR Task create+patch (strictly 201/200 + payload verification)
      if (vuIdx % 2 === 0 && session.conversationId) {
        const content = `bench-${label}-vu${vuIdx}-${Date.now()}`;
        const rMsg = await timedJson(
          `${BASE_URL}/api/v1/social/chat/conversations/${session.conversationId}/messages`,
          { method: 'POST', headers, body: JSON.stringify({ content }) },
        );
        record(
          writeMs,
          rMsg,
          rMsg.status === 201 && typeof rMsg.body?.id === 'string' && rMsg.body?.content === content,
          'POST chat message',
        );
      } else if (session.canCreateTask && session.projectId && session.subordinateId) {
        const title = `Perf Write ${label} vu=${vuIdx}`;
        const rCreate = await timedJson(`${BASE_URL}/api/v1/tasks`, {
          method: 'POST',
          headers: { ...headers, 'Idempotency-Key': `bench-${label}-${vuIdx}-${Date.now()}` },
          body: JSON.stringify({
            title,
            what: `Hoàn tất kiểm thử tải ${label} cho VU ${vuIdx}`,
            who: session.subordinateId,
            when: '2026-12-31',
            where: 'QSystem Benchmark',
            projectId: session.projectId,
            assigneeId: session.subordinateId,
            dueDate: '2026-12-31',
            priority: 'NORMAL',
          }),
        });
        const createdTask = rCreate.body?.task ?? rCreate.body;
        const createOk =
          rCreate.status === 201 &&
          typeof createdTask?.id === 'string' &&
          createdTask?.title === title;
        record(writeMs, rCreate, createOk, 'POST /api/v1/tasks');

        if (createOk) {
          const rPatch = await timedJson(`${BASE_URL}/api/v1/tasks/${createdTask.id}`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ status: 'Đang làm', version: createdTask.version ?? 1 }),
          });
          const patchedTask = rPatch.body?.task ?? rPatch.body;
          record(
            writeMs,
            rPatch,
            rPatch.status === 200 && patchedTask?.status === 'Đang làm',
            'PATCH /api/v1/tasks/:id',
          );
        }
      }
    }),
  );

  return {
    phase: label,
    distinctUsers: sessions.length,
    totalRequests: totalReqs,
    http5xx,
    http5xxPct: Number(((http5xx / Math.max(1, totalReqs)) * 100).toFixed(3)),
    dataIntegrityPct: Number(((integrityPass / Math.max(1, integrityPass + integrityFail)) * 100).toFixed(2)),
    readMs: { p50: pct(readMs, 50), p95: pct(readMs, 95), max: pct(readMs, 100) },
    writeMs: { p50: pct(writeMs, 50), p95: pct(writeMs, 95), max: pct(writeMs, 100) },
    dashboardMs: { p50: pct(dashboardMs, 50), p95: pct(dashboardMs, 95), max: pct(dashboardMs, 100) },
    failureSamples,
  };
}

async function main() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    throw new Error(
      `Manifest not found at ${MANIFEST_PATH}. Run "node scripts/perf/seed-perf-dataset.mjs" first.`,
    );
  }
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  if (!Array.isArray(manifest.users) || manifest.users.length < VUS) {
    throw new Error(
      `Benchmark requires ${VUS} distinct users, but the manifest contains ${manifest.users?.length ?? 0}. ` +
        `Run PERF_USER_COUNT=${VUS} node scripts/perf/seed-perf-dataset.mjs first.`,
    );
  }
  const users = manifest.users.slice(0, VUS);
  const conversations = manifest.conversations || [];

  console.log(`Authenticating ${users.length} distinct multi-department accounts...`);
  const sessions = [];
  const AUTH_BATCH_SIZE = Math.max(1, Number(argValue('auth-batch', '25')));
  const employeeByDept = new Map();
  for (const u of users) {
    if (u.role === 'EMPLOYEE' && u.departmentId && !employeeByDept.has(u.departmentId)) {
      employeeByDept.set(u.departmentId, u.id);
    }
  }
  const anyEmployeeId = users.find((u) => u.role === 'EMPLOYEE')?.id ?? null;

  const deptManagerIds = new Set(
    (manifest.departments || []).map((d) => d.managerId).filter(Boolean),
  );
  for (let i = 0; i < users.length; i += AUTH_BATCH_SIZE) {
    const batch = users.slice(i, i + AUTH_BATCH_SIZE);
    const batchSessions = await Promise.all(
      batch.map(async (u) => {
        const token = await login(u.email, u.password);
        const conv = conversations.find((c) => c.userAId === u.id || c.userBId === u.id);
        return {
          id: u.id,
          email: u.email,
          role: u.role,
          departmentId: u.departmentId,
          token,
          conversationId: conv?.conversationId ?? null,
          canCreateTask: u.role === 'DIRECTOR' || deptManagerIds.has(u.id),
          subordinateId:
            (u.departmentId ? employeeByDept.get(u.departmentId) : null) ?? anyEmployeeId,
          projectId: null,
        };
      }),
    );
    sessions.push(...batchSessions);
  }

  // Resolve one valid projectId once (using a DIRECTOR/MANAGER token) for write benchmark
  const privileged = sessions.find((s) => s.role !== 'EMPLOYEE');
  if (privileged) {
    const rProj = await timedJson(`${BASE_URL}/api/v1/projects`, {
      headers: { Authorization: `Bearer ${privileged.token}` },
    });
    const list = Array.isArray(rProj.body) ? rProj.body : rProj.body?.items ?? [];
    const defaultProjectId = list[0]?.id ?? null;
    for (const s of sessions) s.projectId = defaultProjectId;
  }

  const phases = [];
  // Wave 0: Cold cache
  phases.push(await runPhase('cold_cache', sessions, true));
  // Waves 1..WAVES-1: Warm cache
  for (let w = 1; w < WAVES; w += 1) {
    phases.push(await runPhase(`warm_cache_wave_${w}`, sessions, false));
  }

  // Verify Section 8.3 Enterprise SLOs
  const sloFailures = [];
  for (const p of phases) {
    if (p.readMs.p95 >= 300) sloFailures.push(`${p.phase} read p95=${p.readMs.p95}ms >= 300ms`);
    if (p.writeMs.p95 >= 500) sloFailures.push(`${p.phase} write p95=${p.writeMs.p95}ms >= 500ms`);
    if (p.dashboardMs.p95 >= 1000) sloFailures.push(`${p.phase} dashboard p95=${p.dashboardMs.p95}ms >= 1000ms`);
    if (p.http5xxPct >= 0.1) sloFailures.push(`${p.phase} 5xx=${p.http5xxPct}% >= 0.1%`);
    if (p.dataIntegrityPct < 100) sloFailures.push(`${p.phase} integrity=${p.dataIntegrityPct}% < 100%`);
  }
  const report = {
    measuredAt: new Date().toISOString(),
    node: process.version,
    baseUrl: BASE_URL,
    distinctUsers: VUS,
    waves: WAVES,
    targets: {
      readP95Ms: 300,
      writeP95Ms: 500,
      dashboardP95Ms: 1000,
      http5xxRatePct: 0.1,
      dataIntegrityPct: 100,
    },
    phases,
    sloFailures,
  };
  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
  console.log('\n=== Multi-User HTTP Mixed Read/Write Benchmark Report ===');
  console.log(JSON.stringify(report, null, 2));
  console.log(`\nBenchmark report written to ${OUTPUT_PATH}`);

  if (sloFailures.length > 0) {
    console.error('\nSLO VIOLATIONS:', sloFailures);
    process.exitCode = 1;
  } else {
    console.log('\nALL SECTION 8.3 ENTERPRISE SLOs PASSED (Read p95 < 300ms, Write p95 < 500ms, Dashboard p95 < 1000ms, 5xx < 0.1%, Integrity = 100%).');
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
