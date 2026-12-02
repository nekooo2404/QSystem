import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import type {
  HrmCandidateStage,
  HrmJobStatus,
  HrmLifecycleStatus,
  HrmLifecycleType,
} from '@prisma/client';
import {
  AddHrmOnboardingTaskSchema,
  CreateHrmCandidateSchema,
  CreateHrmInterviewSchema,
  CreateHrmJobPostingSchema,
  CreateHrmOnboardingPlanSchema,
  ToggleHrmOnboardingTaskSchema,
  UpdateHrmCandidateSchema,
  UpdateHrmInterviewSchema,
  UpdateHrmJobPostingSchema,
  UpdateHrmOnboardingPlanSchema,
} from '@qsystem/contracts';
import { AuditService } from '../../common/audit.service';
import { PrismaService, type ScopeViewer } from '../../prisma/prisma.service';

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

const DEFAULT_ONBOARDING_TASKS: Array<{ title: string; category: string }> = [
  { title: 'Hoàn thiện hồ sơ nhân sự (CCCD, MST, sổ BHXH, TK ngân hàng)', category: 'HR' },
  { title: 'Ký hợp đồng thử việc / lao động & phổ biến nội quy công ty', category: 'HR' },
  { title: 'Cấp phát máy tính, email công ty & quyền truy cập QSystem', category: 'IT' },
  { title: 'Giới thiệu đội ngũ, sơ đồ tổ chức & định hướng công việc', category: 'MANAGER' },
  { title: 'Đăng ký tham gia BHXH, BHYT, BHTN theo quy định', category: 'HR' },
  { title: 'Đánh giá kết quả thử việc (30/60 ngày)', category: 'MANAGER' },
];

const DEFAULT_OFFBOARDING_TASKS: Array<{ title: string; category: string }> = [
  {
    title: 'Xác nhận đơn xin nghỉ / Quyết định chấm dứt HĐLĐ (Điều 35–36 BLLĐ)',
    category: 'HR',
  },
  { title: 'Lập biên bản bàn giao công việc, tài liệu & dự án đang phụ trách', category: 'MANAGER' },
  { title: 'Thu hồi tài sản cấp phát (laptop, thẻ từ, thiết bị)', category: 'IT' },
  { title: 'Thu hồi tài khoản email, VPN & quyền truy cập hệ thống', category: 'IT' },
  {
    title: 'Chốt công, phép năm chưa nghỉ & quyết toán lương/trợ cấp (Điều 48 BLLĐ)',
    category: 'FINANCE',
  },
  { title: 'Chốt sổ BHXH & cấp giấy tờ xác nhận quá trình làm việc', category: 'HR' },
];

