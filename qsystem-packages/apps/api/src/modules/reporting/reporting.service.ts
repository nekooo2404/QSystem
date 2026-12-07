import { Inject, Injectable } from '@nestjs/common';
import { CacheService } from '../../infrastructure/cache/cache.service';
import { HrmAnalyticsService } from '../hrm';
import { PrismaService, type ScopeViewer } from '../../prisma/prisma.service';
import { todayIsoDate } from '../task';

const CLOSED_DEAL_STAGES = new Set([
  'WON',
  'LOST',
  'Đã thắng',
  'Đã mất',
  'Chốt thành công',
  'Thất bại',
]);
const WON_DEAL_STAGES = new Set(['WON', 'Đã thắng', 'Chốt thành công']);

/**
 * Dedicated Reporting & Analytics module (CQRS-lite).
 *
 * P1 optimization (Sections 3.1, 3.3, 3.5):
 * - Aggregates directly inside PostgreSQL via Prisma `groupBy` / `count` / `aggregate`
 *   inside a SINGLE `runAsUser` RLS transaction (eliminating full-table `findMany` +
 *   multiple per-call `forUser()` transaction round-trips).
 * - Uses `Task.completedAt` (with fallback to `updatedAt` for legacy rows) so editing
 *   a previously completed task never shifts its completion month.
 * - Aggregates workload by `assigneeId` (not free-text name) and resolves display names.
 */
export interface CrmSummaryReport {
  currency: string;
  pipelineCents: number;
  wonCents: number;
  dealCount: number;
}

export interface TaskDailySeriesPoint {
  date: string;
  due: number;
  completed: number;
  overdue: number;
}

export interface TaskAnalyticsReport {
  total: number;
  byStatus: Record<string, number>;
  byPriority: Record<string, number>;
  completionRate: number;
  completedThisMonth: number;
  completedLastMonth: number;
  overdue: number;
  blockedCount: number;
  dailySeries: TaskDailySeriesPoint[];
  dueDates: string[];
  monthly: Array<{ month: string; tasks: number }>;
  workload: Array<{ assigneeId: string | null; name: string; active: number; total: number }>;
}

export interface ExecutiveDepartmentSummary {
  id: string;
  name: string;
  type: string;
  headcount: number;
  totalTasks: number;
  activeTasks: number;
  overdueTasks: number;
  completionRate: number;
  href: string;
}

export interface ExecutiveDashboardReport {
  generatedAt: string;
  scope: 'SELF' | 'DEPARTMENT' | 'COMPANY';
  tasks: TaskAnalyticsReport;
  crm: CrmSummaryReport | null;
  hrm: Awaited<ReturnType<HrmAnalyticsService['getDashboard']>> | null;
  departments: ExecutiveDepartmentSummary[];
  alerts: Array<{
    id: string;
    severity: 'info' | 'warning' | 'error';
    label: string;
    count: number;
    href: string;
  }>;
  actions: Array<{
    id: string;
    label: string;
    count: number;
    href: string;
  }>;
}

