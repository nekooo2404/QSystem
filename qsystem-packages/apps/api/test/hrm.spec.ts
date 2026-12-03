import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { applyHttpHardening } from '../src/common/http-hardening';

describe('HRM Phase 1 (Profiles, Contracts, Org Chart) & Phase 2 (Shifts, OT VN Law, Timesheet)', () => {
  const runId = randomUUID().slice(0, 8);
  const ownerUrl = process.env.RLS_OWNER_URL || process.env.DATABASE_URL;
  const ownerPrisma = new PrismaClient({ datasources: { db: { url: ownerUrl } } });

  let app: NestExpressApplication;
  let deptId = '';
  let directorId = '';
  let employeeId = '';
  let directorToken = '';
  let empToken = '';
  const createdShiftIds: string[] = [];
  const createdPayrollPeriodIds: string[] = [];
  const createdJobIds: string[] = [];
  const createdOnboardingPlanIds: string[] = [];
  const createdReviewCycleIds: string[] = [];
  const createdCourseIds: string[] = [];

  const password = 'HrmTestPass!2026';
  const directorEmail = `hrm-dir-${runId}@qsystem.local`;
  const empEmail = `hrm-emp-${runId}@qsystem.local`;

  async function loginViaApi(email: string, suiteId: string) {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .set('x-test-suite-id', suiteId)
      .send({ email, password })
      .expect(201);
    return res.body.accessToken as string;
  }

  beforeAll(async () => {
    process.env.TEST_JWT_SECRET ??= 'hrm-test-jwt-secret-not-for-prod-use-000';
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication<NestExpressApplication>({ bodyParser: false });
    applyHttpHardening(app, { bodyLimit: '64kb' });
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    const passwordHash = await argon2.hash(password);
    const dept = await ownerPrisma.department.create({ data: { name: `HRM Dept ${runId}` } });
    deptId = dept.id;

    const dir = await ownerPrisma.user.create({
      data: { email: directorEmail, name: 'Giám đốc Nhân sự', passwordHash, role: 'DIRECTOR' },
    });
    const emp = await ownerPrisma.user.create({
      data: {
        email: empEmail,
        name: 'Nhân viên HRM',
        passwordHash,
        role: 'EMPLOYEE',
        departmentId: deptId,
        reportsToId: dir.id,
      },
    });
    directorId = dir.id;
    employeeId = emp.id;

    directorToken = await loginViaApi(directorEmail, `hrm-dir-${runId}`);
    empToken = await loginViaApi(empEmail, `hrm-emp-${runId}`);
  });

  afterAll(async () => {
    const userIds = [directorId, employeeId].filter(Boolean);
    if (createdCourseIds.length > 0) {
      await ownerPrisma.hrmTrainingCourse.deleteMany({
        where: { id: { in: createdCourseIds } },
      });
    }
    if (createdReviewCycleIds.length > 0) {
      await ownerPrisma.hrmReviewCycle.deleteMany({
        where: { id: { in: createdReviewCycleIds } },
      });
    }
    if (createdOnboardingPlanIds.length > 0) {
      await ownerPrisma.hrmOnboardingTask.deleteMany({
        where: { planId: { in: createdOnboardingPlanIds } },
      });
      await ownerPrisma.hrmOnboardingPlan.deleteMany({
        where: { id: { in: createdOnboardingPlanIds } },
      });
    }
    if (createdJobIds.length > 0) {
      await ownerPrisma.hrmJobPosting.deleteMany({
        where: { id: { in: createdJobIds } },
      });
    }
    if (createdPayrollPeriodIds.length > 0) {
      await ownerPrisma.hrmPayslip.deleteMany({
        where: { periodId: { in: createdPayrollPeriodIds } },
      });
      await ownerPrisma.hrmPayrollPeriod.deleteMany({
        where: { id: { in: createdPayrollPeriodIds } },
      });
    }
    if (createdShiftIds.length > 0) {
      await ownerPrisma.hrmWorkShift.deleteMany({ where: { id: { in: createdShiftIds } } });
    }
    if (userIds.length > 0) {
      await ownerPrisma.hrmPayslip.deleteMany({ where: { userId: { in: userIds } } });
      await ownerPrisma.hrmAnnualLeaveBalance.deleteMany({ where: { userId: { in: userIds } } });
      await ownerPrisma.hrmOvertimeRequest.deleteMany({ where: { userId: { in: userIds } } });
      await ownerPrisma.attendanceRecord.deleteMany({ where: { userId: { in: userIds } } });
      await ownerPrisma.hrmDocument.deleteMany({ where: { userId: { in: userIds } } });
      await ownerPrisma.hrmContract.deleteMany({ where: { userId: { in: userIds } } });
      await ownerPrisma.hrmEmployeeProfile.deleteMany({ where: { userId: { in: userIds } } });
      await ownerPrisma.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
      await ownerPrisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
      await ownerPrisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    if (deptId) {
      await ownerPrisma.department.deleteMany({ where: { id: deptId } });
    }
    await ownerPrisma.$disconnect();
    await app.close();
  });

  it('Phase 1: manages employee HR profile, contracts (VN law), documents & org chart with strict RBAC', async () => {
    const server = app.getHttpServer();

    // Employee cannot view Director's HR profile
    await request(server)
      .get(`/org/hrm/profiles/${directorId}`)
      .set('Authorization', `Bearer ${empToken}`)
      .expect(403);

    // Director updates Employee profile (CCCD, bank, birthDate, dependents)
    const updated = await request(server)
      .patch(`/org/hrm/profiles/${employeeId}`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        employeeCode: `QTS-${runId}`,
        phone: '0909888777',
        birthDate: '1997-08-20',
        nationalId: '079097001234',
        taxCode: '8456789012',
        bankName: 'Vietcombank',
        bankAccount: '0071001234567',
        dependentsCount: 1,
      })
      .expect(200);
    expect(updated.body.birthDate).toBe('1997-08-20');
    expect(updated.body.profile.nationalId).toBe('079097001234');
    expect(updated.body.profile.dependentsCount).toBe(1);

    // Director creates FIXED_TERM labor contract
    const contractRes = await request(server)
      .post(`/org/hrm/profiles/${employeeId}/contracts`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        contractNo: `HD-${runId}`,
        type: 'FIXED_TERM',
        startDate: '2026-01-01',
        endDate: '2027-01-01',
        baseSalaryVnd: 18000000,
        allowanceVnd: 2000000,
      })
      .expect(201);
    expect(contractRes.body.status).toBe('DRAFT');
    // Payroll fixture represents a pre-existing, already effective contract.
    await ownerPrisma.hrmContract.update({ where: { id: contractRes.body.id }, data: { status: 'ACTIVE' } });

    // Org chart contains department and employee
    const chartRes = await request(server)
      .get('/org/hrm/org-chart')
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    const deptNode = chartRes.body.departments.find((d: { id: string }) => d.id === deptId);
    expect(deptNode?.members.some((m: { id: string }) => m.id === employeeId)).toBe(true);
  });

  it('Phase 2: manages shifts, OT requests with VN Art. 98 multipliers (150%/200%/300%) & monthly timesheet', async () => {
    const server = app.getHttpServer();

    // Create custom shift (Employee forbidden, Director allowed)
    await request(server)
      .post('/org/hrm/shifts')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ name: `Ca Cam ${runId}`, startTime: '08:00', endTime: '17:00' })
      .expect(403);

    const shiftRes = await request(server)
      .post('/org/hrm/shifts')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ name: `Ca Linh Hoat ${runId}`, startTime: '09:00', endTime: '18:00', graceLateMinutes: 15 })
      .expect(201);
    createdShiftIds.push(shiftRes.body.id);

    // Employee submits weekend OT request (200% multiplier per VN Labor Law Art. 98)
    const month = new Date().toISOString().slice(0, 7);
    const otDate = `${month}-15`;
    const otRes = await request(server)
      .post('/org/hrm/overtime')
      .set('Authorization', `Bearer ${empToken}`)
      .send({
        date: otDate,
        startTime: '09:00',
        endTime: '12:00',
        dayType: 'WEEKEND',
        reason: 'Triển khai nâng cấp máy chủ cuối tuần',
      })
      .expect(201);
    expect(otRes.body.minutes).toBe(180);
    expect(otRes.body.multiplier).toBe(2.0);
    expect(otRes.body.status).toBe('PENDING');

    // Director approves OT -> monthly timesheet reflects 3.0h actual OT and 6.0h weighted OT
    await request(server)
      .post(`/org/hrm/overtime/${otRes.body.id}/review`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ action: 'APPROVE' })
      .expect(201);

    const tsRes = await request(server)
      .get('/org/hrm/timesheet')
      .query({ month })
      .set('Authorization', `Bearer ${directorToken}`)
      .expect(200);
    const empRow = tsRes.body.rows.find((r: { userId: string }) => r.userId === employeeId);
    expect(empRow?.approvedOtHours).toBe(3);
    expect(empRow?.otWeightedHours).toBe(6);
  });

  it('Phase 3: calculates VN Labor Code annual leave balance (12 days + 5-yr seniority) & Vietnam statutory holidays', async () => {
    const server = app.getHttpServer();
    const year = new Date().getFullYear();

    // Set hireDate to 6 years ago -> should earn +1 seniority day per Art. 114 VN Labor Code!
    const hireDate6YearsAgo = `${year - 6}-01-15`;
    await request(server)
      .patch(`/org/hrm/profiles/${employeeId}`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ hireDate: hireDate6YearsAgo })
      .expect(200);

    // Adjust carryOverDays = 2 for the employee
    const adjRes = await request(server)
      .patch(`/org/hrm/leave/balances/${employeeId}`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ year, carryOverDays: 2, adjustedDays: 0 })
      .expect(200);
    expect(adjRes.body.baseDays).toBe(12);
    expect(adjRes.body.seniorityDays).toBeGreaterThanOrEqual(1);
    expect(adjRes.body.carryOverDays).toBe(2);
    expect(adjRes.body.totalEntitledDays).toBe(12 + adjRes.body.seniorityDays + 2);

    // Vietnam statutory holidays auto-seeded for year
    const holRes = await request(server)
      .get('/org/hrm/holidays')
      .query({ year })
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    expect(holRes.body.items.some((h: { date: string }) => h.date === `${year}-09-02`)).toBe(true);
  });

  it('Phase 4: calculates VN payroll (BHXH 8%, BHYT 1.5%, BHTN 1%, OT, 11M+4.4M deductions, 7-bracket PIT) & enforces RBAC', async () => {
    const server = app.getHttpServer();
    // Use a dedicated test month (2035-06) so it never collides with live demo periods
    const testMonth = '2035-06';

    // Employee cannot generate payroll
    await request(server)
      .post('/org/hrm/payroll/generate')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ month: testMonth })
      .expect(403);

    // Director generates payroll for 2035-06
    const genRes = await request(server)
      .post('/org/hrm/payroll/generate')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ month: testMonth })
      .expect(201);
    expect(genRes.body.period?.status).toBe('DRAFT');
    if (genRes.body.period?.id) {
      createdPayrollPeriodIds.push(genRes.body.period.id);
    }

    const empSlip = genRes.body.payslips.find(
      (s: { userId: string }) => s.userId === employeeId,
    );
    expect(empSlip).toBeTruthy();
    // From Phase 1: baseSalary=18,000,000, allowance=2,000,000, dependentsCount=1
    expect(empSlip.baseSalaryVnd).toBe(18_000_000);
    expect(empSlip.allowanceVnd).toBe(2_000_000);
    expect(empSlip.grossSalaryVnd).toBe(20_000_000);
    // BHXH 8% = 1,440,000; BHYT 1.5% = 270,000; BHTN 1% = 180,000; total = 1,890,000
    expect(empSlip.empBhxhVnd).toBe(1_440_000);
    expect(empSlip.empBhytVnd).toBe(270_000);
    expect(empSlip.empBhtnVnd).toBe(180_000);
    expect(empSlip.empInsuranceTotalVnd).toBe(1_890_000);
    // Employer 21.5% of 18,000,000 = 3,870,000
    expect(empSlip.erInsuranceTotalVnd).toBe(3_870_000);
    // Taxable = 20,000,000 - 1,890,000 - 11,000,000 - 4,400,000 = 2,710,000 -> 5% bracket = 135,500
    expect(empSlip.taxableIncomeVnd).toBe(2_710_000);
    expect(empSlip.pitTaxVnd).toBe(135_500);
    expect(empSlip.netSalaryVnd).toBe(20_000_000 - 1_890_000 - 135_500);

    // Director adds 10,000,000 bonus -> taxable jumps to 12,710,000 (brackets 1+2+3: 250k + 500k + 2.71M*15% = 1,156,500)
    const patched = await request(server)
      .patch(`/org/hrm/payroll/payslips/${empSlip.id}`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ bonusVnd: 10_000_000, notes: 'Thưởng hoàn thành mục tiêu' })
      .expect(200);
    expect(patched.body.grossSalaryVnd).toBe(30_000_000);
    expect(patched.body.taxableIncomeVnd).toBe(12_710_000);
    expect(patched.body.pitTaxVnd).toBe(1_156_500);

    // Employee sees ONLY their own payslip
    const empView = await request(server)
      .get('/org/hrm/payroll')
      .query({ month: testMonth })
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    expect(empView.body.payslips).toHaveLength(1);
    expect(empView.body.payslips[0].userId).toBe(employeeId);

    // Director finalizes payroll -> subsequent edits rejected with 409
    const finRes = await request(server)
      .patch(`/org/hrm/payroll/${testMonth}/status`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ status: 'FINALIZED' })
      .expect(200);
    expect(finRes.body.period.status).toBe('FINALIZED');

    await request(server)
      .patch(`/org/hrm/payroll/payslips/${empSlip.id}`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ bonusVnd: 0 })
      .expect(409);
  });

  it('Phase 5: manages recruitment (jobs, candidates, interviews) & onboarding/offboarding checklists', async () => {
    const server = app.getHttpServer();

    // Employee forbidden from creating job postings
    await request(server)
      .post('/org/hrm/jobs')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ title: 'Unauthorized Role', description: 'Should fail RBAC' })
      .expect(403);

    // Director creates job posting
    const jobRes = await request(server)
      .post('/org/hrm/jobs')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        title: `Senior TypeScript Engineer ${runId}`,
        departmentId: deptId,
        employmentType: 'INDEFINITE',
        headcount: 2,
        salaryMinVnd: 25_000_000,
        salaryMaxVnd: 40_000_000,
        location: 'Hà Nội',
        description: 'Phát triển nền tảng QSystem HRM & QSocial',
      })
      .expect(201);
    createdJobIds.push(jobRes.body.id);
    expect(jobRes.body.status).toBe('OPEN');

    // Employee can see OPEN jobs
    const empJobs = await request(server)
      .get('/org/hrm/jobs')
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    expect(empJobs.body.some((j: { id: string }) => j.id === jobRes.body.id)).toBe(true);

    // Director adds candidate
    const candRes = await request(server)
      .post('/org/hrm/candidates')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        jobId: jobRes.body.id,
        fullName: 'Trần Gia Huy',
        email: `cand-${runId}@example.com`,
        phone: '0912345678',
        source: 'LinkedIn',
        expectedSalaryVnd: 32_000_000,
      })
      .expect(201);
    expect(candRes.body.stage).toBe('APPLIED');

    // Director schedules interview with employeeId as interviewer -> auto-advances candidate to INTERVIEW
    const ivRes = await request(server)
      .post('/org/hrm/interviews')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        candidateId: candRes.body.id,
        interviewerId: employeeId,
        scheduledAt: new Date(Date.now() + 86_400_000).toISOString(),
        roundName: 'Vòng 1 - Phỏng vấn kỹ thuật',
        location: 'Google Meet',
      })
      .expect(201);
    expect(ivRes.body.candidateStage).toBe('INTERVIEW');

    // Assigned interviewer (employeeId) submits score & feedback
    const ivScored = await request(server)
      .patch(`/org/hrm/interviews/${ivRes.body.id}`)
      .set('Authorization', `Bearer ${empToken}`)
      .send({ status: 'COMPLETED', score: 9, feedback: 'Kỹ năng hệ thống xuất sắc' })
      .expect(200);
    expect(ivScored.body.status).toBe('COMPLETED');
    expect(ivScored.body.score).toBe(9);

    // Director moves candidate to HIRED
    const hiredRes = await request(server)
      .patch(`/org/hrm/candidates/${candRes.body.id}`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ stage: 'HIRED', rating: 5 })
      .expect(200);
    expect(hiredRes.body.stage).toBe('HIRED');

    // Director creates ONBOARDING plan for employee -> auto-seeds 6 VN standard tasks
    const planRes = await request(server)
      .post('/org/hrm/onboarding')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        userId: employeeId,
        type: 'ONBOARDING',
        startDate: '2026-12-01',
        targetDate: '2026-12-31',
        mentorId: directorId,
      })
      .expect(201);
    createdOnboardingPlanIds.push(planRes.body.id);
    expect(planRes.body.totalTasks).toBe(6);
    expect(planRes.body.progressPct).toBe(0);

    // Employee sees own onboarding plan and completes every task -> plan auto-completes!
    const empPlans = await request(server)
      .get('/org/hrm/onboarding')
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    expect(empPlans.body.some((p: { id: string }) => p.id === planRes.body.id)).toBe(true);

    let lastPlanState = planRes.body;
    for (const task of planRes.body.tasks as Array<{ id: string }>) {
      const toggled = await request(server)
        .patch(`/org/hrm/onboarding/tasks/${task.id}`)
        .set('Authorization', `Bearer ${empToken}`)
        .send({ isDone: true })
        .expect(200);
      lastPlanState = toggled.body;
    }
    expect(lastPlanState.progressPct).toBe(100);
    expect(lastPlanState.status).toBe('COMPLETED');

    // Director also creates OFFBOARDING plan -> auto-seeds 6 VN Labor Code tasks
    const offRes = await request(server)
      .post('/org/hrm/onboarding')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        userId: employeeId,
        type: 'OFFBOARDING',
        startDate: '2027-01-01',
      })
      .expect(201);
    createdOnboardingPlanIds.push(offRes.body.id);
    expect(offRes.body.totalTasks).toBe(6);
    expect(offRes.body.type).toBe('OFFBOARDING');
  });

  it('Phase 6: manages KPI/OKR performance cycles, anonymous 360 feedback & internal training certificates', async () => {
    const server = app.getHttpServer();

    // Employee cannot create review cycle
    await request(server)
      .post('/org/hrm/performance/cycles')
      .set('Authorization', `Bearer ${empToken}`)
      .send({
        name: 'Unauthorized Cycle',
        periodLabel: 'Q4-2026',
        startDate: '2026-10-01',
        endDate: '2026-12-31',
      })
      .expect(403);

    // Director creates review cycle (auto-seeds reviews for active users)
    const cycleRes = await request(server)
      .post('/org/hrm/performance/cycles')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        name: `Đánh giá Q4/2026 ${runId}`,
        periodLabel: `Q4-2026-${runId}`,
        startDate: '2026-10-01',
        endDate: '2026-12-31',
      })
      .expect(201);
    createdReviewCycleIds.push(cycleRes.body.id);
    expect(cycleRes.body.reviewCount).toBeGreaterThanOrEqual(2);

    // Employee fetches own review in cycle
    const empRevList = await request(server)
      .get('/org/hrm/performance/reviews')
      .query({ cycleId: cycleRes.body.id })
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    const empReview = empRevList.body.reviews.find(
      (r: { userId: string }) => r.userId === employeeId,
    );
    expect(empReview).toBeTruthy();

    // Employee adds KPI + OKR goals and submits self-review
    const withGoal = await request(server)
      .post(`/org/hrm/performance/reviews/${empReview.id}/goals`)
      .set('Authorization', `Bearer ${empToken}`)
      .send({
        type: 'OKR',
        title: 'Hoàn thiện module QHRM Phase 6',
        targetMetric: '100% test tích hợp vượt qua',
        weightPct: 60,
        progressPct: 100,
      })
      .expect(201);
    expect(withGoal.body.goals).toHaveLength(1);

    const selfSub = await request(server)
      .patch(`/org/hrm/performance/reviews/${empReview.id}`)
      .set('Authorization', `Bearer ${empToken}`)
      .send({ selfScore: 88, selfComment: 'Hoàn thành vượt tiến độ', submitSelf: true })
      .expect(200);
    expect(selfSub.body.status).toBe('SELF_SUBMITTED');

    // Director submits anonymous 360 feedback for employee -> score 90
    const fbRes = await request(server)
      .post(`/org/hrm/performance/reviews/${empReview.id}/feedback-360`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        relationship: 'MANAGER',
        score: 90,
        strengths: 'Chủ động và làm việc nhóm rất tốt',
        isAnonymous: true,
      })
      .expect(201);
    expect(fbRes.body.peerAvgScore).toBe(90);

    // Employee sees masked anonymous feedback author
    const empCheckFb = await request(server)
      .get('/org/hrm/performance/reviews')
      .query({ cycleId: cycleRes.body.id })
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    const empUpdatedRev = empCheckFb.body.reviews.find(
      (r: { id: string }) => r.id === empReview.id,
    );
    expect(empUpdatedRev.peerFeedbacks[0].fromUserName).toBe('Đồng nghiệp ẩn danh');

    // Director scores managerScore=85 and finalizes -> final = 85*0.8 + 90*0.2 = 86 ('Tốt')
    const finalized = await request(server)
      .patch(`/org/hrm/performance/reviews/${empReview.id}`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        managerScore: 85,
        managerComment: 'Đạt kết quả rất tốt',
        developmentPlan: 'Học thêm kiến trúc hệ thống',
        finalize: true,
      })
      .expect(200);
    expect(finalized.body.status).toBe('FINALIZED');
    expect(finalized.body.finalScore).toBe(86);
    expect(finalized.body.ratingGrade).toBe('Tốt');

    // Internal training: Director creates course, employee enrolls & completes -> auto-certificate
    const courseRes = await request(server)
      .post('/org/hrm/training/courses')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        title: `Bảo mật thông tin nội bộ ${runId}`,
        category: 'An toàn lao động',
        format: 'Online',
        durationHours: 3,
        isMandatory: true,
        description: 'Khóa học bắt buộc về bảo mật dữ liệu nhân sự',
      })
      .expect(201);
    createdCourseIds.push(courseRes.body.id);

    const enrolled = await request(server)
      .post(`/org/hrm/training/courses/${courseRes.body.id}/enroll`)
      .set('Authorization', `Bearer ${empToken}`)
      .send({})
      .expect(201);
    expect(enrolled.body.myEnrollment?.status).toBe('ENROLLED');

    const completed = await request(server)
      .patch(`/org/hrm/training/enrollments/${enrolled.body.myEnrollment.id}`)
      .set('Authorization', `Bearer ${empToken}`)
      .send({ progressPct: 100 })
      .expect(200);
    expect(completed.body.myEnrollment?.status).toBe('COMPLETED');
    expect(completed.body.myEnrollment?.certificateNo).toMatch(/^CERT-/);
  });

  it('Phase 7: serves HRM analytics dashboard, personal data export, 30-day account deletion grace & legal hold governance', async () => {
    const server = app.getHttpServer();

    // Director fetches executive HRM dashboard
    const dashRes = await request(server)
      .get('/org/hrm/analytics/dashboard')
      .set('Authorization', `Bearer ${directorToken}`)
      .expect(200);
    expect(dashRes.body.headcount.active).toBeGreaterThanOrEqual(2);
    expect(dashRes.body.contracts).toBeTruthy();
    expect(dashRes.body.recruitment).toBeTruthy();
    expect(dashRes.body.performanceAndTraining).toBeTruthy();
    expect(dashRes.body.retention).toBeTruthy();

    // Employee exports personal data JSON (no passwordHash leaked!)
    const expRes = await request(server)
      .get('/org/hrm/privacy/export')
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    expect(expRes.body.user?.email).toBe(empEmail);
    expect(expRes.body.user?.passwordHash).toBeUndefined();
    expect(expRes.body.policy?.accountDeletionGraceDays).toBe(30);
    expect(Array.isArray(expRes.body.contracts)).toBe(true);

    // Employee requests account deletion (30-day grace period) then cancels it
    const reqDel = await request(server)
      .post('/org/hrm/privacy/deletion-request')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ reason: 'Kiểm thử luồng chờ xóa 30 ngày' })
      .expect(201);
    expect(reqDel.body.deletionScheduledFor).toBeTruthy();
    expect(reqDel.body.daysRemaining).toBeGreaterThanOrEqual(29);

    const cancelDel = await request(server)
      .delete('/org/hrm/privacy/deletion-request')
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    expect(cancelDel.body.deletionScheduledFor).toBeNull();

    // Director activates Legal Hold on employee -> employee cannot request deletion (409 LEGAL_HOLD)
    await request(server)
      .patch(`/org/hrm/privacy/legal-hold/${employeeId}`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ legalHold: true, legalHoldReason: 'Kiểm toán nội bộ' })
      .expect(200);

    await request(server)
      .post('/org/hrm/privacy/deletion-request')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ reason: 'Should be blocked by legal hold' })
      .expect(409);

    // Director releases legal hold, inspects governance audit logs & triggers purge-expired
    await request(server)
      .patch(`/org/hrm/privacy/legal-hold/${employeeId}`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ legalHold: false })
      .expect(200);

    const govRes = await request(server)
      .get('/org/hrm/privacy/governance')
      .set('Authorization', `Bearer ${directorToken}`)
      .expect(200);
    expect(
      govRes.body.recentAuditLogs.some(
        (a: { action: string }) => a.action === 'PERSONAL_DATA_EXPORT',
      ),
    ).toBe(true);

    const purgeRes = await request(server)
      .post('/org/hrm/privacy/purge-expired')
      .set('Authorization', `Bearer ${directorToken}`)
      .expect(201);
    expect(typeof purgeRes.body.purgedPosts).toBe('number');
    expect(typeof purgeRes.body.purgedAccounts).toBe('number');
  });
});
