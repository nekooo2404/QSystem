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
const VUS = Math.max(6, Number(argValue('vus', '30')));
const WAVES = Math.max(2, Number(argValue('waves', '3')));
const MANIFEST_PATH = path.resolve(
  process.cwd(),
  argValue('manifest', 'scripts/perf/.perf-users.json'),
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

  await Promise.all(
    sessions.map(async (session, vuIdx) => {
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
      const crm1Ok =
        rCrm1.status === 200 &&
        Array.isArray(rCrm1.body?.items) &&
        typeof rCrm1.body?.pageInfo?.hasNextPage === 'boolean';
      record(readMs, rCrm1, crm1Ok, 'GET /api/v1/crm/customers p1');

      if (crm1Ok && rCrm1.body.pageInfo.hasNextPage && rCrm1.body.pageInfo.nextCursor) {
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
      } else if (session.role !== 'EMPLOYEE') {
        const title = `Perf Write ${label} vu=${vuIdx}`;
        const rCreate = await timedJson(`${BASE_URL}/api/v1/tasks`, {
          method: 'POST',
          headers: { ...headers, 'Idempotency-Key': `bench-${label}-${vuIdx}-${Date.now()}` },
          body: JSON.stringify({
            title,
            assigneeId: session.id,
            dueDate: '2026-12-31',
            priority: 'Trung bình',
          }),
        });
        const createOk =
          rCreate.status === 201 &&
          typeof rCreate.body?.id === 'string' &&
          rCreate.body?.title === title;
        record(writeMs, rCreate, createOk, 'POST /api/v1/tasks');

        if (createOk) {
          const rPatch = await timedJson(`${BASE_URL}/api/v1/tasks/${rCreate.body.id}`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ status: 'Đang làm', version: rCreate.body.version ?? 1 }),
          });
          record(
            writeMs,
            rPatch,
            rPatch.status === 200 && rPatch.body?.status === 'Đang làm',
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
  const users = manifest.users.slice(0, Math.min(VUS, manifest.users.length));
  const conversations = manifest.conversations || [];

  console.log(`Authenticating ${users.length} distinct multi-department accounts...`);
  const sessions = await Promise.all(
    users.map(async (u) => {
      const token = await login(u.email, u.password);
      const conv = conversations.find((c) => c.userAId === u.id || c.userBId === u.id);
      return {
        id: u.id,
        email: u.email,
        role: u.role,
        departmentId: u.departmentId,
        token,
        conversationId: conv?.conversationId ?? null,
      };
    }),
  );

  const phases = [];
  // Wave 0: Cold cache
  phases.push(await runPhase('cold_cache', sessions, true));
  // Waves 1..WAVES-1: Warm cache
  for (let w = 1; w < WAVES; w += 1) {
    phases.push(await runPhase(`warm_cache_wave_${w}`, sessions, false));
  }

  console.log('\n=== Multi-User HTTP Mixed Read/Write Benchmark Report ===');
  console.log(JSON.stringify(phases, null, 2));

  // Verify Section 8.3 Enterprise SLOs
  const sloFailures = [];
  for (const p of phases) {
    if (p.readMs.p95 >= 300) sloFailures.push(`${p.phase} read p95=${p.readMs.p95}ms >= 300ms`);
    if (p.writeMs.p95 >= 500) sloFailures.push(`${p.phase} write p95=${p.writeMs.p95}ms >= 500ms`);
    if (p.dashboardMs.p95 >= 1000) sloFailures.push(`${p.phase} dashboard p95=${p.dashboardMs.p95}ms >= 1000ms`);
    if (p.http5xxPct >= 0.1) sloFailures.push(`${p.phase} 5xx=${p.http5xxPct}% >= 0.1%`);
    if (p.dataIntegrityPct < 100) sloFailures.push(`${p.phase} integrity=${p.dataIntegrityPct}% < 100%`);
  }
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