@Injectable()
export class ReportingService {
  private readonly inFlight = new Map<string, Promise<unknown>>();

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CacheService) private readonly cache: CacheService,
    @Inject(HrmAnalyticsService) private readonly hrmAnalytics: HrmAnalyticsService,
  ) {}

  private cacheEnabled(): boolean {
    return process.env.NODE_ENV !== 'test' && process.env.REPORT_CACHE_ENABLED !== 'false';
  }

  private tenantKey(viewer: ScopeViewer): string {
    return viewer.tenantId ?? 'qsystem-default';
  }

  private scopeCacheSegment(viewer: ScopeViewer): string {
    return viewer.role === 'DIRECTOR' ? 'COMPANY' : `${viewer.role}:${viewer.id}`;
  }

  private async cachedSingleFlight<T>(cacheKey: string, ttlSec: number, compute: () => Promise<T>): Promise<T> {
    if (this.cacheEnabled()) {
      const cached = await this.cache.get<T>(cacheKey);
      if (cached) return cached;
      const pending = this.inFlight.get(cacheKey);
      if (pending) return pending as Promise<T>;
    }
    const work = compute().then(async (result) => {
      if (this.cacheEnabled()) {
        await this.cache.set(cacheKey, result, ttlSec);
      }
      return result;
    });
    if (this.cacheEnabled()) {
      this.inFlight.set(cacheKey, work);
      try {
        return await work;
      } finally {
        this.inFlight.delete(cacheKey);
      }
    }
    return work;
  }

  async crmSummary(viewer: ScopeViewer): Promise<CrmSummaryReport> {
    const cacheKey = `report:${this.tenantKey(viewer)}:crm:summary:${this.scopeCacheSegment(viewer)}`;
    return this.cachedSingleFlight(cacheKey, 30, async () => {
      return this.prisma.runAsUser(viewer, async (tx) => {
        const groups = await tx.crmDeal.groupBy({
          by: ['stage', 'probability', 'currency'],
          _sum: { amountCents: true },
          _count: { _all: true },
        });

        let pipelineCents = 0;
        let wonCents = 0;
        let dealCount = 0;
        let currency = 'VND';

        for (const group of groups) {
          if (group.currency) currency = group.currency;
          const amount = Number(group._sum.amountCents ?? 0);
          dealCount += group._count._all;
          if (WON_DEAL_STAGES.has(group.stage)) {
            wonCents += amount;
          }
          if (!CLOSED_DEAL_STAGES.has(group.stage)) {
            const prob = Math.max(0, Math.min(100, group.probability));
            pipelineCents += Math.round((amount * prob) / 100);
          }
        }

        return { currency, pipelineCents, wonCents, dealCount };
      });
    });
  }

  async taskAnalytics(viewer: ScopeViewer): Promise<TaskAnalyticsReport> {
    const cacheKey = `report:${this.tenantKey(viewer)}:tasks:overview:${this.scopeCacheSegment(viewer)}`;
    return this.cachedSingleFlight(cacheKey, 30, async () => {
      const now = new Date();
      const todayStr = todayIsoDate();
      const sixMonthsStart = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 5, 1, 0, 0, 0));
      const thisMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const lastMonthKey = `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, '0')}`;

      const formatIsoUtc = (dt: Date) =>
        `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
      const addDaysIso = (baseIso: string, delta: number) => {
        const [y, m, d] = baseIso.split('-').map(Number);
        const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + delta));
        return formatIsoUtc(dt);
      };
      const calStart = addDaysIso(todayStr, -45);
      const calEnd = addDaysIso(todayStr, 60);
      const [ty, tm, td] = todayStr.split('-').map(Number);
      const todayDow = new Date(Date.UTC(ty, (tm || 1) - 1, td || 1)).getUTCDay();
      const diffToMon = todayDow === 0 ? -6 : 1 - todayDow;
      const weekMondayIso = addDaysIso(todayStr, diffToMon);
      const seriesStart = weekMondayIso < todayStr ? weekMondayIso : todayStr;
      const seriesEnd = addDaysIso(todayStr, 6);

      return this.prisma.runAsUser(viewer, async (tx) => {
      const [
        statusGroups,
        priorityGroups,
        overdueCount,
        blockedCount,
        workloadTotalGroups,
        workloadActiveGroups,
        dueStatusGroups,
        recentCompletedTasks,
      ] = await Promise.all([
        tx.task.groupBy({
          by: ['status'],
          _count: { _all: true },
        }),
        tx.task.groupBy({
          by: ['priority'],
          _count: { _all: true },
        }),
        tx.task.count({
          where: {
            status: { not: 'Hoàn thành' },
            dueDate: { lt: todayStr },
          },
        }),
        tx.task.count({
          where: {
            status: { not: 'Hoàn thành' },
            blockedBy: {
              some: {
                dependsOnTask: { status: { not: 'Hoàn thành' } },
              },
            },
          },
        }),
        tx.task.groupBy({
          by: ['assigneeId', 'assigneeName'],
          _count: { _all: true },
        }),
        tx.task.groupBy({
          by: ['assigneeId', 'assigneeName'],
          where: { status: { not: 'Hoàn thành' } },
          _count: { _all: true },
        }),
        tx.task.groupBy({
          by: ['dueDate', 'status'],
          where: {
            dueDate: { gte: calStart, lte: calEnd },
          },
          _count: { _all: true },
        }),
        // Only load minimal timestamp fields for completed tasks in the 6-month window
        tx.task.findMany({
          where: {
            status: 'Hoàn thành',
            OR: [
              { completedAt: { gte: sixMonthsStart } },
              { completedAt: null, updatedAt: { gte: sixMonthsStart } },
            ],
          },
          select: { completedAt: true, updatedAt: true },
        }),
      ]);

      const byStatus: Record<string, number> = {
        'Cần làm': 0,
        'Đang làm': 0,
        'Chờ duyệt': 0,
        'Hoàn thành': 0,
      };
      let total = 0;
      for (const g of statusGroups) {
        byStatus[g.status] = g._count._all;
        total += g._count._all;
      }

      const byPriority: Record<string, number> = { LOW: 0, NORMAL: 0, HIGH: 0, URGENT: 0 };
      for (const g of priorityGroups) {
        byPriority[g.priority] = g._count._all;
      }

      // Workload keyed stably by assigneeId (fallback to name only for unassigned rows)
      const workloadMap = new Map<
        string,
        { assigneeId: string | null; name: string; active: number; total: number }
      >();
      for (const g of workloadTotalGroups) {
        const key = g.assigneeId ?? `unassigned:${g.assigneeName || 'Chưa phân công'}`;
        const existing = workloadMap.get(key) ?? {
          assigneeId: g.assigneeId ?? null,
          name: g.assigneeName || 'Chưa phân công',
          active: 0,
          total: 0,
        };
        existing.total += g._count._all;
        workloadMap.set(key, existing);
      }
      for (const g of workloadActiveGroups) {
        const key = g.assigneeId ?? `unassigned:${g.assigneeName || 'Chưa phân công'}`;
        const existing = workloadMap.get(key) ?? {
          assigneeId: g.assigneeId ?? null,
          name: g.assigneeName || 'Chưa phân công',
          active: 0,
          total: 0,
        };
        existing.active += g._count._all;
        workloadMap.set(key, existing);
      }

      // Bucket completions by completedAt (immutable completion timestamp, fallback to updatedAt)
      const monthlyCounts = new Map<string, number>();
      let completedThisMonth = 0;
      let completedLastMonth = 0;
      for (const t of recentCompletedTasks) {
        const doneDate = t.completedAt ?? t.updatedAt;
        const dt = new Date(doneDate);
        const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
        monthlyCounts.set(key, (monthlyCounts.get(key) ?? 0) + 1);
        if (key === thisMonthKey) completedThisMonth += 1;
        if (key === lastMonthKey) completedLastMonth += 1;
      }

      const monthly: { month: string; tasks: number }[] = [];
      for (let i = 5; i >= 0; i -= 1) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        monthly.push({ month: `T${d.getMonth() + 1}`, tasks: monthlyCounts.get(key) ?? 0 });
      }

      // Aggregate calendar due dates and daily due/completed/overdue series from SQL groupBy
      const dueDateSet = new Set<string>();
      const dailyBucket = new Map<string, { due: number; completed: number; overdue: number }>();
      for (const g of dueStatusGroups) {
        if (!g.dueDate) continue;
        dueDateSet.add(g.dueDate);
        const count = g._count._all;
        const entry = dailyBucket.get(g.dueDate) ?? { due: 0, completed: 0, overdue: 0 };
        entry.due += count;
        if (g.status === 'Hoàn thành') {
          entry.completed += count;
        } else if (g.dueDate < todayStr) {
          entry.overdue += count;
        }
        dailyBucket.set(g.dueDate, entry);
      }

      const dailySeries: TaskDailySeriesPoint[] = [];
      let cursorIso = seriesStart;
      for (let guard = 0; guard < 21 && cursorIso <= seriesEnd; guard += 1) {
        const entry = dailyBucket.get(cursorIso) ?? { due: 0, completed: 0, overdue: 0 };
        dailySeries.push({
          date: cursorIso,
          due: entry.due,
          completed: entry.completed,
          overdue: entry.overdue,
        });
        cursorIso = addDaysIso(cursorIso, 1);
      }

      const completed = byStatus['Hoàn thành'] ?? 0;
      return {
        total,
        byStatus,
        byPriority,
        completionRate: total === 0 ? 0 : Math.round((completed / total) * 100),
        completedThisMonth,
        completedLastMonth,
        overdue: overdueCount,
        blockedCount,
        dailySeries,
        dueDates: Array.from(dueDateSet).sort(),
        monthly,
        workload: Array.from(workloadMap.values())
          .sort((a, b) => b.active - a.active || b.total - a.total)
          .slice(0, 5),
      };
      });
    });
  }

  async hrmOverview(viewer: ScopeViewer, month?: string) {
    return this.hrmAnalytics.getDashboard(viewer, month);
  }

  async executiveDashboard(viewer: ScopeViewer, month?: string): Promise<ExecutiveDashboardReport> {
    const cacheKey = `report:${this.tenantKey(viewer)}:executive:${this.scopeCacheSegment(viewer)}:${month ?? 'current'}`;
    if (this.cacheEnabled()) {
      const cached = await this.cache.get<ExecutiveDashboardReport>(cacheKey);
      if (cached) return cached;
    }

    const todayStr = todayIsoDate();
    const [tasks, crm, hrm, departments] = await Promise.all([
      this.taskAnalytics(viewer),
      viewer.role === 'EMPLOYEE' ? Promise.resolve(null) : this.crmSummary(viewer),
      viewer.role === 'EMPLOYEE' ? Promise.resolve(null) : this.hrmOverview(viewer, month),
      this.prisma.runAsUser(viewer, async (tx) => {
        const [depts, userCounts, deptTaskTotals, deptTaskDone, deptTaskOverdue] = await Promise.all([
          tx.department.findMany({
            select: { id: true, name: true, type: true },
            orderBy: { name: 'asc' },
          }),
          tx.user.groupBy({
            by: ['departmentId'],
            where: { status: 'ACTIVE', departmentId: { not: null } },
            _count: { _all: true },
          }),
          tx.task.groupBy({
            by: ['departmentId'],
            where: { departmentId: { not: null } },
            _count: { _all: true },
          }),
          tx.task.groupBy({
            by: ['departmentId'],
            where: { departmentId: { not: null }, status: 'Hoàn thành' },
            _count: { _all: true },
          }),
          tx.task.groupBy({
            by: ['departmentId'],
            where: {
              departmentId: { not: null },
              status: { not: 'Hoàn thành' },
              dueDate: { lt: todayStr },
            },
            _count: { _all: true },
          }),
        ]);
        const headcountMap = new Map(userCounts.map((r) => [r.departmentId, r._count._all]));
        const totalMap = new Map(deptTaskTotals.map((r) => [r.departmentId, r._count._all]));
        const doneMap = new Map(deptTaskDone.map((r) => [r.departmentId, r._count._all]));
        const overdueMap = new Map(deptTaskOverdue.map((r) => [r.departmentId, r._count._all]));

        return depts.map((dept) => {
          const totalTasks = totalMap.get(dept.id) ?? 0;
          const doneTasks = doneMap.get(dept.id) ?? 0;
          const overdueTasks = overdueMap.get(dept.id) ?? 0;
          const activeTasks = Math.max(0, totalTasks - doneTasks);
          return {
            id: dept.id,
            name: dept.name,
            type: dept.type,
            headcount: headcountMap.get(dept.id) ?? 0,
            totalTasks,
            activeTasks,
            overdueTasks,
            completionRate: totalTasks === 0 ? 0 : Math.round((doneTasks / totalTasks) * 100),
            href: `/org?departmentId=${encodeURIComponent(dept.id)}`,
          } satisfies ExecutiveDepartmentSummary;
        });
      }),
    ]);
    const overdue = tasks.overdue;
    const pendingApprovals = tasks.byStatus['Chờ duyệt'] ?? 0;
    const activeWorkload = tasks.total - (tasks.byStatus['Hoàn thành'] ?? 0);
    const pendingLeaves = hrm?.attendanceAndLeave.pendingLeaves ?? 0;
    const expiringContracts = hrm?.contracts.expiringSoon30Days.length ?? 0;
    const scope = viewer.role === 'DIRECTOR' ? 'COMPANY' : viewer.role === 'MANAGER' ? 'DEPARTMENT' : 'SELF';
    const alerts: ExecutiveDashboardReport['alerts'] = [
      ...(overdue > 0
        ? [{ id: 'overdue', severity: 'error' as const, label: 'Công việc quá hạn', count: overdue, href: '/?view=overdue' }]
        : []),
      ...(pendingLeaves > 0
        ? [{ id: 'pending-leave', severity: 'warning' as const, label: 'Nghỉ phép chờ xử lý', count: pendingLeaves, href: '/org?muc=nghi-phep' }]
        : []),
      ...(expiringContracts > 0
        ? [{ id: 'expiring-contracts', severity: 'warning' as const, label: 'Hợp đồng sắp hết hạn', count: expiringContracts, href: '/org' }]
        : []),
    ];
    const actions: ExecutiveDashboardReport['actions'] = [
      { id: 'approvals', label: 'Việc chờ phê duyệt', count: pendingApprovals, href: '/?view=pending' },
      { id: 'workload', label: 'Việc đang mở', count: activeWorkload, href: '/tasks' },
      ...(viewer.role === 'DIRECTOR' || viewer.role === 'MANAGER'
        ? [{ id: 'payroll', label: 'Kỳ lương cần kiểm tra', count: hrm?.payroll.current?.status === 'DRAFT' ? 1 : 0, href: '/org?muc=bang-luong' }]
        : []),
    ];
    const result = {
      generatedAt: new Date().toISOString(),
      scope,
      tasks,
      crm,
      hrm,
      departments,
      alerts,
      actions,
    } satisfies ExecutiveDashboardReport;
    if (this.cacheEnabled()) await this.cache.set(cacheKey, result, 15);
    return result;
  }
}
