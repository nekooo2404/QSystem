import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { HrmEnrollmentStatus, HrmReviewStatus } from '@prisma/client';
import {
  CreateHrmGoalSchema,
  CreateHrmPeerFeedbackSchema,
  CreateHrmReviewCycleSchema,
  CreateHrmTrainingCourseSchema,
  EnrollHrmTrainingSchema,
  UpdateHrmEnrollmentSchema,
  UpdateHrmGoalSchema,
  UpdateHrmPerformanceReviewSchema,
  UpdateHrmReviewCycleSchema,
  UpdateHrmTrainingCourseSchema,
} from '@qsystem/contracts';
import { AuditService } from '../../common/audit.service';
import { PrismaService, type ScopeViewer } from '../../prisma/prisma.service';
import { getVnCurrentYear } from './vn-time';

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

export function resolveRatingGrade(score: number): string {
  if (score >= 90) return 'Xuất sắc';
  if (score >= 80) return 'Tốt';
  if (score >= 65) return 'Đạt yêu cầu';
  return 'Cần cải thiện';
}

function computeWeightedAvg(
  items: Array<{ weightPct: number; score: number | null }>,
): number | null {
  const scored = items.filter((g) => g.score !== null);
  if (scored.length === 0) return null;
  const totalWeight = scored.reduce((s, g) => s + Math.max(1, g.weightPct), 0);
  const weightedSum = scored.reduce(
    (s, g) => s + (g.score ?? 0) * Math.max(1, g.weightPct),
    0,
  );
  return Math.round((weightedSum / totalWeight) * 10) / 10;
}

