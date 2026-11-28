import { Inject, Injectable } from '@nestjs/common';
import { CacheService } from '../../infrastructure/cache/cache.service';
import { HrmAnalyticsService } from '../../org/hrm-analytics.service';
import { PrismaService, type ScopeViewer } from '../../prisma/prisma.service';
import { todayIsoDate } from '../task/domain/task.rules';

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

export interface TaskAnalyticsReport {
  total: number;
  byStatus: Record<string, number>;
  byPriority: Record<string, number>;
  completionRate: number;
  completedThisMonth: number;
  completedLastMonth: number;
  overdue: number;
  monthly: Array<{ month: string; tasks: number }>;
  workload: Array<{ assigneeId: string | null; name: string; active: number; total: number }>;
}

@Injectable()
export class ReportingService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CacheService) private readonly cache: CacheService,
    @Inject(HrmAnalyticsService) private readonly hrmAnalytics: HrmAnalyticsService,
  ) {}

  private cacheEnabled(): boolean {
    return process.env.NODE_ENV !== 'test' && process.env.REPORT_CACHE_ENABLED !== 'false';
  }

  async crmSummary(viewer: ScopeViewer): Promise<CrmSummaryReport> {
    const cacheKey = `report:crm:summary:${viewer.role}:${viewer.id}`;
    if (this.cacheEnabled()) {
      const cached = await this.cache.get<CrmSummaryReport>(cacheKey);
      if (cached) return cached;
    }

    const result = await this.prisma.runAsUser(viewer, async (tx) => {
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

    if (this.cacheEnabled()) {
      await this.cache.set(cacheKey, result, 30);
    }
    return result;
  }

  async taskAnalytics(viewer: ScopeViewer): Promise<TaskAnalyticsReport> {
    const cacheKey = `report:tasks:overview:${viewer.role}:${viewer.id}`;
    if (this.cacheEnabled()) {
      const cached = await this.cache.get<TaskAnalyticsReport>(cacheKey);
      if (cached) return cached;
    }

    const now = new Date();
    const todayStr = todayIsoDate();
    const sixMonthsStart = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 5, 1, 0, 0, 0));
    const thisMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastMonthKey = `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, '0')}`;

    const result = await this.prisma.runAsUser(viewer, async (tx) => {
      const [
        statusGroups,
        priorityGroups,
        overdueCount,
        workloadTotalGroups,
        workloadActiveGroups,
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
        tx.task.groupBy({
          by: ['assigneeId', 'assigneeName'],
          _count: { _all: true },
        }),
        tx.task.groupBy({
          by: ['assigneeId', 'assigneeName'],
          where: { status: { not: 'Hoàn thành' } },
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

      const completed = byStatus['Hoàn thành'] ?? 0;
      return {
        total,
        byStatus,
        byPriority,
        completionRate: total === 0 ? 0 : Math.round((completed / total) * 100),
        completedThisMonth,
        completedLastMonth,
        overdue: overdueCount,
        monthly,
        workload: Array.from(workloadMap.values())
          .sort((a, b) => b.active - a.active || b.total - a.total)
          .slice(0, 5),
      };
    });

    if (this.cacheEnabled()) {
      await this.cache.set(cacheKey, result, 30);
    }
    return result;
  }

  async hrmOverview(viewer: ScopeViewer, month?: string) {
    return this.hrmAnalytics.getDashboard(viewer, month);
  }
}
