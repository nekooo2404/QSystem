import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { HrmCandidateStage, HrmContractType } from '@prisma/client';
import { RequestAccountDeletionSchema, UpdateLegalHoldSchema } from '@qsystem/contracts';
import { AuditService } from '../common/audit.service';
import { PrismaService, type ScopeViewer } from '../prisma/prisma.service';
import { getVnCurrentMonth, getVnTodayUtcStart } from './vn-time';

interface SafeParseSchema<T> {
  safeParse(
    input: unknown,
  ): { success: true; data: T } | { success: false; error: { issues: unknown } };
}

function parseOrBadRequest<T>(schema: SafeParseSchema<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new HttpException(
      { code: 'INVALID_INPUT', message: 'Validation failed', details: result.error.issues },
      HttpStatus.BAD_REQUEST,
    );
  }
  return result.data;
}

const ACCOUNT_DELETION_GRACE_DAYS = 30;
const RETENTION_AUDIT_ACTIONS = [
  'PERSONAL_DATA_EXPORT',
  'ACCOUNT_DELETION_REQUESTED',
  'ACCOUNT_DELETION_CANCELLED',
  'LEGAL_HOLD_UPDATED',
  'DATA_RETENTION_PURGE_RUN',
];

@Injectable()
export class HrmAnalyticsService {
  private static readonly DASHBOARD_CACHE_MAX = 500;
  private readonly dashboardCache = new Map<string, { value: unknown; expiresAt: number }>();
  private readonly dashboardInFlight = new Map<string, Promise<unknown>>();

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private dashboardTtlMs(): number {
    if (process.env.NODE_ENV === 'test') return 0;
    const raw = Number(process.env.HRM_DASHBOARD_CACHE_TTL_MS ?? 15_000);
    return Number.isFinite(raw) && raw >= 0 ? raw : 15_000;
  }

  private invalidateDashboardCache(): void {
    this.dashboardCache.clear();
  }

  private async getScopedUserIds(viewer: ScopeViewer): Promise<string[] | null> {
    if (viewer.role === 'DIRECTOR') return null;
    if (viewer.role === 'EMPLOYEE') return [viewer.id];
    const team = await this.prisma.user.findMany({
      where: {
        OR: [
          { id: viewer.id },
          { reportsToId: viewer.id },
          ...(viewer.managedDepartmentIds.length > 0
            ? [{ departmentId: { in: viewer.managedDepartmentIds } }]
            : []),
        ],
      },
      select: { id: true },
    });
    return team.map((u) => u.id);
  }

  // ==================== EXECUTIVE HRM DASHBOARD & ANALYTICS ====================

  async getDashboard(viewer: ScopeViewer, monthParam?: string) {
    const now = new Date();
    const defaultMonth = getVnCurrentMonth(now);
    const month = monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : defaultMonth;
    const ttlMs = this.dashboardTtlMs();
    // Scope key: DIRECTOR shares company-wide cache; Manager/Employee are scoped per viewer
    const cacheKey = `${viewer.role === 'DIRECTOR' ? 'COMPANY' : viewer.id}:${month}`;

    if (ttlMs > 0) {
      const hit = this.dashboardCache.get(cacheKey);
      if (hit && hit.expiresAt > Date.now()) {
        return hit.value as ReturnType<HrmAnalyticsService['computeDashboard']>;
      }
      const pending = this.dashboardInFlight.get(cacheKey);
      if (pending) {
        return pending as ReturnType<HrmAnalyticsService['computeDashboard']>;
      }
    }

    const work = this.computeDashboard(viewer, month, now).then((result) => {
      if (ttlMs > 0) {
        if (this.dashboardCache.size >= HrmAnalyticsService.DASHBOARD_CACHE_MAX) {
          const oldest = this.dashboardCache.keys().next().value;
          if (oldest) this.dashboardCache.delete(oldest);
        }
        this.dashboardCache.set(cacheKey, { value: result, expiresAt: Date.now() + ttlMs });
      }
      return result;
    });

    if (ttlMs > 0) {
      this.dashboardInFlight.set(cacheKey, work);
      try {
        return await work;
      } finally {
        this.dashboardInFlight.delete(cacheKey);
      }
    }
    return work;
  }