@Injectable()
export class HrmPerformanceService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private assertManagerOrDirector(viewer: ScopeViewer, message = 'Forbidden') {
    if (viewer.role === 'EMPLOYEE') {
      throw new HttpException({ code: 'FORBIDDEN', message }, HttpStatus.FORBIDDEN);
    }
  }

  private async getScopedUserIds(viewer: ScopeViewer): Promise<string[] | null> {
    if (viewer.role === 'DIRECTOR') return null;
    if (viewer.role === 'EMPLOYEE') return [viewer.id];
    const team = await this.prisma.forIdentity(viewer.id).user.findMany({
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

  // ==================== REVIEW CYCLES ====================

  async listReviewCycles(viewer?: ScopeViewer) {
    const cycles = await (viewer ? this.prisma.forIdentity(viewer.id) : this.prisma).hrmReviewCycle.findMany({
      include: {
        createdBy: { select: { id: true, name: true } },
        reviews: { select: { id: true, status: true, finalScore: true } },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    });

    return cycles.map((c) => {
      const scored = c.reviews.filter((r) => r.finalScore !== null);
      const avgFinalScore =
        scored.length > 0
          ? Math.round(
              (scored.reduce((acc, r) => acc + (r.finalScore ?? 0), 0) / scored.length) * 10,
            ) / 10
          : null;
      return {
        id: c.id,
        name: c.name,
        periodLabel: c.periodLabel,
        startDate: c.startDate,
        endDate: c.endDate,
        status: c.status,
        description: c.description,
        createdByName: c.createdBy?.name ?? 'HR',
        reviewCount: c.reviews.length,
        finalizedCount: c.reviews.filter((r) => r.status === 'FINALIZED').length,
        avgFinalScore,
        createdAt: c.createdAt.toISOString(),
      };
    });
  }

  async createReviewCycle(viewer: ScopeViewer, raw: unknown) {
    this.assertManagerOrDirector(viewer, 'Only managers or directors can create review cycles');
    const input = parseOrBadRequest(CreateHrmReviewCycleSchema, raw);

    const scopedIds = await this.getScopedUserIds(viewer);
    const employees = input.autoSeedEmployees
      ? await this.prisma.forIdentity(viewer.id).user.findMany({
          where: {
            status: 'ACTIVE',
            ...(scopedIds ? { id: { in: scopedIds } } : {}),
          },
          select: { id: true, reportsToId: true },
        })
      : [];

    const created = await this.prisma.forIdentity(viewer.id).hrmReviewCycle.create({
      data: {
        name: input.name,
        periodLabel: input.periodLabel,
        startDate: input.startDate,
        endDate: input.endDate,
        description: input.description ?? null,
        createdById: viewer.id,
        reviews:
          employees.length > 0
            ? {
                create: employees.map((u) => ({
                  userId: u.id,
                  reviewerId: u.reportsToId ?? viewer.id,
                })),
              }
            : undefined,
      },
      include: {
        createdBy: { select: { id: true, name: true } },
        reviews: { select: { id: true, status: true, finalScore: true } },
      },
    });

    await this.audit.writeAudit({
      actorId: viewer.id,
      action: 'HRM_REVIEW_CYCLE_CREATE',
      entity: 'HrmReviewCycle',
      entityId: created.id,
      newData: { name: created.name, reviewCount: created.reviews.length },
    });

    return {
      id: created.id,
      name: created.name,
      periodLabel: created.periodLabel,
      startDate: created.startDate,
      endDate: created.endDate,
      status: created.status,
      description: created.description,
      createdByName: created.createdBy.name,
      reviewCount: created.reviews.length,
      finalizedCount: 0,
      avgFinalScore: null,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async updateReviewCycle(viewer: ScopeViewer, cycleId: string, raw: unknown) {
    this.assertManagerOrDirector(viewer);
    const input = parseOrBadRequest(UpdateHrmReviewCycleSchema, raw);
    const existing = await this.prisma.forIdentity(viewer.id).hrmReviewCycle.findUnique({ where: { id: cycleId } });
    if (!existing) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Review cycle not found' }, HttpStatus.NOT_FOUND);
    }

    const updated = await this.prisma.forIdentity(viewer.id).hrmReviewCycle.update({
      where: { id: cycleId },
      data: {
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
      },
      include: {
        createdBy: { select: { id: true, name: true } },
        reviews: { select: { id: true, status: true, finalScore: true } },
      },
    });

    const scored = updated.reviews.filter((r) => r.finalScore !== null);
    return {
      id: updated.id,
      name: updated.name,
      periodLabel: updated.periodLabel,
      startDate: updated.startDate,
      endDate: updated.endDate,
      status: updated.status,
      description: updated.description,
      createdByName: updated.createdBy.name,
      reviewCount: updated.reviews.length,
      finalizedCount: updated.reviews.filter((r) => r.status === 'FINALIZED').length,
      avgFinalScore:
        scored.length > 0
          ? Math.round(
              (scored.reduce((acc, r) => acc + (r.finalScore ?? 0), 0) / scored.length) * 10,
            ) / 10
          : null,
      createdAt: updated.createdAt.toISOString(),
    };
  }

  async deleteReviewCycle(viewer: ScopeViewer, cycleId: string) {
    if (viewer.role !== 'DIRECTOR') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only directors can delete review cycles' },
        HttpStatus.FORBIDDEN,
      );
    }
    const existing = await this.prisma.forIdentity(viewer.id).hrmReviewCycle.findUnique({ where: { id: cycleId } });
    if (!existing) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Review cycle not found' }, HttpStatus.NOT_FOUND);
    }
    await this.prisma.forIdentity(viewer.id).hrmReviewCycle.delete({ where: { id: cycleId } });
    return { deleted: true };
  }

  // ==================== PERFORMANCE REVIEWS, GOALS & 360 FEEDBACK ====================

  private readonly reviewInclude = {
    cycle: { select: { id: true, name: true, periodLabel: true, status: true } },
    user: {
      select: { id: true, name: true, email: true, department: { select: { name: true } } },
    },
    reviewer: { select: { id: true, name: true } },
    goals: { orderBy: { createdAt: 'asc' as const } },
    peerFeedbacks: {
      
      orderBy: { createdAt: 'desc' as const },
    },
  };

  // Derived from the same task records used by QTask; do not let manual updates
  // inflate progress for linked goals. Finalized reviews retain their snapshot.
  private async deriveGoalProgress<T extends {sourceProjectId:string|null;progressPct:number}>(viewer:ScopeViewer,userId:string,cycleId:string,status:string,goals:T[]):Promise<T[]> {
    if (status==='FINALIZED'||!goals.some(g=>g.sourceProjectId)) return goals;
    return this.prisma.withIdentity(viewer.id,async tx=>{
      const cycle=await tx.hrmReviewCycle.findUnique({where:{id:cycleId},select:{startDate:true,endDate:true}});
      if(!cycle)return goals;
      const ids=Array.from(new Set(goals.flatMap(g=>g.sourceProjectId?[g.sourceProjectId]:[])));
      const groups=await tx.task.groupBy({by:['projectId','status'],where:{assigneeId:userId,projectId:{in:ids},dueDate:{gte:cycle.startDate,lte:cycle.endDate}},_count:{_all:true}});
      return goals.map(g=>{
        if(!g.sourceProjectId)return g;
        const rows=groups.filter(row=>row.projectId===g.sourceProjectId);
        const total=rows.reduce((sum,row)=>sum+row._count._all,0);
        const done=rows.find(row=>row.status==='Hoàn thành')?._count._all??0;
        return {...g,progressPct:total?Math.round(done/total*100):0};
      });
    });
  }

  private async formatReview(
    viewer: ScopeViewer,
    r: {
      id: string;
      cycleId: string;
      userId: string;
      reviewerId: string | null;
      status: HrmReviewStatus;
      selfScore: number | null;
      managerScore: number | null;
      peerAvgScore: number | null;
      finalScore: number | null;
      ratingGrade: string | null;
      selfComment: string | null;
      managerComment: string | null;
      developmentPlan: string | null;
      submittedAt: Date | null;
      finalizedAt: Date | null;
      cycle: { id: string; name: string; periodLabel: string; status: string };
      user: { id: string; name: string; email: string; department: { name: string } | null };
      reviewer: { id: string; name: string } | null;
      goals: Array<{
        id: string;
        reviewId: string;
        type: string;
        title: string;
        targetMetric: string;
        weightPct: number;
        progressPct: number;
        sourceProjectId: string | null;
        selfScore: number | null;
        managerScore: number | null;
        notes: string | null;
      }>;
      peerFeedbacks: Array<{
        id: string;
        reviewId: string;
        fromUserId: string;
        relationship: string;
        score: number;
        strengths: string;
        improvements: string | null;
        isAnonymous: boolean;
        createdAt: Date;
        fromUser?: { id: string; name: string } | null;
      }>;
    },
    publicUserNames?: Map<string, string>,
  ) {
    return {
      id: r.id,
      cycleId: r.cycleId,
      cycleName: r.cycle.name,
      cyclePeriod: r.cycle.periodLabel,
      cycleStatus: r.cycle.status,
      userId: r.userId,
      userName: r.user.name,
      userEmail: r.user.email,
      departmentName: r.user.department?.name ?? null,
      reviewerId: r.reviewerId,
      reviewerName: r.reviewer?.name ?? null,
      status: r.status,
      selfScore: r.selfScore,
      managerScore: r.managerScore,
      peerAvgScore: r.peerAvgScore,
      finalScore: r.finalScore,
      ratingGrade: r.ratingGrade,
      selfComment: r.selfComment,
      managerComment: r.managerComment,
      developmentPlan: r.developmentPlan,
      submittedAt: r.submittedAt ? r.submittedAt.toISOString() : null,
      finalizedAt: r.finalizedAt ? r.finalizedAt.toISOString() : null,
      goals: await this.deriveGoalProgress(viewer, r.userId, r.cycleId, r.status, r.goals),
      peerFeedbacks: r.peerFeedbacks.map((fb) => {
        // Mask anonymous 360 feedback whenever the review subject views their own review (Employee OR Manager)
        const maskAnonymous =
          fb.isAnonymous && viewer.id === r.userId && viewer.role !== 'DIRECTOR';
        return {
          id: fb.id,
          reviewId: fb.reviewId,
          fromUserId: maskAnonymous ? null : fb.fromUserId,
          fromUserName: maskAnonymous ? 'Đồng nghiệp ẩn danh' : (fb.fromUser?.name ?? publicUserNames?.get(fb.fromUserId) ?? 'Đồng nghiệp'),
          relationship: fb.relationship,
          score: fb.score,
          strengths: fb.strengths,
          improvements: fb.improvements,
          isAnonymous: fb.isAnonymous,
          createdAt: fb.createdAt.toISOString(),
        };
      }),
    };
  }

  async listReviews(viewer: ScopeViewer, cycleId?: string) {
    const scopedIds = await this.getScopedUserIds(viewer);

    const reviews = await this.prisma.forIdentity(viewer.id).hrmPerformanceReview.findMany({
      where: {
        ...(cycleId ? { cycleId } : {}),
        ...(scopedIds
          ? { OR: [{ userId: { in: scopedIds } }, { reviewerId: viewer.id }] }
          : {}),
      },
      include: this.reviewInclude,
      orderBy: [{ createdAt: 'desc' }],
    });

    // Also provide privacy-safe peer 360 targets in the selected (or active) cycle
    const peerReviews = await this.prisma.forIdentity(viewer.id).hrmPerformanceReview.findMany({
      where: {
        ...(cycleId ? { cycleId } : { cycle: { status: 'ACTIVE' } }),
        userId: { not: viewer.id },
      },
      select: {
        id: true,
        cycleId: true,
        cycle: { select: { name: true } },
        userId: true,
        user: { select: { name: true, department: { select: { name: true } } } },
        peerFeedbacks: { where: { fromUserId: viewer.id }, select: { id: true, score: true } },
      },
      orderBy: { user: { name: 'asc' } },
    });

    const fbUserIds = Array.from(
      new Set(reviews.flatMap((r) => r.peerFeedbacks.map((fb) => fb.fromUserId))),
    );
    const fbUsers = fbUserIds.length
      ? await this.prisma.lookupPublicUsers({ ids: fbUserIds, limit: fbUserIds.length })
      : [];
    const publicUserNames = new Map(fbUsers.map((u) => [u.id, u.name]));

    return {
      reviews: await Promise.all(reviews.map((r) => this.formatReview(viewer, r, publicUserNames))),
      peerTargets: peerReviews.map((pr) => ({
        reviewId: pr.id,
        cycleId: pr.cycleId,
        cycleName: pr.cycle.name,
        userId: pr.userId,
        userName: pr.user.name,
        departmentName: pr.user.department?.name ?? null,
        alreadySubmitted: pr.peerFeedbacks.length > 0,
        myScore: pr.peerFeedbacks[0]?.score ?? null,
      })),
    };
  }

  private async isScopedManager(
    viewer: ScopeViewer,
    targetUserId: string,
    reviewerId?: string | null,
  ): Promise<boolean> {
    if (viewer.role === 'DIRECTOR') return true;
    if (reviewerId && reviewerId === viewer.id) return true;
    if (viewer.role !== 'MANAGER') return false;
    const scopedIds = await this.getScopedUserIds(viewer);
    return scopedIds === null || scopedIds.includes(targetUserId);
  }

  async addGoal(viewer: ScopeViewer, reviewId: string, raw: unknown) {
    const input = parseOrBadRequest(CreateHrmGoalSchema, raw);
    const review = await this.prisma.forIdentity(viewer.id).hrmPerformanceReview.findUnique({ where: { id: reviewId } });
    if (!review) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Review not found' }, HttpStatus.NOT_FOUND);
    }
    const isOwner = review.userId === viewer.id;
    const isMgr = await this.isScopedManager(viewer, review.userId, review.reviewerId);
    if (!isOwner && !isMgr) {
      throw new HttpException({ code: 'FORBIDDEN', message: 'Forbidden' }, HttpStatus.FORBIDDEN);
    }
    if (review.status === 'FINALIZED' && viewer.role !== 'DIRECTOR') {
      throw new HttpException(
        { code: 'CONFLICT', message: 'Review is already finalized' },
        HttpStatus.CONFLICT,
      );
    }

    if(input.sourceProjectId){
      if(!await this.prisma.forIdentity(viewer.id).project.findUnique({where:{id:input.sourceProjectId},select:{id:true}}))throw new HttpException('Không tìm thấy dự án',HttpStatus.BAD_REQUEST);
    }
    await this.prisma.forIdentity(viewer.id).hrmPerformanceGoal.create({
      data: {
        reviewId,
        type: input.type,
        title: input.title,
        targetMetric: input.targetMetric,
        sourceProjectId: input.sourceProjectId ?? null,
        weightPct: input.weightPct,
        progressPct: input.progressPct,
        notes: input.notes ?? null,
      },
    });

    const refreshed = await this.prisma.forIdentity(viewer.id).hrmPerformanceReview.findUniqueOrThrow({
      where: { id: reviewId },
      include: this.reviewInclude,
    });
    return this.formatReview(viewer, refreshed);
  }

  async updateGoal(viewer: ScopeViewer, goalId: string, raw: unknown) {
    const input = parseOrBadRequest(UpdateHrmGoalSchema, raw);
    const goal = await this.prisma.forIdentity(viewer.id).hrmPerformanceGoal.findUnique({
      where: { id: goalId },
      include: { review: true },
    });
    if (!goal) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Goal not found' }, HttpStatus.NOT_FOUND);
    }
    const isOwner = goal.review.userId === viewer.id;
    const isMgr = await this.isScopedManager(viewer, goal.review.userId, goal.review.reviewerId);
    if (!isOwner && !isMgr) {
      throw new HttpException({ code: 'FORBIDDEN', message: 'Forbidden' }, HttpStatus.FORBIDDEN);
    }
    if (goal.review.status === 'FINALIZED' && viewer.role !== 'DIRECTOR') {
      throw new HttpException(
        { code: 'CONFLICT', message: 'Review is already finalized' },
        HttpStatus.CONFLICT,
      );
    }
    if(goal.sourceProjectId && input.progressPct !== undefined) throw new HttpException('Tiến độ được lấy tự động từ QTask',HttpStatus.CONFLICT);
    if (input.managerScore !== undefined && !isMgr) {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only reviewers can set manager goal scores' },
        HttpStatus.FORBIDDEN,
      );
    }

    await this.prisma.forIdentity(viewer.id).hrmPerformanceGoal.update({
      where: { id: goalId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.targetMetric !== undefined ? { targetMetric: input.targetMetric } : {}),
        ...(input.weightPct !== undefined ? { weightPct: input.weightPct } : {}),
        ...(input.progressPct !== undefined ? { progressPct: input.progressPct } : {}),
        ...(input.selfScore !== undefined ? { selfScore: input.selfScore } : {}),
        ...(input.managerScore !== undefined ? { managerScore: input.managerScore } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      },
    });

    const refreshed = await this.prisma.forIdentity(viewer.id).hrmPerformanceReview.findUniqueOrThrow({
      where: { id: goal.reviewId },
      include: this.reviewInclude,
    });
    return this.formatReview(viewer, refreshed);
  }

  async deleteGoal(viewer: ScopeViewer, goalId: string) {
    const goal = await this.prisma.forIdentity(viewer.id).hrmPerformanceGoal.findUnique({
      where: { id: goalId },
      include: { review: true },
    });
    if (!goal) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Goal not found' }, HttpStatus.NOT_FOUND);
    }
    const isOwner = goal.review.userId === viewer.id;
    const isMgr = await this.isScopedManager(viewer, goal.review.userId, goal.review.reviewerId);
    if (!isOwner && !isMgr) {
      throw new HttpException({ code: 'FORBIDDEN', message: 'Forbidden' }, HttpStatus.FORBIDDEN);
    }
    if (goal.review.status === 'FINALIZED' && viewer.role !== 'DIRECTOR') {
      throw new HttpException(
        { code: 'CONFLICT', message: 'Review is already finalized' },
        HttpStatus.CONFLICT,
      );
    }
    await this.prisma.forIdentity(viewer.id).hrmPerformanceGoal.delete({ where: { id: goalId } });
    const refreshed = await this.prisma.forIdentity(viewer.id).hrmPerformanceReview.findUniqueOrThrow({
      where: { id: goal.reviewId },
      include: this.reviewInclude,
    });
    return this.formatReview(viewer, refreshed);
  }

  async updateReview(viewer: ScopeViewer, reviewId: string, raw: unknown) {
    const input = parseOrBadRequest(UpdateHrmPerformanceReviewSchema, raw);
    const review = await this.prisma.forIdentity(viewer.id).hrmPerformanceReview.findUnique({
      where: { id: reviewId },
      include: { goals: true },
    });
    if (!review) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Review not found' }, HttpStatus.NOT_FOUND);
    }

    const isOwner = review.userId === viewer.id;
    const isMgr = await this.isScopedManager(viewer, review.userId, review.reviewerId);
    if (!isOwner && !isMgr) {
      throw new HttpException({ code: 'FORBIDDEN', message: 'Forbidden' }, HttpStatus.FORBIDDEN);
    }
    if (review.status === 'FINALIZED' && viewer.role !== 'DIRECTOR') {
      throw new HttpException(
        { code: 'CONFLICT', message: 'Review is already finalized' },
        HttpStatus.CONFLICT,
      );
    }

    const touchesManagerFields =
      input.managerScore !== undefined ||
      input.managerComment !== undefined ||
      input.developmentPlan !== undefined ||
      input.finalize === true;
    if (touchesManagerFields && !isMgr) {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only managers or directors can submit manager evaluations' },
        HttpStatus.FORBIDDEN,
      );
    }

    const computedGoalSelf = computeWeightedAvg(
      review.goals.map((g) => ({ weightPct: g.weightPct, score: g.selfScore })),
    );
    const computedGoalMgr = computeWeightedAvg(
      review.goals.map((g) => ({ weightPct: g.weightPct, score: g.managerScore })),
    );

    const nextSelfScore =
      input.selfScore !== undefined ? input.selfScore : (review.selfScore ?? computedGoalSelf);
    const nextManagerScore =
      input.managerScore !== undefined
        ? input.managerScore
        : (review.managerScore ?? computedGoalMgr);

    let nextStatus: HrmReviewStatus = review.status;
    let submittedAt = review.submittedAt;
    let finalizedAt = review.finalizedAt;
    let finalScore = review.finalScore;
    let ratingGrade = review.ratingGrade;

    if (input.submitSelf && nextStatus === 'NOT_STARTED') {
      nextStatus = 'SELF_SUBMITTED';
      submittedAt = new Date();
    }

    if (touchesManagerFields) {
      if (nextManagerScore !== null) {
        finalScore =
          review.peerAvgScore !== null
            ? Math.round((nextManagerScore * 0.8 + review.peerAvgScore * 0.2) * 10) / 10
            : nextManagerScore;
        ratingGrade = resolveRatingGrade(finalScore);
      }
      if (input.finalize) {
        nextStatus = 'FINALIZED';
        finalizedAt = new Date();
      } else if (nextStatus !== 'FINALIZED') {
        nextStatus = 'MANAGER_REVIEWED';
      }
    }

    const linkedGoals = input.finalize ? await this.deriveGoalProgress(viewer,review.userId,review.cycleId,review.status,review.goals) : [];
    const updated = await this.prisma.withIdentity(viewer.id,async tx=>{
      for(const goal of linkedGoals) if(goal.sourceProjectId) await tx.hrmPerformanceGoal.update({where:{id:goal.id},data:{progressPct:goal.progressPct}});
      return tx.hrmPerformanceReview.update({
      where: { id: reviewId },
      data: {
        status: nextStatus,
        selfScore: nextSelfScore,
        managerScore: nextManagerScore,
        finalScore,
        ratingGrade,
        submittedAt,
        finalizedAt,
        ...(input.selfComment !== undefined ? { selfComment: input.selfComment } : {}),
        ...(input.managerComment !== undefined ? { managerComment: input.managerComment } : {}),
        ...(input.developmentPlan !== undefined ? { developmentPlan: input.developmentPlan } : {}),
      },
      include: this.reviewInclude,
      });
    });

    if (input.finalize) {
      await this.audit.writeAudit({
        actorId: viewer.id,
        action: 'HRM_PERFORMANCE_REVIEW_FINALIZE',
        entity: 'HrmPerformanceReview',
        entityId: updated.id,
        newData: { finalScore: updated.finalScore, ratingGrade: updated.ratingGrade },
      });
    }

    return this.formatReview(viewer, updated);
  }

  async submitPeerFeedback(viewer: ScopeViewer, reviewId: string, raw: unknown) {
    const input = parseOrBadRequest(CreateHrmPeerFeedbackSchema, raw);
    const review = await this.prisma.forIdentity(viewer.id).hrmPerformanceReview.findUnique({ where: { id: reviewId } });
    if (!review) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Review not found' }, HttpStatus.NOT_FOUND);
    }
    if (review.userId === viewer.id) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Cannot submit 360 peer feedback for yourself' },
        HttpStatus.BAD_REQUEST,
      );
    }
    if (review.status === 'FINALIZED' && viewer.role !== 'DIRECTOR') {
      throw new HttpException(
        { code: 'CONFLICT', message: 'Review is already finalized' },
        HttpStatus.CONFLICT,
      );
    }

    await this.prisma.forIdentity(viewer.id).hrmPeerFeedback.upsert({
      where: { reviewId_fromUserId: { reviewId, fromUserId: viewer.id } },
      create: {
        reviewId,
        fromUserId: viewer.id,
        relationship: input.relationship,
        score: input.score,
        strengths: input.strengths,
        improvements: input.improvements ?? null,
        isAnonymous: input.isAnonymous,
      },
      update: {
        relationship: input.relationship,
        score: input.score,
        strengths: input.strengths,
        improvements: input.improvements ?? null,
        isAnonymous: input.isAnonymous,
      },
    });

    const allFeedbacks = await this.prisma.forIdentity(viewer.id).hrmPeerFeedback.findMany({
      where: { reviewId },
      select: { score: true },
    });
    const peerAvgScore =
      allFeedbacks.length > 0
        ? Math.round(
            (allFeedbacks.reduce((s, f) => s + f.score, 0) / allFeedbacks.length) * 10,
          ) / 10
        : null;

    // Recompute finalScore if managerScore already exists
    let finalScore = review.finalScore;
    let ratingGrade = review.ratingGrade;
    if (review.managerScore !== null && peerAvgScore !== null) {
      finalScore = Math.round((review.managerScore * 0.8 + peerAvgScore * 0.2) * 10) / 10;
      ratingGrade = resolveRatingGrade(finalScore);
    }

    const updated = await this.prisma.forIdentity(viewer.id).hrmPerformanceReview.update({
      where: { id: reviewId },
      data: { peerAvgScore, finalScore, ratingGrade },
      include: this.reviewInclude,
    });

    return {
      reviewId: updated.id,
      peerAvgScore: updated.peerAvgScore,
      feedbackCount: updated.peerFeedbacks.length,
    };
  }

  // ==================== INTERNAL TRAINING COURSES & ENROLLMENTS ====================

  private readonly courseInclude = {
    enrollments: {
      include: {
        user: { select: { id: true, name: true, email: true, department: { select: { name: true } } } },
      },
      orderBy: { enrolledAt: 'desc' as const },
    },
  };

  private formatCourse(
    viewer: ScopeViewer,
    c: {
      id: string;
      code: string;
      title: string;
      category: string;
      instructor: string | null;
      format: string;
      durationHours: number;
      startDate: string | null;
      endDate: string | null;
      maxSeats: number | null;
      description: string;
      isMandatory: boolean;
      status: string;
      createdAt: Date;
      createdBy?: { id: string; name: string } | null;
      enrollments: Array<{
        id: string;
        courseId: string;
        userId: string;
        status: HrmEnrollmentStatus;
        progressPct: number;
        score: number | null;
        certificateNo: string | null;
        completedAt: Date | null;
        notes: string | null;
        enrolledAt: Date;
        user: { id: string; name: string; email: string; department: { name: string } | null };
      }>;
    },
  ) {
    const canSeeAll = viewer.role === 'DIRECTOR' || viewer.role === 'MANAGER';
    const visibleEnrollments = canSeeAll
      ? c.enrollments
      : c.enrollments.filter((e) => e.userId === viewer.id);
    const myEnrollment = c.enrollments.find((e) => e.userId === viewer.id) ?? null;

    const mapEnroll = (e: (typeof c.enrollments)[number]) => ({
      id: e.id,
      courseId: e.courseId,
      userId: e.userId,
      userName: e.user.name,
      userEmail: e.user.email,
      departmentName: e.user.department?.name ?? null,
      status: e.status,
      progressPct: e.progressPct,
      score: e.score,
      certificateNo: e.certificateNo,
      completedAt: e.completedAt ? e.completedAt.toISOString() : null,
      notes: e.notes,
      enrolledAt: e.enrolledAt.toISOString(),
    });

    return {
      id: c.id,
      code: c.code,
      title: c.title,
      category: c.category,
      instructor: c.instructor,
      format: c.format,
      durationHours: c.durationHours,
      startDate: c.startDate,
      endDate: c.endDate,
      maxSeats: c.maxSeats,
      description: c.description,
      isMandatory: c.isMandatory,
      status: c.status,
      createdByName: c.createdBy?.name ?? 'HR',
      enrolledCount: c.enrollments.filter((e) => e.status !== 'DROPPED').length,
      completedCount: c.enrollments.filter((e) => e.status === 'COMPLETED').length,
      myEnrollment: myEnrollment ? mapEnroll(myEnrollment) : null,
      enrollments: visibleEnrollments.map(mapEnroll),
      createdAt: c.createdAt.toISOString(),
    };
  }

  async listCourses(viewer: ScopeViewer) {
    const courses = await this.prisma.forIdentity(viewer.id).hrmTrainingCourse.findMany({
      where: viewer.role === 'EMPLOYEE' ? { status: { not: 'ARCHIVED' } } : undefined,
      include: this.courseInclude,
      orderBy: [{ isMandatory: 'desc' }, { createdAt: 'desc' }],
    });
    return courses.map((c) => this.formatCourse(viewer, c));
  }

  async createCourse(viewer: ScopeViewer, raw: unknown) {
    this.assertManagerOrDirector(viewer, 'Only managers or directors can create training courses');
    const input = parseOrBadRequest(CreateHrmTrainingCourseSchema, raw);

    const year = getVnCurrentYear();
    const count = await this.prisma.forIdentity(viewer.id).hrmTrainingCourse.count({
      where: { code: { startsWith: `DT-${year}-` } },
    });
    const code = `DT-${year}-${String(count + 1).padStart(3, '0')}-${Math.random()
      .toString(36)
      .slice(2, 5)
      .toUpperCase()}`;

    const created = await this.prisma.forIdentity(viewer.id).hrmTrainingCourse.create({
      data: {
        code,
        title: input.title,
        category: input.category,
        instructor: input.instructor ?? null,
        format: input.format,
        durationHours: input.durationHours,
        startDate: input.startDate ?? null,
        endDate: input.endDate ?? null,
        maxSeats: input.maxSeats ?? null,
        description: input.description,
        isMandatory: input.isMandatory,
        createdById: viewer.id,
      },
      include: this.courseInclude,
    });

    await this.audit.writeAudit({
      actorId: viewer.id,
      action: 'HRM_TRAINING_COURSE_CREATE',
      entity: 'HrmTrainingCourse',
      entityId: created.id,
      newData: { code: created.code, title: created.title },
    });

    return this.formatCourse(viewer, created);
  }

  async updateCourse(viewer: ScopeViewer, courseId: string, raw: unknown) {
    this.assertManagerOrDirector(viewer);
    const input = parseOrBadRequest(UpdateHrmTrainingCourseSchema, raw);
    const existing = await this.prisma.forIdentity(viewer.id).hrmTrainingCourse.findUnique({ where: { id: courseId } });
    if (!existing) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Course not found' }, HttpStatus.NOT_FOUND);
    }

    const updated = await this.prisma.forIdentity(viewer.id).hrmTrainingCourse.update({
      where: { id: courseId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.instructor !== undefined ? { instructor: input.instructor } : {}),
        ...(input.startDate !== undefined ? { startDate: input.startDate } : {}),
        ...(input.endDate !== undefined ? { endDate: input.endDate } : {}),
        ...(input.isMandatory !== undefined ? { isMandatory: input.isMandatory } : {}),
      },
      include: this.courseInclude,
    });
    return this.formatCourse(viewer, updated);
  }

  async deleteCourse(viewer: ScopeViewer, courseId: string) {
    if (viewer.role !== 'DIRECTOR') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only directors can delete courses' },
        HttpStatus.FORBIDDEN,
      );
    }
    const existing = await this.prisma.forIdentity(viewer.id).hrmTrainingCourse.findUnique({ where: { id: courseId } });
    if (!existing) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Course not found' }, HttpStatus.NOT_FOUND);
    }
    await this.prisma.forIdentity(viewer.id).hrmTrainingCourse.delete({ where: { id: courseId } });
    return { deleted: true };
  }

  async enrollCourse(viewer: ScopeViewer, courseId: string, raw: unknown) {
    const input = parseOrBadRequest(EnrollHrmTrainingSchema, raw ?? {});
    const targetUserId = input.userId ?? viewer.id;
    if (targetUserId !== viewer.id) {
      this.assertManagerOrDirector(viewer, 'Only managers or directors can enroll other employees');
      const allowed = await this.isScopedManager(viewer, targetUserId);
      if (!allowed) {
        throw new HttpException({ code: 'FORBIDDEN', message: 'Out of management scope' }, HttpStatus.FORBIDDEN);
      }
    }

    await this.prisma.$transaction(async (tx) => {
      // Lock the course row to prevent concurrent over-enrollment past maxSeats
      const locked = await tx.$queryRaw<Array<{ id: string; max_seats: number | null }>>`
        SELECT id, max_seats FROM hrm_training_courses WHERE id = ${courseId} FOR UPDATE
      `;
      if (locked.length === 0) {
        throw new HttpException({ code: 'NOT_FOUND', message: 'Course not found' }, HttpStatus.NOT_FOUND);
      }
      const maxSeats = locked[0].max_seats;
      const existingEnroll = await tx.hrmTrainingEnrollment.findUnique({
        where: { courseId_userId: { courseId, userId: targetUserId } },
        select: { status: true },
      });
      const alreadyActive = existingEnroll && existingEnroll.status !== 'DROPPED';
      if (!alreadyActive && maxSeats) {
        const activeCount = await tx.hrmTrainingEnrollment.count({
          where: { courseId, status: { not: 'DROPPED' } },
        });
        if (activeCount >= maxSeats) {
          throw new HttpException(
            { code: 'CONFLICT', message: 'Course has reached maximum seats' },
            HttpStatus.CONFLICT,
          );
        }
      }

      await tx.hrmTrainingEnrollment.upsert({
        where: { courseId_userId: { courseId, userId: targetUserId } },
        create: { courseId, userId: targetUserId, status: 'ENROLLED', progressPct: 0 },
        update: { status: 'ENROLLED' },
      });
    });

    const refreshed = await this.prisma.forIdentity(viewer.id).hrmTrainingCourse.findUniqueOrThrow({
      where: { id: courseId },
      include: this.courseInclude,
    });
    return this.formatCourse(viewer, refreshed);
  }

  async updateEnrollment(viewer: ScopeViewer, enrollmentId: string, raw: unknown) {
    const input = parseOrBadRequest(UpdateHrmEnrollmentSchema, raw);
    const existing = await this.prisma.forIdentity(viewer.id).hrmTrainingEnrollment.findUnique({
      where: { id: enrollmentId },
      include: { course: true },
    });
    if (!existing) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Enrollment not found' }, HttpStatus.NOT_FOUND);
    }

    const isOwner = existing.userId === viewer.id;
    const isMgr = await this.isScopedManager(viewer, existing.userId);
    if (!isOwner && !isMgr) {
      throw new HttpException({ code: 'FORBIDDEN', message: 'Forbidden' }, HttpStatus.FORBIDDEN);
    }
    if (input.score !== undefined && !isMgr) {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only managers or directors can assign training scores' },
        HttpStatus.FORBIDDEN,
      );
    }

    let nextProgress = input.progressPct ?? existing.progressPct;
    let nextStatus: HrmEnrollmentStatus = input.status ?? existing.status;
    if (nextProgress >= 100 || nextStatus === 'COMPLETED') {
      nextProgress = 100;
      nextStatus = 'COMPLETED';
    } else if (nextProgress > 0 && nextStatus === 'ENROLLED') {
      nextStatus = 'IN_PROGRESS';
    }

    const year = getVnCurrentYear();
    const certificateNo =
      nextStatus === 'COMPLETED'
        ? (existing.certificateNo ??
          `CERT-${year}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`)
        : existing.certificateNo;

    await this.prisma.forIdentity(viewer.id).hrmTrainingEnrollment.update({
      where: { id: enrollmentId },
      data: {
        status: nextStatus,
        progressPct: nextProgress,
        certificateNo,
        completedAt: nextStatus === 'COMPLETED' ? (existing.completedAt ?? new Date()) : null,
        ...(input.score !== undefined ? { score: input.score } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      },
    });

    const refreshed = await this.prisma.forIdentity(viewer.id).hrmTrainingCourse.findUniqueOrThrow({
      where: { id: existing.courseId },
      include: this.courseInclude,
    });
    return this.formatCourse(viewer, refreshed);
  }

  async deleteEnrollment(viewer: ScopeViewer, enrollmentId: string) {
    const existing = await this.prisma.forIdentity(viewer.id).hrmTrainingEnrollment.findUnique({
      where: { id: enrollmentId },
    });
    if (!existing) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Enrollment not found' }, HttpStatus.NOT_FOUND);
    }
    const isOwner = existing.userId === viewer.id;
    const isMgr = await this.isScopedManager(viewer, existing.userId);
    if (!isOwner && !isMgr) {
      throw new HttpException({ code: 'FORBIDDEN', message: 'Forbidden' }, HttpStatus.FORBIDDEN);
    }
    await this.prisma.forIdentity(viewer.id).hrmTrainingEnrollment.delete({ where: { id: enrollmentId } });
    const refreshed = await this.prisma.forIdentity(viewer.id).hrmTrainingCourse.findUniqueOrThrow({
      where: { id: existing.courseId },
      include: this.courseInclude,
    });
    return this.formatCourse(viewer, refreshed);
  }
}