@Injectable()
export class HrmRecruitmentService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private assertManagerOrDirector(viewer: ScopeViewer, message = 'Forbidden') {
    if (viewer.role !== 'DIRECTOR' && viewer.role !== 'MANAGER' && viewer.role !== 'HR') {
      throw new HttpException({ code: 'FORBIDDEN', message }, HttpStatus.FORBIDDEN);
    }
  }

  private async getScopedUserIds(viewer: ScopeViewer): Promise<string[] | null> {
    if (viewer.role === 'DIRECTOR' || viewer.role === 'HR') return null;
    if (viewer.role !== 'MANAGER') return [viewer.id];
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

  // ==================== JOB POSTINGS ====================

  async listJobs(viewer: ScopeViewer, statusParam?: string) {
    const validStatuses: HrmJobStatus[] = ['OPEN', 'PAUSED', 'CLOSED'];
    const statusFilter =
      statusParam && validStatuses.includes(statusParam as HrmJobStatus)
        ? (statusParam as HrmJobStatus)
        : undefined;

    const jobs = await this.prisma.forIdentity(viewer.id).hrmJobPosting.findMany({
      where: {
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(viewer.role === 'EMPLOYEE'
          ? { OR: [{ status: 'OPEN' }, { hiringManagerId: viewer.id }] }
          : {}),
      },
      include: {
        department: { select: { id: true, name: true } },
        hiringManager: { select: { id: true, name: true } },
        
        candidates: { select: { id: true, stage: true } },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    });

    const creatorIds = Array.from(new Set(jobs.map((j) => j.createdById)));
    const creatorRows = creatorIds.length
      ? await this.prisma.lookupPublicUsers({ ids: creatorIds, limit: creatorIds.length })
      : [];
    const creatorNameById = new Map(creatorRows.map((u) => [u.id, u.name]));

    return jobs.map((j) => {
      const stageCounts: Record<HrmCandidateStage, number> = {
        APPLIED: 0,
        SCREENING: 0,
        INTERVIEW: 0,
        OFFER: 0,
        HIRED: 0,
        REJECTED: 0,
      };
      for (const c of j.candidates) {
        stageCounts[c.stage] += 1;
      }
      return {
        id: j.id,
        code: j.code,
        title: j.title,
        departmentId: j.departmentId,
        departmentName: j.department?.name ?? null,
        employmentType: j.employmentType,
        headcount: j.headcount,
        salaryMinVnd: j.salaryMinVnd,
        salaryMaxVnd: j.salaryMaxVnd,
        location: j.location,
        description: j.description,
        requirements: j.requirements,
        status: j.status,
        deadline: j.deadline,
        hiringManagerId: j.hiringManagerId,
        hiringManagerName: j.hiringManager?.name ?? null,
        createdByName: creatorNameById.get(j.createdById) ?? 'HR',
        candidateCount: j.candidates.length,
        hiredCount: stageCounts.HIRED,
        stageCounts,
        createdAt: j.createdAt.toISOString(),
      };
    });
  }

  async createJob(viewer: ScopeViewer, raw: unknown) {
    this.assertManagerOrDirector(viewer, 'Only managers or directors can create job postings');
    const input = parseOrBadRequest(CreateHrmJobPostingSchema, raw);

    const year = new Date().getFullYear();
    const existingCount = await this.prisma.forIdentity(viewer.id).hrmJobPosting.count({
      where: { code: { startsWith: `TD-${year}-` } },
    });
    const code = `TD-${year}-${String(existingCount + 1).padStart(3, '0')}-${Math.random()
      .toString(36)
      .slice(2, 5)
      .toUpperCase()}`;

    const created = await this.prisma.forIdentity(viewer.id).hrmJobPosting.create({
      data: {
        code,
        title: input.title,
        departmentId: input.departmentId ?? null,
        employmentType: input.employmentType,
        headcount: input.headcount,
        salaryMinVnd: input.salaryMinVnd ?? null,
        salaryMaxVnd: input.salaryMaxVnd ?? null,
        location: input.location ?? null,
        description: input.description,
        requirements: input.requirements ?? null,
        deadline: input.deadline ?? null,
        hiringManagerId: input.hiringManagerId ?? viewer.id,
        createdById: viewer.id,
      },
      include: {
        department: { select: { id: true, name: true } },
        hiringManager: { select: { id: true, name: true } },
        createdBy: { select: { id: true, name: true } },
      },
    });

    await this.audit.writeAudit({
      actorId: viewer.id,
      action: 'HRM_JOB_CREATE',
      entity: 'HrmJobPosting',
      entityId: created.id,
      newData: { code: created.code, title: created.title },
    });

    return {
      id: created.id,
      code: created.code,
      title: created.title,
      departmentId: created.departmentId,
      departmentName: created.department?.name ?? null,
      employmentType: created.employmentType,
      headcount: created.headcount,
      salaryMinVnd: created.salaryMinVnd,
      salaryMaxVnd: created.salaryMaxVnd,
      location: created.location,
      description: created.description,
      requirements: created.requirements,
      status: created.status,
      deadline: created.deadline,
      hiringManagerId: created.hiringManagerId,
      hiringManagerName: created.hiringManager?.name ?? null,
      createdByName: created.createdBy.name,
      candidateCount: 0,
      hiredCount: 0,
      stageCounts: { APPLIED: 0, SCREENING: 0, INTERVIEW: 0, OFFER: 0, HIRED: 0, REJECTED: 0 },
      createdAt: created.createdAt.toISOString(),
    };
  }

  async updateJob(viewer: ScopeViewer, jobId: string, raw: unknown) {
    this.assertManagerOrDirector(viewer);
    const input = parseOrBadRequest(UpdateHrmJobPostingSchema, raw);
    const existing = await this.prisma.forIdentity(viewer.id).hrmJobPosting.findUnique({ where: { id: jobId } });
    if (!existing) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Job posting not found' }, HttpStatus.NOT_FOUND);
    }

    const updated = await this.prisma.forIdentity(viewer.id).hrmJobPosting.update({
      where: { id: jobId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.departmentId !== undefined ? { departmentId: input.departmentId } : {}),
        ...(input.employmentType !== undefined ? { employmentType: input.employmentType } : {}),
        ...(input.headcount !== undefined ? { headcount: input.headcount } : {}),
        ...(input.salaryMinVnd !== undefined ? { salaryMinVnd: input.salaryMinVnd } : {}),
        ...(input.salaryMaxVnd !== undefined ? { salaryMaxVnd: input.salaryMaxVnd } : {}),
        ...(input.location !== undefined ? { location: input.location } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.requirements !== undefined ? { requirements: input.requirements } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.deadline !== undefined ? { deadline: input.deadline } : {}),
        ...(input.hiringManagerId !== undefined ? { hiringManagerId: input.hiringManagerId } : {}),
      },
      include: {
        department: { select: { id: true, name: true } },
        hiringManager: { select: { id: true, name: true } },
        createdBy: { select: { id: true, name: true } },
        candidates: { select: { id: true, stage: true } },
      },
    });

    const stageCounts: Record<HrmCandidateStage, number> = {
      APPLIED: 0,
      SCREENING: 0,
      INTERVIEW: 0,
      OFFER: 0,
      HIRED: 0,
      REJECTED: 0,
    };
    for (const c of updated.candidates) stageCounts[c.stage] += 1;

    return {
      id: updated.id,
      code: updated.code,
      title: updated.title,
      departmentId: updated.departmentId,
      departmentName: updated.department?.name ?? null,
      employmentType: updated.employmentType,
      headcount: updated.headcount,
      salaryMinVnd: updated.salaryMinVnd,
      salaryMaxVnd: updated.salaryMaxVnd,
      location: updated.location,
      description: updated.description,
      requirements: updated.requirements,
      status: updated.status,
      deadline: updated.deadline,
      hiringManagerId: updated.hiringManagerId,
      hiringManagerName: updated.hiringManager?.name ?? null,
      createdByName: updated.createdBy.name,
      candidateCount: updated.candidates.length,
      hiredCount: stageCounts.HIRED,
      stageCounts,
      createdAt: updated.createdAt.toISOString(),
    };
  }

  async deleteJob(viewer: ScopeViewer, jobId: string) {
    if (viewer.role !== 'DIRECTOR') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only directors can delete job postings' },
        HttpStatus.FORBIDDEN,
      );
    }
    const existing = await this.prisma.forIdentity(viewer.id).hrmJobPosting.findUnique({ where: { id: jobId } });
    if (!existing) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Job posting not found' }, HttpStatus.NOT_FOUND);
    }
    await this.prisma.forIdentity(viewer.id).hrmJobPosting.delete({ where: { id: jobId } });
    return { deleted: true };
  }

  // ==================== CANDIDATES ====================

  async listCandidates(viewer: ScopeViewer, jobId?: string, stageParam?: string) {
    const validStages: HrmCandidateStage[] = [
      'APPLIED',
      'SCREENING',
      'INTERVIEW',
      'OFFER',
      'HIRED',
      'REJECTED',
    ];
    const stageFilter =
      stageParam && validStages.includes(stageParam as HrmCandidateStage)
        ? (stageParam as HrmCandidateStage)
        : undefined;

    const rows = await this.prisma.forIdentity(viewer.id).hrmCandidate.findMany({
      where: {
        ...(jobId ? { jobId } : {}),
        ...(stageFilter ? { stage: stageFilter } : {}),
        ...(viewer.role === 'EMPLOYEE'
          ? { interviews: { some: { interviewerId: viewer.id } } }
          : {}),
      },
      include: {
        job: { select: { id: true, code: true, title: true } },
        interviews: {
          include: { interviewer: { select: { id: true, name: true } } },
          orderBy: { scheduledAt: 'desc' },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    return rows.map((c) => ({
      id: c.id,
      jobId: c.jobId,
      jobCode: c.job.code,
      jobTitle: c.job.title,
      fullName: c.fullName,
      email: c.email,
      phone: c.phone,
      source: c.source,
      resumeUrl: c.resumeUrl,
      expectedSalaryVnd: c.expectedSalaryVnd,
      stage: c.stage,
      rating: c.rating,
      notes: c.notes,
      interviews: c.interviews.map((iv) => ({
        id: iv.id,
        candidateId: iv.candidateId,
        interviewerId: iv.interviewerId,
        interviewerName: iv.interviewer.name,
        scheduledAt: iv.scheduledAt.toISOString(),
        durationMinutes: iv.durationMinutes,
        location: iv.location,
        roundName: iv.roundName,
        status: iv.status,
        score: iv.score,
        feedback: iv.feedback,
      })),
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    }));
  }

  async createCandidate(viewer: ScopeViewer, raw: unknown) {
    this.assertManagerOrDirector(viewer, 'Only managers or directors can add candidates');
    const input = parseOrBadRequest(CreateHrmCandidateSchema, raw);

    const job = await this.prisma.forIdentity(viewer.id).hrmJobPosting.findUnique({ where: { id: input.jobId } });
    if (!job) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Job posting not found' }, HttpStatus.NOT_FOUND);
    }

    const created = await this.prisma.forIdentity(viewer.id).hrmCandidate.create({
      data: {
        jobId: input.jobId,
        fullName: input.fullName,
        email: input.email,
        phone: input.phone ?? null,
        source: input.source ?? null,
        resumeUrl: input.resumeUrl ?? null,
        expectedSalaryVnd: input.expectedSalaryVnd ?? null,
        notes: input.notes ?? null,
      },
      include: { job: { select: { id: true, code: true, title: true } } },
    });

    await this.audit.writeAudit({
      actorId: viewer.id,
      action: 'HRM_CANDIDATE_CREATE',
      entity: 'HrmCandidate',
      entityId: created.id,
      newData: { jobId: created.jobId, fullName: created.fullName },
    });

    return {
      id: created.id,
      jobId: created.jobId,
      jobCode: created.job.code,
      jobTitle: created.job.title,
      fullName: created.fullName,
      email: created.email,
      phone: created.phone,
      source: created.source,
      resumeUrl: created.resumeUrl,
      expectedSalaryVnd: created.expectedSalaryVnd,
      stage: created.stage,
      rating: created.rating,
      notes: created.notes,
      interviews: [],
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    };
  }

  async updateCandidate(viewer: ScopeViewer, candidateId: string, raw: unknown) {
    this.assertManagerOrDirector(viewer);
    const input = parseOrBadRequest(UpdateHrmCandidateSchema, raw);
    const existing = await this.prisma.forIdentity(viewer.id).hrmCandidate.findUnique({ where: { id: candidateId } });
    if (!existing) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Candidate not found' }, HttpStatus.NOT_FOUND);
    }

    const updated = await this.prisma.forIdentity(viewer.id).hrmCandidate.update({
      where: { id: candidateId },
      data: {
        ...(input.stage !== undefined ? { stage: input.stage } : {}),
        ...(input.rating !== undefined ? { rating: input.rating } : {}),
        ...(input.expectedSalaryVnd !== undefined
          ? { expectedSalaryVnd: input.expectedSalaryVnd }
          : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.resumeUrl !== undefined ? { resumeUrl: input.resumeUrl } : {}),
      },
      include: {
        job: { select: { id: true, code: true, title: true } },
        interviews: {
          include: { interviewer: { select: { id: true, name: true } } },
          orderBy: { scheduledAt: 'desc' },
        },
      },
    });

    if (input.stage && input.stage !== existing.stage) {
      await this.audit.writeAudit({
        actorId: viewer.id,
        action: 'HRM_CANDIDATE_STAGE_CHANGE',
        entity: 'HrmCandidate',
        entityId: updated.id,
        oldData: { stage: existing.stage },
        newData: { stage: updated.stage },
      });
    }

    return {
      id: updated.id,
      jobId: updated.jobId,
      jobCode: updated.job.code,
      jobTitle: updated.job.title,
      fullName: updated.fullName,
      email: updated.email,
      phone: updated.phone,
      source: updated.source,
      resumeUrl: updated.resumeUrl,
      expectedSalaryVnd: updated.expectedSalaryVnd,
      stage: updated.stage,
      rating: updated.rating,
      notes: updated.notes,
      interviews: updated.interviews.map((iv) => ({
        id: iv.id,
        candidateId: iv.candidateId,
        interviewerId: iv.interviewerId,
        interviewerName: iv.interviewer.name,
        scheduledAt: iv.scheduledAt.toISOString(),
        durationMinutes: iv.durationMinutes,
        location: iv.location,
        roundName: iv.roundName,
        status: iv.status,
        score: iv.score,
        feedback: iv.feedback,
      })),
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async deleteCandidate(viewer: ScopeViewer, candidateId: string) {
    this.assertManagerOrDirector(viewer);
    const existing = await this.prisma.forIdentity(viewer.id).hrmCandidate.findUnique({ where: { id: candidateId } });
    if (!existing) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Candidate not found' }, HttpStatus.NOT_FOUND);
    }
    await this.prisma.forIdentity(viewer.id).hrmCandidate.delete({ where: { id: candidateId } });
    return { deleted: true };
  }

  // ==================== INTERVIEWS ====================

  async listInterviews(viewer: ScopeViewer, candidateId?: string) {
    const rows = await this.prisma.forIdentity(viewer.id).hrmInterview.findMany({
      where: {
        ...(candidateId ? { candidateId } : {}),
        ...(viewer.role === 'EMPLOYEE' ? { interviewerId: viewer.id } : {}),
      },
      include: {
        interviewer: { select: { id: true, name: true } },
        candidate: {
          select: {
            id: true,
            fullName: true,
            stage: true,
            job: { select: { id: true, title: true } },
          },
        },
      },
      orderBy: { scheduledAt: 'asc' },
    });

    return rows.map((iv) => ({
      id: iv.id,
      candidateId: iv.candidateId,
      candidateName: iv.candidate.fullName,
      candidateStage: iv.candidate.stage,
      jobTitle: iv.candidate.job.title,
      interviewerId: iv.interviewerId,
      interviewerName: iv.interviewer.name,
      scheduledAt: iv.scheduledAt.toISOString(),
      durationMinutes: iv.durationMinutes,
      location: iv.location,
      roundName: iv.roundName,
      status: iv.status,
      score: iv.score,
      feedback: iv.feedback,
    }));
  }

  async createInterview(viewer: ScopeViewer, raw: unknown) {
    this.assertManagerOrDirector(viewer, 'Only managers or directors can schedule interviews');
    const input = parseOrBadRequest(CreateHrmInterviewSchema, raw);

    const candidate = await this.prisma.forIdentity(viewer.id).hrmCandidate.findUnique({
      where: { id: input.candidateId },
    });
    if (!candidate) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Candidate not found' }, HttpStatus.NOT_FOUND);
    }

    const scheduledAt = new Date(input.scheduledAt);
    if (Number.isNaN(scheduledAt.getTime())) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid interview date/time' },
        HttpStatus.BAD_REQUEST,
      );
    }

    const created = await this.prisma.forIdentity(viewer.id).hrmInterview.create({
      data: {
        candidateId: input.candidateId,
        interviewerId: input.interviewerId,
        scheduledAt,
        durationMinutes: input.durationMinutes,
        location: input.location ?? null,
        roundName: input.roundName,
      },
      include: {
        interviewer: { select: { id: true, name: true } },
        candidate: {
          select: {
            id: true,
            fullName: true,
            stage: true,
            job: { select: { id: true, title: true } },
          },
        },
      },
    });

    // Auto-advance candidate from APPLIED / SCREENING -> INTERVIEW
    if (candidate.stage === 'APPLIED' || candidate.stage === 'SCREENING') {
      await this.prisma.forIdentity(viewer.id).hrmCandidate.update({
        where: { id: candidate.id },
        data: { stage: 'INTERVIEW' },
      });
    }

    return {
      id: created.id,
      candidateId: created.candidateId,
      candidateName: created.candidate.fullName,
      candidateStage:
        candidate.stage === 'APPLIED' || candidate.stage === 'SCREENING'
          ? 'INTERVIEW'
          : created.candidate.stage,
      jobTitle: created.candidate.job.title,
      interviewerId: created.interviewerId,
      interviewerName: created.interviewer.name,
      scheduledAt: created.scheduledAt.toISOString(),
      durationMinutes: created.durationMinutes,
      location: created.location,
      roundName: created.roundName,
      status: created.status,
      score: created.score,
      feedback: created.feedback,
    };
  }

  async updateInterview(viewer: ScopeViewer, interviewId: string, raw: unknown) {
    const input = parseOrBadRequest(UpdateHrmInterviewSchema, raw);
    const existing = await this.prisma.forIdentity(viewer.id).hrmInterview.findUnique({ where: { id: interviewId } });
    if (!existing) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Interview not found' }, HttpStatus.NOT_FOUND);
    }
    if (viewer.role === 'EMPLOYEE' && existing.interviewerId !== viewer.id) {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only the assigned interviewer or manager can update feedback' },
        HttpStatus.FORBIDDEN,
      );
    }

    const scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : undefined;
    if (scheduledAt && Number.isNaN(scheduledAt.getTime())) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'Invalid interview date/time' },
        HttpStatus.BAD_REQUEST,
      );
    }

    const updated = await this.prisma.forIdentity(viewer.id).hrmInterview.update({
      where: { id: interviewId },
      data: {
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.score !== undefined ? { score: input.score } : {}),
        ...(input.feedback !== undefined ? { feedback: input.feedback } : {}),
        ...(scheduledAt !== undefined ? { scheduledAt } : {}),
        ...(input.location !== undefined ? { location: input.location } : {}),
      },
      include: {
        interviewer: { select: { id: true, name: true } },
        candidate: {
          select: {
            id: true,
            fullName: true,
            stage: true,
            job: { select: { id: true, title: true } },
          },
        },
      },
    });

    return {
      id: updated.id,
      candidateId: updated.candidateId,
      candidateName: updated.candidate.fullName,
      candidateStage: updated.candidate.stage,
      jobTitle: updated.candidate.job.title,
      interviewerId: updated.interviewerId,
      interviewerName: updated.interviewer.name,
      scheduledAt: updated.scheduledAt.toISOString(),
      durationMinutes: updated.durationMinutes,
      location: updated.location,
      roundName: updated.roundName,
      status: updated.status,
      score: updated.score,
      feedback: updated.feedback,
    };
  }

  // ==================== ONBOARDING & OFFBOARDING ====================

  private formatPlan(plan: {
    id: string;
    userId: string;
    type: HrmLifecycleType;
    title: string;
    status: HrmLifecycleStatus;
    startDate: string;
    targetDate: string | null;
    mentorId: string | null;
    notes: string | null;
    createdAt: Date;
    user: { id: string; name: string; email: string; department: { name: string } | null };
    mentor: { id: string; name: string } | null;
    tasks: Array<{
      id: string;
      planId: string;
      title: string;
      category: string;
      assigneeId: string | null;
      assignee: { id: string; name: string } | null;
      dueDate: string | null;
      isDone: boolean;
      completedAt: Date | null;
      completedBy: { id: string; name: string } | null;
      sortOrder: number;
    }>;
  }) {
    const totalTasks = plan.tasks.length;
    const doneTasks = plan.tasks.filter((t) => t.isDone).length;
    const progressPct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

    return {
      id: plan.id,
      userId: plan.userId,
      userName: plan.user.name,
      userEmail: plan.user.email,
      departmentName: plan.user.department?.name ?? null,
      type: plan.type,
      title: plan.title,
      status: plan.status,
      startDate: plan.startDate,
      targetDate: plan.targetDate,
      mentorId: plan.mentorId,
      mentorName: plan.mentor?.name ?? null,
      notes: plan.notes,
      totalTasks,
      doneTasks,
      progressPct,
      tasks: plan.tasks.map((t) => ({
        id: t.id,
        planId: t.planId,
        title: t.title,
        category: t.category,
        assigneeId: t.assigneeId,
        assigneeName: t.assignee?.name ?? null,
        dueDate: t.dueDate,
        isDone: t.isDone,
        completedAt: t.completedAt ? t.completedAt.toISOString() : null,
        completedByName: t.completedBy?.name ?? null,
        sortOrder: t.sortOrder,
      })),
      createdAt: plan.createdAt.toISOString(),
    };
  }

  private readonly planInclude = {
    user: {
      select: { id: true, name: true, email: true, department: { select: { name: true } } },
    },
    mentor: { select: { id: true, name: true } },
    tasks: {
      include: {
        assignee: { select: { id: true, name: true } },
        completedBy: { select: { id: true, name: true } },
      },
      orderBy: { sortOrder: 'asc' as const },
    },
  };

  async listOnboardingPlans(viewer: ScopeViewer, typeParam?: string) {
    const typeFilter: HrmLifecycleType | undefined =
      typeParam === 'ONBOARDING' || typeParam === 'OFFBOARDING' ? typeParam : undefined;
    const scopedIds = await this.getScopedUserIds(viewer);

    const plans = await this.prisma.forIdentity(viewer.id).hrmOnboardingPlan.findMany({
      where: {
        ...(typeFilter ? { type: typeFilter } : {}),
        ...(scopedIds
          ? {
              OR: [
                { userId: { in: scopedIds } },
                { mentorId: viewer.id },
                { tasks: { some: { assigneeId: viewer.id } } },
              ],
            }
          : {}),
      },
      include: this.planInclude,
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    });

    return plans.map((p) => this.formatPlan(p));
  }

  async createOnboardingPlan(viewer: ScopeViewer, raw: unknown) {
    this.assertManagerOrDirector(viewer, 'Only managers or directors can create onboarding/offboarding plans');
    const input = parseOrBadRequest(CreateHrmOnboardingPlanSchema, raw);

    const targetUser = await this.prisma.forIdentity(viewer.id).user.findUnique({
      where: { id: input.userId },
      select: { id: true, name: true },
    });
    if (!targetUser) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Employee not found' }, HttpStatus.NOT_FOUND);
    }

    const defaultTasks =
      input.type === 'OFFBOARDING' ? DEFAULT_OFFBOARDING_TASKS : DEFAULT_ONBOARDING_TASKS;
    const tasksToCreate =
      input.tasks && input.tasks.length > 0
        ? input.tasks.map((t, idx) => ({
            title: t.title,
            category: t.category,
            assigneeId: t.assigneeId ?? null,
            dueDate: t.dueDate ?? input.targetDate ?? null,
            sortOrder: idx,
          }))
        : defaultTasks.map((t, idx) => ({
            title: t.title,
            category: t.category,
            assigneeId: t.category === 'MANAGER' ? (input.mentorId ?? viewer.id) : null,
            dueDate: input.targetDate ?? null,
            sortOrder: idx,
          }));

    const title =
      input.title ||
      (input.type === 'OFFBOARDING'
        ? `Bàn giao nghỉ việc — ${targetUser.name}`
        : `Hội nhập nhân sự mới — ${targetUser.name}`);

    const created = await this.prisma.forIdentity(viewer.id).hrmOnboardingPlan.create({
      data: {
        userId: input.userId,
        type: input.type,
        title,
        startDate: input.startDate,
        targetDate: input.targetDate ?? null,
        mentorId: input.mentorId ?? null,
        notes: input.notes ?? null,
        createdById: viewer.id,
        tasks: { create: tasksToCreate },
      },
      include: this.planInclude,
    });

    await this.audit.writeAudit({
      actorId: viewer.id,
      action: `HRM_${input.type}_PLAN_CREATE`,
      entity: 'HrmOnboardingPlan',
      entityId: created.id,
      newData: { userId: created.userId, type: created.type, taskCount: created.tasks.length },
    });

    return this.formatPlan(created);
  }

  async updateOnboardingPlan(viewer: ScopeViewer, planId: string, raw: unknown) {
    this.assertManagerOrDirector(viewer);
    const input = parseOrBadRequest(UpdateHrmOnboardingPlanSchema, raw);
    const existing = await this.prisma.forIdentity(viewer.id).hrmOnboardingPlan.findUnique({ where: { id: planId } });
    if (!existing) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Plan not found' }, HttpStatus.NOT_FOUND);
    }

    const updated = await this.prisma.forIdentity(viewer.id).hrmOnboardingPlan.update({
      where: { id: planId },
      data: {
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.targetDate !== undefined ? { targetDate: input.targetDate } : {}),
        ...(input.mentorId !== undefined ? { mentorId: input.mentorId } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      },
      include: this.planInclude,
    });

    return this.formatPlan(updated);
  }

  async deleteOnboardingPlan(viewer: ScopeViewer, planId: string) {
    if (viewer.role !== 'DIRECTOR') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only directors can delete plans' },
        HttpStatus.FORBIDDEN,
      );
    }
    const existing = await this.prisma.forIdentity(viewer.id).hrmOnboardingPlan.findUnique({ where: { id: planId } });
    if (!existing) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Plan not found' }, HttpStatus.NOT_FOUND);
    }
    await this.prisma.forIdentity(viewer.id).hrmOnboardingPlan.delete({ where: { id: planId } });
    return { deleted: true };
  }

  async addOnboardingTask(viewer: ScopeViewer, planId: string, raw: unknown) {
    this.assertManagerOrDirector(viewer);
    const input = parseOrBadRequest(AddHrmOnboardingTaskSchema, raw);
    const plan = await this.prisma.forIdentity(viewer.id).hrmOnboardingPlan.findUnique({
      where: { id: planId },
      include: { tasks: { select: { sortOrder: true } } },
    });
    if (!plan) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Plan not found' }, HttpStatus.NOT_FOUND);
    }
    const maxOrder = plan.tasks.reduce((m, t) => Math.max(m, t.sortOrder), -1);

    await this.prisma.forIdentity(viewer.id).hrmOnboardingTask.create({
      data: {
        planId,
        title: input.title,
        category: input.category,
        assigneeId: input.assigneeId ?? null,
        dueDate: input.dueDate ?? null,
        sortOrder: maxOrder + 1,
      },
    });

    if (plan.status === 'COMPLETED') {
      await this.prisma.forIdentity(viewer.id).hrmOnboardingPlan.update({
        where: { id: planId },
        data: { status: 'IN_PROGRESS' },
      });
    }

    const refreshed = await this.prisma.forIdentity(viewer.id).hrmOnboardingPlan.findUniqueOrThrow({
      where: { id: planId },
      include: this.planInclude,
    });
    return this.formatPlan(refreshed);
  }

  async toggleOnboardingTask(viewer: ScopeViewer, taskId: string, raw: unknown) {
    const input = parseOrBadRequest(ToggleHrmOnboardingTaskSchema, raw);
    const task = await this.prisma.forIdentity(viewer.id).hrmOnboardingTask.findUnique({
      where: { id: taskId },
      include: { plan: true },
    });
    if (!task) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Task not found' }, HttpStatus.NOT_FOUND);
    }

    const canToggle =
      viewer.role === 'DIRECTOR' ||
      viewer.role === 'MANAGER' ||
      task.assigneeId === viewer.id ||
      task.plan.userId === viewer.id ||
      task.plan.mentorId === viewer.id;
    if (!canToggle) {
      throw new HttpException({ code: 'FORBIDDEN', message: 'Forbidden' }, HttpStatus.FORBIDDEN);
    }

    await this.prisma.forIdentity(viewer.id).hrmOnboardingTask.update({
      where: { id: taskId },
      data: {
        isDone: input.isDone,
        completedAt: input.isDone ? new Date() : null,
        completedById: input.isDone ? viewer.id : null,
      },
    });

    // Recompute parent plan status automatically (unless cancelled)
    if (task.plan.status !== 'CANCELLED') {
      const siblingTasks = await this.prisma.forIdentity(viewer.id).hrmOnboardingTask.findMany({
        where: { planId: task.planId },
        select: { isDone: true },
      });
      const allDone = siblingTasks.length > 0 && siblingTasks.every((t) => t.isDone);
      const nextStatus: HrmLifecycleStatus = allDone ? 'COMPLETED' : 'IN_PROGRESS';
      if (nextStatus !== task.plan.status) {
        await this.prisma.forIdentity(viewer.id).hrmOnboardingPlan.update({
          where: { id: task.planId },
          data: { status: nextStatus },
        });
      }
    }

    const refreshed = await this.prisma.forIdentity(viewer.id).hrmOnboardingPlan.findUniqueOrThrow({
      where: { id: task.planId },
      include: this.planInclude,
    });
    return this.formatPlan(refreshed);
  }

  async deleteOnboardingTask(viewer: ScopeViewer, taskId: string) {
    this.assertManagerOrDirector(viewer);
    const task = await this.prisma.forIdentity(viewer.id).hrmOnboardingTask.findUnique({ where: { id: taskId } });
    if (!task) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Task not found' }, HttpStatus.NOT_FOUND);
    }
    await this.prisma.forIdentity(viewer.id).hrmOnboardingTask.delete({ where: { id: taskId } });
    const refreshed = await this.prisma.forIdentity(viewer.id).hrmOnboardingPlan.findUniqueOrThrow({
      where: { id: task.planId },
      include: this.planInclude,
    });
    return this.formatPlan(refreshed);
  }
}