  private async computeDashboard(viewer: ScopeViewer, month: string, now: Date) {
    const scopedIds = await this.getScopedUserIds(viewer);
    const userWhere = scopedIds ? { id: { in: scopedIds } } : {};
    const byUserIdWhere = scopedIds ? { userId: { in: scopedIds } } : {};
    const todayUtc = getVnTodayUtcStart(now);
    const in30DaysUtc = new Date(todayUtc.getTime() + 30 * 86_400_000);

    const [
      users,
      departments,
      activeContracts,
      presentRecordsCount,
      lateRecordsCount,
      leaveGroups,
      otRows,
      payrollPeriods,
      jobGroups,
      candidateGroups,
      onboardingPlans,
      latestCycle,
      courses,
      trashedPostsCount,
      expiredTrashCount,
    ] = await Promise.all([
      this.prisma.user.findMany({
        where: userWhere,
        select: {
          id: true,
          name: true,
          status: true,
          departmentId: true,
          deletionScheduledFor: true,
          legalHold: true,
        },
      }),
      this.prisma.department.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      this.prisma.hrmContract.findMany({
        where: { status: 'ACTIVE', ...byUserIdWhere },
        include: { user: { select: { name: true } } },
        orderBy: { endDate: 'asc' },
      }),
      this.prisma.attendanceRecord.count({
        where: { date: { startsWith: month }, ...byUserIdWhere },
      }),
      this.prisma.attendanceRecord.count({
        where: { date: { startsWith: month }, lateMinutes: { gt: 0 }, ...byUserIdWhere },
      }),
      this.prisma.leaveRequest.groupBy({
        by: ['status'],
        where: { fromDate: { startsWith: month }, ...byUserIdWhere },
        _count: { _all: true },
      }),
      this.prisma.hrmOvertimeRequest.findMany({
        where: { date: { startsWith: month }, status: 'APPROVED', ...byUserIdWhere },
        select: { minutes: true, multiplier: true },
      }),
      this.prisma.hrmPayrollPeriod.findMany({
        orderBy: { month: 'desc' },
        take: 6,
        include: {
          payslips: {
            where: byUserIdWhere,
            select: {
              grossSalaryVnd: true,
              netSalaryVnd: true,
              erInsuranceTotalVnd: true,
              pitTaxVnd: true,
            },
          },
        },
      }),
      this.prisma.hrmJobPosting.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.hrmCandidate.groupBy({
        by: ['stage'],
        _count: { _all: true },
      }),
      this.prisma.hrmOnboardingPlan.findMany({
        where: scopedIds ? { userId: { in: scopedIds } } : {},
        include: { tasks: { select: { isDone: true } } },
      }),
      this.prisma.hrmReviewCycle.findFirst({
        orderBy: { createdAt: 'desc' },
        include: {
          reviews: {
            where: byUserIdWhere,
            select: { status: true, finalScore: true, ratingGrade: true },
          },
        },
      }),
      this.prisma.hrmTrainingCourse.findMany({
        include: {
          enrollments: {
            where: byUserIdWhere,
            select: { status: true, certificateNo: true },
          },
        },
      }),
      this.prisma.socialPost.count({
        where: { deletedAt: { not: null }, ...(scopedIds ? { authorId: { in: scopedIds } } : {}) },
      }),
      this.prisma.socialPost.count({
        where: {
          deletedAt: { not: null },
          purgeAt: { lte: now },
          ...(scopedIds ? { authorId: { in: scopedIds } } : {}),
        },
      }),
    ]);

    // 1. Headcount & Department distribution
    const activeUsers = users.filter((u) => u.status === 'ACTIVE');
    const deptCounts = new Map<string, number>();
    for (const u of activeUsers) {
      const key = u.departmentId ?? '__none__';
      deptCounts.set(key, (deptCounts.get(key) ?? 0) + 1);
    }
    const deptNameMap = new Map(departments.map((d) => [d.id, d.name]));
    const byDepartment = Array.from(deptCounts.entries())
      .map(([deptId, count]) => ({
        departmentId: deptId === '__none__' ? null : deptId,
        departmentName:
          deptId === '__none__' ? 'Chưa phân phòng ban' : (deptNameMap.get(deptId) ?? 'Phòng ban'),
        count,
        pct: activeUsers.length > 0 ? Math.round((count / activeUsers.length) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);

    // 2. Contracts breakdown & expiring within 30 days (anchored to VN midnight UTC)
    const contractByType: Record<HrmContractType, number> = {
      PROBATION: 0,
      FIXED_TERM: 0,
      INDEFINITE: 0,
      SEASONAL: 0,
    };
    const expiringSoon30Days: Array<{
      id: string;
      contractNo: string;
      userName: string;
      type: HrmContractType;
      endDate: string;
    }> = [];
    for (const c of activeContracts) {
      contractByType[c.type] += 1;
      if (c.endDate && c.endDate >= todayUtc && c.endDate <= in30DaysUtc) {
        expiringSoon30Days.push({
          id: c.id,
          contractNo: c.contractNo,
          userName: c.user.name,
          type: c.type,
          endDate: c.endDate.toISOString().slice(0, 10),
        });
      }
    }

    // 3. Attendance, Leave & OT
    const approvedOtHours =
      Math.round((otRows.reduce((s, r) => s + r.minutes, 0) / 60) * 10) / 10;
    const otWeightedHours =
      Math.round((otRows.reduce((s, r) => s + (r.minutes / 60) * r.multiplier, 0)) * 10) / 10;
    let pendingLeaves = 0;
    let approvedLeaves = 0;
    for (const lg of leaveGroups) {
      if (lg.status === 'PENDING' || lg.status === 'Chờ duyệt') pendingLeaves += lg._count._all;
      if (lg.status === 'APPROVED' || lg.status === 'Đã duyệt') approvedLeaves += lg._count._all;
    }

    // 4. Payroll summary & 6-month history (scoped)
    const payrollHistory = payrollPeriods
      .map((p) => {
        const gross = p.payslips.reduce((s, sl) => s + sl.grossSalaryVnd, 0);
        const net = p.payslips.reduce((s, sl) => s + sl.netSalaryVnd, 0);
        const erIns = p.payslips.reduce((s, sl) => s + sl.erInsuranceTotalVnd, 0);
        const pit = p.payslips.reduce((s, sl) => s + sl.pitTaxVnd, 0);
        return {
          month: p.month,
          status: p.status,
          headcount: p.payslips.length,
          totalGrossVnd: gross,
          totalNetVnd: net,
          totalEmployerIns: erIns,
          totalPitTaxVnd: pit,
        };
      })
      .reverse();
    const selectedPayroll = payrollHistory.find((p) => p.month === month) ?? null;

    // 5. Recruitment funnel & Onboarding progress
    const stageCounts: Record<HrmCandidateStage, number> = {
      APPLIED: 0,
      SCREENING: 0,
      INTERVIEW: 0,
      OFFER: 0,
      HIRED: 0,
      REJECTED: 0,
    };
    let totalCandidates = 0;
    for (const cg of candidateGroups) {
      stageCounts[cg.stage] = cg._count._all;
      totalCandidates += cg._count._all;
    }
    let openJobs = 0;
    let totalJobs = 0;
    for (const jg of jobGroups) {
      totalJobs += jg._count._all;
      if (jg.status === 'OPEN') openJobs += jg._count._all;
    }

    const planProgressList = onboardingPlans.map((p) => {
      const total = p.tasks.length;
      const done = p.tasks.filter((t) => t.isDone).length;
      return total > 0 ? Math.round((done / total) * 100) : 0;
    });
    const avgOnboardingProgressPct =
      planProgressList.length > 0
        ? Math.round(
            planProgressList.reduce((s, pct) => s + pct, 0) / planProgressList.length,
          )
        : 0;

    // 6. Performance & Training
    const gradeDistribution: Record<string, number> = {
      'Xuất sắc': 0,
      Tốt: 0,
      'Đạt yêu cầu': 0,
      'Cần cải thiện': 0,
    };
    const cycleReviews = latestCycle?.reviews ?? [];
    const scoredReviews = cycleReviews.filter((r) => r.finalScore !== null);
    for (const r of cycleReviews) {
      if (r.ratingGrade && gradeDistribution[r.ratingGrade] !== undefined) {
        gradeDistribution[r.ratingGrade] += 1;
      }
    }
    const avgFinalScore =
      scoredReviews.length > 0
        ? Math.round(
            (scoredReviews.reduce((s, r) => s + (r.finalScore ?? 0), 0) / scoredReviews.length) *
              10,
          ) / 10
        : null;

    const totalEnrollments = courses.reduce((s, c) => s + c.enrollments.length, 0);
    const certificatesIssued = courses.reduce(
      (s, c) => s + c.enrollments.filter((e) => e.status === 'COMPLETED' && e.certificateNo).length,
      0,
    );

    return {
      month,
      generatedAt: now.toISOString(),
      headcount: {
        total: users.length,
        active: activeUsers.length,
        suspended: users.filter((u) => u.status === 'SUSPENDED').length,
        deactivated: users.filter((u) => u.status === 'DEACTIVATED').length,
        pendingDeletion: users.filter((u) => u.deletionScheduledFor !== null).length,
        legalHoldCount: users.filter((u) => u.legalHold).length,
      },
      byDepartment,
      contracts: {
        activeTotal: activeContracts.length,
        byType: contractByType,
        expiringSoon30Days,
      },
      attendanceAndLeave: {
        month,
        presentRecords: presentRecordsCount,
        lateRecords: lateRecordsCount,
        approvedOtHours,
        otWeightedHours,
        pendingLeaves,
        approvedLeaves,
      },
      payroll: {
        month,
        current: selectedPayroll,
        history: payrollHistory,
      },
      recruitment: {
        openJobs,
        totalJobs,
        totalCandidates,
        hiredCount: stageCounts.HIRED,
        stageCounts,
        activeOnboardingPlans: onboardingPlans.filter((p) => p.status === 'IN_PROGRESS').length,
        completedOnboardingPlans: onboardingPlans.filter((p) => p.status === 'COMPLETED').length,
        avgOnboardingProgressPct,
      },
      performanceAndTraining: {
        latestCycleName: latestCycle?.name ?? null,
        latestCyclePeriod: latestCycle?.periodLabel ?? null,
        totalReviews: cycleReviews.length,
        finalizedReviews: cycleReviews.filter((r) => r.status === 'FINALIZED').length,
        avgFinalScore,
        gradeDistribution,
        openCourses: courses.filter((c) => c.status === 'OPEN' || c.status === 'IN_PROGRESS').length,
        totalCourses: courses.length,
        totalEnrollments,
        certificatesIssued,
      },
      retention: {
        trashedPostsCount,
        expiredTrashCount,
        pendingAccountDeletions: users.filter((u) => u.deletionScheduledFor !== null).length,
        legalHoldUsersCount: users.filter((u) => u.legalHold).length,
      },
    };
  }

  // ==================== PERSONAL DATA EXPORT & 30-DAY DELETION POLICY ====================

  async getPrivacyStatus(viewer: ScopeViewer) {
    const user = await this.prisma.user.findUnique({
      where: { id: viewer.id },
      select: {
        id: true,
        email: true,
        name: true,
        status: true,
        deletionRequestedAt: true,
        deletionScheduledFor: true,
        deletionReason: true,
        legalHold: true,
        legalHoldReason: true,
      },
    });
    if (!user) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'User not found' }, HttpStatus.NOT_FOUND);
    }

    const now = Date.now();
    const daysRemaining = user.deletionScheduledFor
      ? Math.max(0, Math.ceil((user.deletionScheduledFor.getTime() - now) / 86_400_000))
      : null;

    return {
      userId: user.id,
      email: user.email,
      name: user.name,
      status: user.status,
      deletionRequestedAt: user.deletionRequestedAt ? user.deletionRequestedAt.toISOString() : null,
      deletionScheduledFor: user.deletionScheduledFor
        ? user.deletionScheduledFor.toISOString()
        : null,
      daysRemaining,
      deletionReason: user.deletionReason,
      legalHold: user.legalHold,
      legalHoldReason: user.legalHoldReason,
      policy: {
        trashRetentionDays: 30,
        maxSystemPurgeDays: 90,
        accountDeletionGraceDays: ACCOUNT_DELETION_GRACE_DAYS,
      },
    };
  }

