import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../src/common/audit.service';
import { CacheService } from '../src/infrastructure/cache/cache.service';
import { MetricsService, percentile } from '../src/infrastructure/observability/metrics.service';
import { ReportingService } from '../src/modules/reporting/reporting.service';
import { HrmAnalyticsService } from '../src/modules/hrm/hrm-analytics.service';
import {
  HrmPayrollService,
  computeVnPayrollNumbers,
  computeVnPitTax,
  roundVnd,
} from '../src/modules/hrm/hrm-payroll.service';
import type { HrmAttendanceService } from '../src/modules/hrm/hrm-attendance.service';
import type { PrismaService, ScopeViewer } from '../src/prisma/prisma.service';
import { SocialChatService } from '../src/social/social-chat.service';
import type { SocialChatGateway } from '../src/social/social-chat.gateway';
import type { SocialMediaAdapter } from '../src/social/social-media.adapter';

const DIRECTOR: ScopeViewer = {
  id: 'dir-1',
  role: 'DIRECTOR',
  managedDepartmentIds: [],
  departmentId: null,
};

describe('Section 3 Performance, Data Consistency & Unified RLS Hardening', () => {
  describe('P0: Atomic Payroll, Period Lock, Snapshot & VND Rounding', () => {
    it('rounds VND deterministically to integers without float drift', () => {
      expect(roundVnd(1000.5)).toBe(1001);
      expect(roundVnd(1000.49)).toBe(1000);
      expect(computeVnPitTax(12_000_000)).toBe(1_050_000);
      const numbers = computeVnPayrollNumbers({
        baseSalaryVnd: 20_000_000.4,
        allowanceVnd: 2_000_000.6,
        standardWorkDays: 22,
        otWeightedHours: 4.5,
        bonusVnd: 500_000,
        otherDeductionVnd: 0,
        dependentsCount: 1,
      });
      for (const val of Object.values(numbers)) {
        expect(Number.isInteger(val)).toBe(true);
      }
      expect(numbers.grossSalaryVnd).toBe(
        20_000_000 + 2_000_001 + numbers.overtimePayVnd + 500_000,
      );
    });

    it('runs generatePayroll inside a single withIdentity transaction with advisory lock, snapshot, and atomic audit', async () => {
      let executeRawCalls = 0;
      let capturedSnapshot: unknown = null;
      const upsertedUsers: string[] = [];
      let txCount = 0;

      const tx = {
        $executeRaw: vi.fn(async () => {
          executeRawCalls += 1;
          return 1;
        }),
        hrmPayrollPeriod: {
          findUnique: vi.fn(async () => ({
            id: 'per-1',
            month: '2026-11',
            status: 'DRAFT',
            standardWorkDays: 22,
            totalGrossVnd: 20_000_000,
            totalNetVnd: 17_000_000,
            totalEmployerIns: 4_300_000,
            totalPitTaxVnd: 500_000,
            version: 1,
            finalizedAt: null,
            payslips: [],
          })),
          create: vi.fn(),
          update: vi.fn(async ({ data }: { data: { inputSnapshot?: unknown } }) => {
            if (data.inputSnapshot) capturedSnapshot = data.inputSnapshot;
            return { id: 'per-1', version: 2 };
          }),
        },
        user: {
          findMany: vi.fn(async () => [
            {
              id: 'emp-1',
              name: 'Alice',
              department: { name: 'Eng' },
              hrmProfile: { employeeCode: 'E01', dependentsCount: 0, bankName: 'VCB', bankAccount: '123' },
              hrmContracts: [{ baseSalaryVnd: 20_000_000, allowanceVnd: 1_000_000 }],
            },
          ]),
        },
        hrmPayslip: {
          findMany: vi.fn(async () => []),
          upsert: vi.fn(async ({ create }: { create: { userId: string } }) => {
            upsertedUsers.push(create.userId);
            return create;
          }),
          aggregate: vi.fn(async () => ({
            _sum: {
              grossSalaryVnd: 21_000_000,
              netSalaryVnd: 18_500_000,
              erInsuranceTotalVnd: 4_300_000,
              pitTaxVnd: 400_000,
            },
          })),
        },
      };

      const prisma = {
        withIdentity: vi.fn(async (_uid: string, fn: (t: typeof tx) => Promise<unknown>) => {
          txCount += 1;
          return fn(tx);
        }),
      } as unknown as PrismaService;

      const attendance = {
        getMonthlyTimesheet: vi.fn(async () => ({
          standardWorkDays: 22,
          rows: [{ userId: 'emp-1', presentDays: 22, approvedOtHours: 0, otWeightedHours: 0 }],
        })),
      } as unknown as HrmAttendanceService;

      const audit = {
        writeAuditInTx: vi.fn(async () => undefined),
      } as unknown as AuditService;

      const service = new HrmPayrollService(prisma, attendance, audit);
      await service.generatePayroll(DIRECTOR, { month: '2026-11' });

      expect(executeRawCalls).toBe(1); // pg_advisory_xact_lock acquired
      expect(upsertedUsers).toEqual(['emp-1']);
      expect(capturedSnapshot).toMatchObject({
        month: '2026-11',
        standardWorkDays: 22,
        employeeCount: 1,
      });
      expect(audit.writeAuditInTx).toHaveBeenCalledTimes(1);
      expect(txCount).toBe(1); // 1 atomic write + response + idempotency tx
    });

    it('rejects stale payslip version with 409 VERSION_CONFLICT', async () => {
      const tx = {
        $executeRaw: vi.fn(async () => 1),
        hrmPayslip: {
          findUnique: vi.fn(async () => ({
            id: 'slip-1',
            periodId: 'per-1',
            userId: 'emp-1',
            version: 3,
            baseSalaryVnd: 20_000_000,
            allowanceVnd: 0,
            bonusVnd: 0,
            otherDeductionVnd: 0,
            standardWorkDays: 22,
            otWeightedHours: 0,
            dependentsCount: 0,
            netSalaryVnd: 17_000_000,
            period: { id: 'per-1', month: '2026-11', status: 'DRAFT' },
          })),
          updateMany: vi.fn(async () => ({ count: 0 })),
        },
      };
      const prisma = {
        withIdentity: vi.fn(async (_uid: string, fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
      } as unknown as PrismaService;

      const service = new HrmPayrollService(
        prisma,
        {} as HrmAttendanceService,
        { writeAuditInTx: vi.fn() } as unknown as AuditService,
      );

      await expect(
        service.updatePayslip(DIRECTOR, 'slip-1', { bonusVnd: 1_000_000, version: 1 }),
      ).rejects.toMatchObject({ response: { code: 'VERSION_CONFLICT' } });
    });
  });

  describe('P1: Messenger listConversations eliminates 1+2N queries (O(1) batched queries)', () => {
    it('executes exactly 3 ORM queries even for 60 conversations and preserves unread/hidden/cleared semantics', async () => {
      const CONV_COUNT = 60;
      const now = new Date('2026-11-28T12:00:00.000Z');
      const memberships = Array.from({ length: CONV_COUNT }, (_, idx) => ({
        userId: 'u-me',
        archivedAt: null,
        clearedBeforeAt: null,
        lastReadAt: new Date('2026-11-28T11:00:00.000Z'),
        conversation: {
          id: `conv-${idx}`,
          type: 'DIRECT' as const,
          title: null,
          lastMessageId: `msg-${idx}`,
          lastMessageAt: now,
          createdAt: now,
          members: [
            {
              userId: 'u-me',
              role: 'ADMIN' as const,
              archivedAt: null,
              clearedBeforeAt: null,
              lastReadAt: new Date('2026-11-28T11:00:00.000Z'),
              user: { id: 'u-me', name: 'Me', role: 'EMPLOYEE' as const, avatarUrl: null, department: null },
            },
            {
              userId: `u-peer-${idx}`,
              role: 'MEMBER' as const,
              archivedAt: null,
              clearedBeforeAt: null,
              lastReadAt: null,
              user: { id: `u-peer-${idx}`, name: `Peer ${idx}`, role: 'EMPLOYEE' as const, avatarUrl: null, department: null },
            },
          ],
        },
      }));

      const latestMessages = Array.from({ length: CONV_COUNT }, (_, idx) => ({
        id: `msg-${idx}`,
        conversationId: `conv-${idx}`,
        senderId: `u-peer-${idx}`,
        content: `Hello ${idx}`,
        revokedAt: null,
        media: null,
        createdAt: now,
        sender: { id: `u-peer-${idx}`, name: `Peer ${idx}`, avatarUrl: null },
      }));

      const tx = {
        socialConversationMember: {
          findMany: vi.fn(async () => memberships),
        },
        socialMessage: {
          findMany: vi.fn(async () => latestMessages),
          groupBy: vi.fn(async () => [
            { conversationId: 'conv-0', _count: { _all: 4 } },
            { conversationId: 'conv-5', _count: { _all: 2 } },
          ]),
          findFirst: vi.fn(),
          count: vi.fn(),
        },
      };

      const prisma = {
        withIdentity: vi.fn(async (_uid: string, fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
      } as unknown as PrismaService;

      const chat = new SocialChatService(
        prisma,
        {} as SocialMediaAdapter,
        { writeAuditInTx: vi.fn() } as unknown as AuditService,
        { emitToUsers: vi.fn(), isUserOnline: vi.fn() } as unknown as SocialChatGateway,
      );

      const list = await chat.listConversations(
        { id: 'u-me', role: 'EMPLOYEE', managedDepartmentIds: [] },
        { limit: 60 },
      );

      expect(list).toHaveLength(CONV_COUNT);
      expect(list.find((c) => c.id === 'conv-0')?.unreadCount).toBe(4);
      expect(list.find((c) => c.id === 'conv-5')?.unreadCount).toBe(2);
      expect(list.find((c) => c.id === 'conv-1')?.unreadCount).toBe(0);

      // Exactly 3 batched queries (memberships + batched latest messages + grouped unread counts),
      // ZERO per-conversation findFirst/count N+1 calls!
      expect(tx.socialConversationMember.findMany).toHaveBeenCalledTimes(1);
      expect(tx.socialMessage.findMany).toHaveBeenCalledTimes(1);
      expect(tx.socialMessage.groupBy).toHaveBeenCalledTimes(1);
      expect(tx.socialMessage.findFirst).not.toHaveBeenCalled();
      expect(tx.socialMessage.count).not.toHaveBeenCalled();
    });
  });

  describe('P1: Reporting & HRM Dashboard Database Aggregations', () => {
    it('computes taskAnalytics via PostgreSQL groupBy/count, uses completedAt, and groups workload by assigneeId', async () => {
      const now = new Date();
      const tx = {
        task: {
          groupBy: vi.fn(async ({ by, where }: { by: string[]; where?: unknown }) => {
            if (by[0] === 'status') {
              return [
                { status: 'Hoàn thành', _count: { _all: 3 } },
                { status: 'Đang làm', _count: { _all: 2 } },
              ];
            }
            if (by[0] === 'priority') {
              return [{ priority: 'HIGH', _count: { _all: 5 } }];
            }
            if (by[0] === 'dueDate') {
              const todayStr = new Date().toISOString().slice(0, 10);
              return [
                { dueDate: todayStr, status: 'Hoàn thành', _count: { _all: 2 } },
                { dueDate: todayStr, status: 'Đang làm', _count: { _all: 1 } },
              ];
            }
            if (by[0] === 'assigneeId' && !where) {
              return [
                { assigneeId: 'u-1', assigneeName: 'Nguyen An', _count: { _all: 4 } },
                { assigneeId: 'u-2', assigneeName: 'Nguyen An', _count: { _all: 1 } },
              ];
            }
            return [{ assigneeId: 'u-1', assigneeName: 'Nguyen An', _count: { _all: 2 } }];
          }),
          count: vi.fn(async ({ where }: { where?: { blockedBy?: unknown } }) =>
            where?.blockedBy ? 2 : 1,
          ),
          findMany: vi.fn(async () => [
            // Completed 2 months ago, edited today -> MUST count in 2 months ago, NOT this month!
            {
              completedAt: new Date(Date.UTC(now.getFullYear(), now.getMonth() - 2, 10)),
              updatedAt: now,
            },
            { completedAt: now, updatedAt: now },
          ]),
        },
      };

      const prisma = {
        runAsUser: vi.fn(async (_v: ScopeViewer, fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
      } as unknown as PrismaService;

      const reporting = new ReportingService(
        prisma,
        new CacheService(),
        {} as HrmAnalyticsService,
      );

      const res = await reporting.taskAnalytics(DIRECTOR);
      expect(res.total).toBe(5);
      expect(res.completionRate).toBe(60);
      expect(res.completedThisMonth).toBe(1); // Old completed task edited today did NOT pollute this month!
      expect(res.overdue).toBe(1);
      expect(res.blockedCount).toBe(2);
      expect(res.dailySeries.length).toBeGreaterThanOrEqual(7);
      expect(res.dueDates.length).toBeGreaterThanOrEqual(1);
      // Same display name with different assigneeIds kept distinct by assigneeId
      expect(res.workload).toHaveLength(2);
      expect(res.workload[0].assigneeId).toBe('u-1');
      expect(res.workload[1].assigneeId).toBe('u-2');
      expect(prisma.runAsUser).toHaveBeenCalledTimes(1);
    });

    it('computes crmSummary via PostgreSQL groupBy inside a single runAsUser transaction', async () => {
      const tx = {
        crmDeal: {
          groupBy: vi.fn(async () => [
            { stage: 'Đàm phán', probability: 50, currency: 'VND', _sum: { amountCents: BigInt(100_000) }, _count: { _all: 2 } },
            { stage: 'Chốt thành công', probability: 100, currency: 'VND', _sum: { amountCents: BigInt(250_000) }, _count: { _all: 1 } },
          ]),
          findMany: vi.fn(),
        },
      };
      const prisma = {
        runAsUser: vi.fn(async (_v: ScopeViewer, fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
      } as unknown as PrismaService;

      const reporting = new ReportingService(prisma, new CacheService(), {} as HrmAnalyticsService);
      const summary = await reporting.crmSummary(DIRECTOR);

      expect(summary).toEqual({
        currency: 'VND',
        pipelineCents: 50_000,
        wonCents: 250_000,
        dealCount: 3,
      });
      expect(tx.crmDeal.findMany).not.toHaveBeenCalled();
    });

    it('executes HRM dashboard inside a single withIdentity transaction using DB payslip groupBy', async () => {
      const tx = {
        user: { findMany: vi.fn(async () => [{ id: 'u1', status: 'ACTIVE', departmentId: 'd1', deletionScheduledFor: null, legalHold: false }]) },
        department: { findMany: vi.fn(async () => [{ id: 'd1', name: 'Tech' }]) },
        hrmContract: {
          groupBy: vi.fn(async () => [{ type: 'INDEFINITE', _count: { _all: 1 } }]),
          findMany: vi.fn(async () => []),
        },
        attendanceRecord: { count: vi.fn(async () => 10) },
        leaveRequest: { groupBy: vi.fn(async () => []) },
        hrmOvertimeRequest: { findMany: vi.fn(async () => []) },
        hrmPayrollPeriod: { findMany: vi.fn(async () => [{ id: 'p1', month: '2026-11', status: 'DRAFT' }]) },
        hrmPayslip: {
          groupBy: vi.fn(async () => [
            {
              periodId: 'p1',
              _count: { _all: 1 },
              _sum: { grossSalaryVnd: 30_000_000, netSalaryVnd: 26_000_000, erInsuranceTotalVnd: 6_450_000, pitTaxVnd: 800_000 },
            },
          ]),
        },
        hrmJobPosting: { groupBy: vi.fn(async () => []) },
        hrmCandidate: { groupBy: vi.fn(async () => []) },
        hrmOnboardingPlan: { findMany: vi.fn(async () => []) },
        hrmReviewCycle: { findFirst: vi.fn(async () => null) },
        hrmTrainingCourse: { groupBy: vi.fn(async () => []) },
        hrmTrainingEnrollment: { count: vi.fn(async () => 0) },
        socialPost: { count: vi.fn(async () => 0) },
      };

      const prisma = {
        withIdentity: vi.fn(async (_uid: string, fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
      } as unknown as PrismaService;

      const hrmAnalytics = new HrmAnalyticsService(prisma, {} as AuditService);
      const dashboard = await hrmAnalytics.getDashboard(DIRECTOR, '2026-11');

      expect(prisma.withIdentity).toHaveBeenCalledTimes(1);
      expect(tx.hrmPayslip.groupBy).toHaveBeenCalledTimes(1);
      expect(dashboard.payroll.current?.totalNetVnd).toBe(26_000_000);
      expect(dashboard.contracts.activeTotal).toBe(1);
    });
  });

  describe('P0: RLS Migration Coverage & Section 3.7 Metrics', () => {
    it('enables PostgreSQL RLS on every sensitive HRM and Messenger table in the migration', () => {
      const sqlPath = resolve(
        __dirname,
        '../prisma/migrations/20261128190000_perf_rls_payroll_chat_indexes/migration.sql',
      );
      const sql = readFileSync(sqlPath, 'utf8');

      const requiredRlsTables = [
        'hrm_employee_profiles',
        'hrm_contracts',
        'hrm_documents',
        'hrm_overtime_requests',
        'hrm_annual_leave_balances',
        'hrm_payroll_periods',
        'hrm_payslips',
        'hrm_performance_reviews',
        'hrm_performance_goals',
        'hrm_peer_feedbacks',
        'hrm_onboarding_plans',
        'hrm_onboarding_tasks',
        'social_conversations',
        'social_conversation_members',
        'social_messages',
        'social_message_hiddens',
        'social_stories',
        'social_story_views',
      ];

      for (const table of requiredRlsTables) {
        expect(sql).toContain(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY;`);
      }
      expect(sql).toContain('tasks_assignee_created_id_idx');
      expect(sql).toContain('tasks_open_due_date_idx');
      expect(sql).toContain('social_messages_conv_created_id_idx');
      expect(sql).toContain('notifications_pending_worker_idx');
    });

    it('records HTTP p50/p95/p99, error rate, cache hit rate, SQL slow queries and exports Prometheus text', async () => {
      const metrics = new MetricsService();
      const cache = new CacheService(metrics);

      metrics.recordHttpRequest('GET', '/api/v1/tasks/c123456789012345678901234', 200, 40);
      metrics.recordHttpRequest('GET', '/api/v1/tasks/c999999999999999999999999', 200, 80);
      metrics.recordHttpRequest('GET', '/api/v1/tasks/c888888888888888888888888', 500, 220);
      metrics.recordSqlQuery(15);
      metrics.recordSqlQuery(180);

      await cache.set('k1', { ok: true }, 60);
      expect(await cache.get('k1')).toEqual({ ok: true });
      expect(await cache.get('missing')).toBeNull();

      const snap = metrics.getSnapshot();
      expect(snap.http.totalRequests).toBe(3);
      expect(snap.http.totalErrors).toBe(1);
      expect(snap.cache.hits).toBe(1);
      expect(snap.cache.misses).toBe(1);
      expect(snap.cache.hitRatePct).toBe(50);
      expect(snap.sql.totalQueries).toBe(2);
      expect(snap.sql.slowQueries).toBe(1);
      expect(percentile([10, 20, 30, 40, 100], 95)).toBe(100);

      const prom = metrics.toPrometheusText({
        domainEvents: { pending: 3, processing: 1, processed: 10, dead: 0 },
        notifications: { pending: 2, sent: 50, dead: 1 },
        backgroundJobs: { queued: 1, running: 0, completed: 5, failed: 0, dead: 0 },
      });
      expect(prom).toContain('qsystem_http_requests_total 3');
      expect(prom).toContain('qsystem_http_route_p95_ms{route="GET /api/v1/tasks/:id"} 220');
      expect(prom).toContain('qsystem_outbox_events_depth{status="pending"} 3');

      metrics.onModuleDestroy();
      await cache.onModuleDestroy();
    });
  });
});
