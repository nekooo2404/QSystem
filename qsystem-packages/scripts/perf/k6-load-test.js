/**
 * QSystem k6 Multi-Role Load & Stress Benchmark Suite (Section 3.7)
 *
 * Scenarios (select via SCENARIO env var):
 *   smoke  -> 10 VU  (basic health & regression verification)
 *   normal -> 50 VU  (typical office load)
 *   high   -> 100 VU (concurrency & cache pressure)
 *   stress -> 250 VU (detect connection pool wait & CPU saturation)
 *   scale  -> 500 VU (target scalability ceiling)
 *
 * Usage:
 *   k6 run -e BASE_URL=http://localhost:3001 -e SCENARIO=normal \
 *     -e DIRECTOR_EMAIL=director@qsystem.local -e DIRECTOR_PASSWORD=... \
 *     -e MANAGER_EMAIL=manager@qsystem.local   -e MANAGER_PASSWORD=... \
 *     -e EMPLOYEE_EMAIL=emp@qsystem.local      -e EMPLOYEE_PASSWORD=... \
 *     scripts/perf/k6-load-test.js
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend, Rate } from 'k6/metrics';

const BASE_URL = (__ENV.BASE_URL || 'http://127.0.0.1:3001').replace(/\/+$/, '');
const SCENARIO = (__ENV.SCENARIO || 'smoke').toLowerCase();

const SCENARIO_VUS = {
  smoke: 10,
  normal: 50,
  high: 100,
  stress: 250,
  scale: 500,
};

const targetVus = SCENARIO_VUS[SCENARIO] || 10;

const tasksListMs = new Trend('qsystem_tasks_list_ms', true);
const tasksAnalyticsMs = new Trend('qsystem_tasks_analytics_ms', true);
const hrmDashboardMs = new Trend('qsystem_hrm_dashboard_ms', true);
const crmCustomersMs = new Trend('qsystem_crm_customers_ms', true);
const socialPostsMs = new Trend('qsystem_social_posts_ms', true);
const chatConvsMs = new Trend('qsystem_chat_conversations_ms', true);
const taskUpdateMs = new Trend('qsystem_task_update_ms', true);
const errorRate = new Rate('qsystem_errors');

export const options = {
  stages: [
    { duration: __ENV.RAMP_UP || '30s', target: targetVus },
    { duration: __ENV.HOLD || '2m', target: targetVus },
    { duration: __ENV.RAMP_DOWN || '20s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    qsystem_errors: ['rate<0.01'],
    qsystem_tasks_list_ms: ['p(95)<300'],
    qsystem_tasks_analytics_ms: ['p(95)<500'],
    qsystem_hrm_dashboard_ms: ['p(95)<700'],
    qsystem_crm_customers_ms: ['p(95)<300'],
    qsystem_social_posts_ms: ['p(95)<400'],
    qsystem_chat_conversations_ms: ['p(95)<300'],
    qsystem_task_update_ms: ['p(95)<300'],
  },
};

function login(email, password) {
  if (!email || !password) return null;
  const res = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ email, password }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  if (res.status !== 200 && res.status !== 201) return null;
  const body = res.json();
  return body && body.accessToken ? body.accessToken : null;
}

export function setup() {
  const tokens = {
    DIRECTOR: login(__ENV.DIRECTOR_EMAIL, __ENV.DIRECTOR_PASSWORD),
    MANAGER: login(__ENV.MANAGER_EMAIL, __ENV.MANAGER_PASSWORD),
    EMPLOYEE: login(__ENV.EMPLOYEE_EMAIL, __ENV.EMPLOYEE_PASSWORD),
  };
  const fallback = tokens.EMPLOYEE || tokens.MANAGER || tokens.DIRECTOR;
  if (!fallback) {
    throw new Error('Provide at least one valid role credential via *_EMAIL and *_PASSWORD env vars.');
  }
  return {
    DIRECTOR: tokens.DIRECTOR || fallback,
    MANAGER: tokens.MANAGER || fallback,
    EMPLOYEE: tokens.EMPLOYEE || fallback,
  };
}

function pickRole(vu) {
  // Realistic role distribution: 70% EMPLOYEE, 20% MANAGER, 10% DIRECTOR
  const slot = vu % 10;
  if (slot === 0) return 'DIRECTOR';
  if (slot <= 2) return 'MANAGER';
  return 'EMPLOYEE';
}

export default function (tokens) {
  const role = pickRole(__VU);
  const headers = {
    Authorization: `Bearer ${tokens[role]}`,
    'Content-Type': 'application/json',
  };

  // 1. Task list (paginated)
  const rTasks = http.get(`${BASE_URL}/api/v1/tasks?page=1&pageSize=25`, { headers });
  tasksListMs.add(rTasks.timings.duration);
  errorRate.add(rTasks.status >= 400);
  check(rTasks, { 'tasks 200': (r) => r.status === 200 });

  // 2. QTask Analytics Overview
  const rTaskAnalytics = http.get(`${BASE_URL}/api/v1/reports/tasks/overview`, { headers });
  tasksAnalyticsMs.add(rTaskAnalytics.timings.duration);
  errorRate.add(rTaskAnalytics.status >= 400);
  check(rTaskAnalytics, { 'task analytics 200': (r) => r.status === 200 });

  // 3. HRM Analytics Dashboard
  const rHrm = http.get(`${BASE_URL}/api/v1/hrm/analytics/dashboard`, { headers });
  hrmDashboardMs.add(rHrm.timings.duration);
  errorRate.add(rHrm.status >= 400);
  check(rHrm, { 'hrm dashboard 200': (r) => r.status === 200 });

  // 4. CRM Customers (cursor bounded)
  const rCrm = http.get(`${BASE_URL}/api/v1/crm/customers?limit=25`, { headers });
  crmCustomersMs.add(rCrm.timings.duration);
  errorRate.add(rCrm.status >= 400);
  check(rCrm, { 'crm customers 200': (r) => r.status === 200 });

  // 5. QSocial Posts Feed
  const rPosts = http.get(`${BASE_URL}/social/posts?limit=20`, { headers });
  socialPostsMs.add(rPosts.timings.duration);
  errorRate.add(rPosts.status >= 400);
  check(rPosts, { 'social posts 200': (r) => r.status === 200 });

  // 6. Messenger Conversations (batched, zero N+1)
  const rChat = http.get(`${BASE_URL}/api/v1/social/chat/conversations?limit=50`, { headers });
  chatConvsMs.add(rChat.timings.duration);
  errorRate.add(rChat.status >= 400);
  check(rChat, { 'chat conversations 200': (r) => r.status === 200 });

  // 7. Optional Task update benchmark when MUTATE_TASK_ID is provided
  if (__ENV.MUTATE_TASK_ID && role !== 'EMPLOYEE') {
    const rPatch = http.patch(
      `${BASE_URL}/api/v1/tasks/${__ENV.MUTATE_TASK_ID}`,
      JSON.stringify({ priority: 'NORMAL' }),
      { headers },
    );
    taskUpdateMs.add(rPatch.timings.duration);
    errorRate.add(rPatch.status >= 500);
    check(rPatch, { 'task patch < 500': (r) => r.status < 500 });
  }

  sleep(1);
}