  async exportPersonalData(viewer: ScopeViewer) {
    const [
      user,
      hrmProfile,
      contracts,
      documents,
      attendanceRecords,
      leaveRequests,
      overtimeRequests,
      payslips,
      performanceReviews,
      trainingEnrollments,
      socialPosts,
      socialComments,
      socialMessages,
    ] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: viewer.id },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          status: true,
          jobTitle: true,
          birthDate: true,
          bio: true,
          createdAt: true,
          deletionRequestedAt: true,
          deletionScheduledFor: true,
          legalHold: true,
          department: { select: { id: true, name: true } },
        },
      }),
      this.prisma.hrmEmployeeProfile.findUnique({ where: { userId: viewer.id } }),
      this.prisma.hrmContract.findMany({
        where: { userId: viewer.id },
        orderBy: { startDate: 'desc' },
      }),
      this.prisma.hrmDocument.findMany({
        where: { userId: viewer.id },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.attendanceRecord.findMany({
        where: { userId: viewer.id },
        orderBy: { date: 'desc' },
        take: 365,
      }),
      this.prisma.leaveRequest.findMany({
        where: { userId: viewer.id },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.hrmOvertimeRequest.findMany({
        where: { userId: viewer.id },
        orderBy: { date: 'desc' },
      }),
      this.prisma.hrmPayslip.findMany({
        where: { userId: viewer.id },
        include: { period: { select: { month: true, status: true } } },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.hrmPerformanceReview.findMany({
        where: { userId: viewer.id },
        include: {
          cycle: { select: { name: true, periodLabel: true } },
          goals: true,
        },
      }),
      this.prisma.hrmTrainingEnrollment.findMany({
        where: { userId: viewer.id },
        include: { course: { select: { code: true, title: true, category: true } } },
      }),
      this.prisma.socialPost.findMany({
        where: { authorId: viewer.id },
        select: {
          id: true,
          category: true,
          visibility: true,
          content: true,
          deletedAt: true,
          purgeAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      this.prisma.socialComment.findMany({
        where: { authorId: viewer.id },
        select: { id: true, postId: true, content: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      this.prisma.socialMessage.findMany({
        where: { senderId: viewer.id },
        select: {
          id: true,
          conversationId: true,
          content: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
    ]);

    await this.audit.writeAudit({
      actorId: viewer.id,
      action: 'PERSONAL_DATA_EXPORT',
      entity: 'User',
      entityId: viewer.id,
      newData: {
        contracts: contracts.length,
        payslips: payslips.length,
        posts: socialPosts.length,
      },
    });

    return {
      exportedAt: new Date().toISOString(),
      policy: {
        trashRetentionDays: 30,
        maxSystemPurgeDays: 90,
        accountDeletionGraceDays: ACCOUNT_DELETION_GRACE_DAYS,
      },
      user,
      hrmProfile,
      contracts,
      documents,
      attendanceRecords,
      leaveRequests,
      overtimeRequests,
      payslips,
      performanceReviews,
      trainingEnrollments,
      socialPosts,
      socialComments,
      socialMessages,
    };
  }

  async requestAccountDeletion(viewer: ScopeViewer, raw: unknown) {
    const input = parseOrBadRequest(RequestAccountDeletionSchema, raw ?? {});
    const user = await this.prisma.user.findUnique({
      where: { id: viewer.id },
      select: { id: true, legalHold: true, legalHoldReason: true },
    });
    if (!user) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'User not found' }, HttpStatus.NOT_FOUND);
    }
    if (user.legalHold) {
      throw new HttpException(
        {
          code: 'LEGAL_HOLD',
          message:
            user.legalHoldReason ||
            'Account is currently under legal/security hold and cannot be deleted',
        },
        HttpStatus.CONFLICT,
      );
    }

    const now = new Date();
    const scheduledFor = new Date(now.getTime() + ACCOUNT_DELETION_GRACE_DAYS * 86_400_000);
    await this.prisma.user.update({
      where: { id: viewer.id },
      data: {
        deletionRequestedAt: now,
        deletionScheduledFor: scheduledFor,
        deletionReason: input.reason ?? null,
      },
    });

    await this.audit.writeAudit({
      actorId: viewer.id,
      action: 'ACCOUNT_DELETION_REQUESTED',
      entity: 'User',
      entityId: viewer.id,
      newData: {
        scheduledFor: scheduledFor.toISOString(),
        reason: input.reason ?? null,
      },
    });

    this.invalidateDashboardCache();
    return this.getPrivacyStatus(viewer);
  }

  async cancelAccountDeletion(viewer: ScopeViewer) {
    await this.prisma.user.update({
      where: { id: viewer.id },
      data: {
        deletionRequestedAt: null,
        deletionScheduledFor: null,
        deletionReason: null,
      },
    });

    await this.audit.writeAudit({
      actorId: viewer.id,
      action: 'ACCOUNT_DELETION_CANCELLED',
      entity: 'User',
      entityId: viewer.id,
      newData: { cancelledAt: new Date().toISOString() },
    });

    this.invalidateDashboardCache();
    return this.getPrivacyStatus(viewer);
  }

  // ==================== GOVERNANCE: LEGAL HOLD & AUTO-PURGE (DIRECTOR) ====================

  private assertDirector(viewer: ScopeViewer) {
    if (viewer.role !== 'DIRECTOR') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only directors can manage data retention governance' },
        HttpStatus.FORBIDDEN,
      );
    }
  }

  async setLegalHold(viewer: ScopeViewer, targetUserId: string, raw: unknown) {
    this.assertDirector(viewer);
    const input = parseOrBadRequest(UpdateLegalHoldSchema, raw);
    const target = await this.prisma.user.findUnique({ where: { id: targetUserId } });
    if (!target) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'User not found' }, HttpStatus.NOT_FOUND);
    }

    const updated = await this.prisma.user.update({
      where: { id: targetUserId },
      data: {
        legalHold: input.legalHold,
        legalHoldReason: input.legalHold ? (input.legalHoldReason ?? 'Lưu giữ pháp lý / kiểm toán') : null,
      },
      select: {
        id: true,
        name: true,
        email: true,
        legalHold: true,
        legalHoldReason: true,
        deletionScheduledFor: true,
      },
    });

    await this.audit.writeAudit({
      actorId: viewer.id,
      action: 'LEGAL_HOLD_UPDATED',
      entity: 'User',
      entityId: targetUserId,
      newData: { legalHold: updated.legalHold, reason: updated.legalHoldReason },
    });

    this.invalidateDashboardCache();
    return {
      ...updated,
      deletionScheduledFor: updated.deletionScheduledFor
        ? updated.deletionScheduledFor.toISOString()
        : null,
    };
  }

  async getGovernanceOverview(viewer: ScopeViewer) {
    this.assertDirector(viewer);
    const now = new Date();
    const [users, trashedPostsCount, expiredTrashCount, recentAuditLogs] = await Promise.all([
      this.prisma.user.findMany({
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          status: true,
          deletionRequestedAt: true,
          deletionScheduledFor: true,
          deletionReason: true,
          legalHold: true,
          legalHoldReason: true,
          department: { select: { name: true } },
        },
        orderBy: [{ legalHold: 'desc' }, { deletionScheduledFor: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.socialPost.count({ where: { deletedAt: { not: null } } }),
      this.prisma.socialPost.count({
        where: { deletedAt: { not: null }, purgeAt: { lte: now } },
      }),
      this.prisma.auditLog.findMany({
        where: { action: { in: RETENTION_AUDIT_ACTIONS } },
        include: { actor: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
    ]);

    return {
      trashedPostsCount,
      expiredTrashCount,
      users: users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        status: u.status,
        departmentName: u.department?.name ?? null,
        deletionRequestedAt: u.deletionRequestedAt ? u.deletionRequestedAt.toISOString() : null,
        deletionScheduledFor: u.deletionScheduledFor ? u.deletionScheduledFor.toISOString() : null,
        deletionReason: u.deletionReason,
        legalHold: u.legalHold,
        legalHoldReason: u.legalHoldReason,
      })),
      recentAuditLogs: recentAuditLogs.map((a) => ({
        id: a.id,
        actorName: a.actor?.name ?? 'Hệ thống',
        action: a.action,
        entity: a.entity,
        entityId: a.entityId,
        newData: a.newData,
        createdAt: a.createdAt.toISOString(),
      })),
    };
  }

  async purgeExpiredData(viewer: ScopeViewer) {
    this.assertDirector(viewer);
    const now = new Date();

    // 1. Purge expired trashed posts (except authors on legal hold)
    const expiredPosts = await this.prisma.socialPost.findMany({
      where: { deletedAt: { not: null }, purgeAt: { lte: now } },
      select: { id: true, author: { select: { legalHold: true } } },
    });
    const eligiblePostIds = expiredPosts.filter((p) => !p.author.legalHold).map((p) => p.id);
    const skippedLegalHoldPosts = expiredPosts.length - eligiblePostIds.length;
    if (eligiblePostIds.length > 0) {
      await this.prisma.socialPost.deleteMany({ where: { id: { in: eligiblePostIds } } });
    }

    // 2. Finalize due account deletions (except legalHold users)
    const dueAccounts = await this.prisma.user.findMany({
      where: { deletionScheduledFor: { lte: now }, status: { not: 'DEACTIVATED' } },
      select: { id: true, legalHold: true },
    });
    const eligibleAccountIds = dueAccounts.filter((u) => !u.legalHold).map((u) => u.id);
    const skippedLegalHoldAccounts = dueAccounts.length - eligibleAccountIds.length;
    if (eligibleAccountIds.length > 0) {
      await this.prisma.user.updateMany({
        where: { id: { in: eligibleAccountIds } },
        data: { status: 'DEACTIVATED', deactivatedAt: now },
      });
      await this.prisma.refreshToken.deleteMany({ where: { userId: { in: eligibleAccountIds } } });
    }

    const summary = {
      executedAt: now.toISOString(),
      purgedPosts: eligiblePostIds.length,
      purgedAccounts: eligibleAccountIds.length,
      skippedLegalHoldPosts,
      skippedLegalHoldAccounts,
    };

    await this.audit.writeAudit({
      actorId: viewer.id,
      action: 'DATA_RETENTION_PURGE_RUN',
      entity: 'SystemRetention',
      newData: summary,
    });

    this.invalidateDashboardCache();
    return summary;
  }
}
