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

describe('QTask Phase 1 Expansion API (Workflow, Checklists, Subtasks, Dependencies, Tags, Recurrence)', () => {
  const runId = randomUUID().slice(0, 8);
  const ownerUrl = process.env.RLS_OWNER_URL || process.env.DATABASE_URL;
  const ownerPrisma = new PrismaClient({ datasources: { db: { url: ownerUrl } } });

  let app: NestExpressApplication;
  let deptAId = '';
  let deptBId = '';
  let projectId = '';
  let directorId = '';
  let managerAId = '';
  let employeeAId = '';
  let employeeBId = '';

  const password = 'QtPhase1!2026';
  let directorToken = '';
  let managerToken = '';
  let empAToken = '';
  let empBToken = '';

  async function loginAs(email: string, key: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .set('x-test-suite-id', `${runId}-${key}`)
      .send({ email, password })
      .expect(201);
    return res.body.accessToken as string;
  }

  beforeAll(async () => {
    process.env.TEST_JWT_SECRET ??= 'qtask-phase1-test-jwt-secret-000000';
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication<NestExpressApplication>({ bodyParser: false });
    applyHttpHardening(app, { bodyLimit: '64kb' });
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    const passwordHash = await argon2.hash(password);
    const deptA = await ownerPrisma.department.create({ data: { name: `QT1 Dept A ${runId}` } });
    const deptB = await ownerPrisma.department.create({ data: { name: `QT1 Dept B ${runId}` } });
    deptAId = deptA.id;
    deptBId = deptB.id;

    const dir = await ownerPrisma.user.create({
      data: { email: `qt1-dir-${runId}@qsystem.local`, name: 'Giám đốc QT1', passwordHash, role: 'DIRECTOR' },
    });
    const mgr = await ownerPrisma.user.create({
      data: {
        email: `qt1-mgr-${runId}@qsystem.local`,
        name: 'Quản lý QT1',
        passwordHash,
        role: 'MANAGER',
        departmentId: deptAId,
        reportsToId: dir.id,
      },
    });
    await ownerPrisma.department.update({ where: { id: deptAId }, data: { managerId: mgr.id } });

    const empA = await ownerPrisma.user.create({
      data: {
        email: `qt1-empa-${runId}@qsystem.local`,
        name: 'Nhân viên A',
        passwordHash,
        role: 'EMPLOYEE',
        departmentId: deptAId,
        reportsToId: mgr.id,
      },
    });
    const empB = await ownerPrisma.user.create({
      data: {
        email: `qt1-empb-${runId}@qsystem.local`,
        name: 'Nhân viên B',
        passwordHash,
        role: 'EMPLOYEE',
        departmentId: deptBId,
      },
    });

    directorId = dir.id;
    managerAId = mgr.id;
    employeeAId = empA.id;
    employeeBId = empB.id;

    const proj = await ownerPrisma.project.create({
      data: { name: `QT1 Project ${runId}`, ownerId: dir.id },
    });
    projectId = proj.id;

    directorToken = await loginAs(dir.email, 'dir');
    managerToken = await loginAs(mgr.email, 'mgr');
    empAToken = await loginAs(empA.email, 'empa');
    empBToken = await loginAs(empB.email, 'empb');
  });

  afterAll(async () => {
    await ownerPrisma.task.deleteMany({ where: { title: { contains: runId } } }).catch(() => {});
    if (projectId) {
      await ownerPrisma.project.deleteMany({ where: { id: projectId } }).catch(() => {});
    }
    await ownerPrisma.tag.deleteMany({ where: { name: { contains: runId } } }).catch(() => {});
    await ownerPrisma.department.updateMany({
      where: { id: { in: [deptAId, deptBId].filter(Boolean) } },
      data: { managerId: null },
    }).catch(() => {});
    await ownerPrisma.user.deleteMany({
      where: { id: { in: [employeeAId, employeeBId, managerAId, directorId].filter(Boolean) } },
    }).catch(() => {});
    await ownerPrisma.department.deleteMany({
      where: { id: { in: [deptAId, deptBId].filter(Boolean) } },
    }).catch(() => {});
    await app?.close();
    await ownerPrisma.$disconnect();
  });

  it('supports 4-state bidirectional workflow transitions and dynamic overdue filtering (including legacy status=Quá hạn)', async () => {
    const createOverdue = await request(app.getHttpServer())
      .post('/org/tasks')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        title: `Overdue Workflow ${runId}`,
        what: `Overdue Workflow ${runId}`,
        who: employeeAId,
        when: '2025-01-10',
        where: 'QTask',
        dueDate: '2025-01-10',
        assigneeId: employeeAId,
        departmentId: deptAId,
        projectId,
        status: 'Cần làm',
      })
      .expect(201);

    const taskId = createOverdue.body.task.id as string;
    expect(createOverdue.body.task.status).toBe('Cần làm');
    expect(createOverdue.body.task.isOverdue).toBe(true);

    await request(app.getHttpServer())
      .post('/org/tasks')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        title: `Future Workflow ${runId}`,
        what: `Future Workflow ${runId}`,
        who: employeeAId,
        when: '2099-12-31',
        where: 'QTask',
        dueDate: '2099-12-31',
        assigneeId: employeeAId,
        departmentId: deptAId,
        projectId,
        status: 'Cần làm',
      })
      .expect(201);

    // Bidirectional transitions across all 4 states
    for (const nextStatus of ['Đang làm', 'Chờ duyệt', 'Đang làm', 'Hoàn thành', 'Cần làm'] as const) {
      const patchRes = await request(app.getHttpServer())
        .patch(`/org/tasks/${taskId}`)
        .set('Authorization', `Bearer ${empAToken}`)
        .send({ status: nextStatus })
        .expect(200);
      expect(patchRes.body.task.status).toBe(nextStatus);
      expect(patchRes.body.task.isOverdue).toBe(nextStatus !== 'Hoàn thành');
    }

    const overdueRes = await request(app.getHttpServer())
      .get(`/org/tasks?q=${encodeURIComponent(runId)}&overdue=true`)
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(200);
    expect(overdueRes.body.items.map((t: { id: string }) => t.id)).toEqual([taskId]);

    const legacyOverdueRes = await request(app.getHttpServer())
      .get(`/org/tasks?q=${encodeURIComponent(runId)}&status=${encodeURIComponent('Quá hạn')}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(200);
    expect(legacyOverdueRes.body.items.map((t: { id: string }) => t.id)).toEqual([taskId]);

    const analyticsRes = await request(app.getHttpServer())
      .get('/org/analytics/overview')
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(200);
    expect(analyticsRes.body.byStatus).toHaveProperty('Cần làm');
    expect(analyticsRes.body.overdue).toBeGreaterThanOrEqual(1);
  });

  it('manages task checklists with auto-recalculated progress and enforces RBAC scope', async () => {
    const created = await request(app.getHttpServer())
      .post('/org/tasks')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        title: `Checklist Task ${runId}`,
        what: `Checklist Task ${runId}`,
        who: employeeAId,
        when: '2026-12-20',
        where: 'QTask',
        dueDate: '2026-12-20',
        assigneeId: employeeAId,
        departmentId: deptAId,
        projectId,
      })
      .expect(201);
    const taskId = created.body.task.id as string;

    const c1 = await request(app.getHttpServer())
      .post(`/org/tasks/${taskId}/checklist`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ title: `Bước 1 ${runId}` })
      .expect(201);
    const c2 = await request(app.getHttpServer())
      .post(`/org/tasks/${taskId}/checklist`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ title: `Bước 2 ${runId}` })
      .expect(201);
    const c3 = await request(app.getHttpServer())
      .post(`/org/tasks/${taskId}/checklist`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ title: `Bước 3 ${runId}` })
      .expect(201);

    // Unrelated employee in dept B cannot read or mutate checklist
    await request(app.getHttpServer())
      .get(`/org/tasks/${taskId}/checklist`)
      .set('Authorization', `Bearer ${empBToken}`)
      .expect(404);

    // Assigned employee toggles item 1 & 2 -> progress becomes 33% then 67%
    const t1 = await request(app.getHttpServer())
      .patch(`/org/tasks/${taskId}/checklist/${c1.body.item.id}`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ isDone: true })
      .expect(200);
    expect(t1.body.progress).toBe(33);

    const t2 = await request(app.getHttpServer())
      .patch(`/org/tasks/${taskId}/checklist/${c2.body.item.id}`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ isDone: true })
      .expect(200);
    expect(t2.body.progress).toBe(67);

    // Deleting the remaining unchecked item recalculates progress to 100% (2/2 done)
    const del = await request(app.getHttpServer())
      .delete(`/org/tasks/${taskId}/checklist/${c3.body.item.id}`)
      .set('Authorization', `Bearer ${empAToken}`)
      .expect(200);
    expect(del.body.progress).toBe(100);

    const listRes = await request(app.getHttpServer())
      .get(`/org/tasks?q=${encodeURIComponent(`Checklist Task ${runId}`)}`)
      .set('Authorization', `Bearer ${empAToken}`)
      .expect(200);
    expect(listRes.body.items[0]).toMatchObject({
      id: taskId,
      progress: 100,
      checklistDone: 2,
      checklistTotal: 2,
    });
  });

  it('promotes checklist items to subtasks and rejects self/multi-hop parent hierarchy cycles', async () => {
    const p1Res = await request(app.getHttpServer())
      .post('/org/tasks')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        title: `Parent P1 ${runId}`,
        what: `Parent P1 ${runId}`,
        who: managerAId,
        when: '2026-12-25',
        where: 'QTask',
        dueDate: '2026-12-25',
        assigneeId: managerAId,
        departmentId: deptAId,
        projectId,
      })
      .expect(201);
    const p1Id = p1Res.body.task.id as string;

    const itemRes = await request(app.getHttpServer())
      .post(`/org/tasks/${p1Id}/checklist`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ title: `Subtask từ checklist ${runId}` })
      .expect(201);

    const convRes = await request(app.getHttpServer())
      .post(`/org/tasks/${p1Id}/checklist/${itemRes.body.item.id}/convert`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ assigneeId: employeeAId, dueDate: '2026-12-22', priority: 'HIGH' })
      .expect(201);

    const p2Id = convRes.body.subtask.id as string;
    expect(convRes.body.subtask.parentTaskId).toBe(p1Id);
    expect(convRes.body.subtask.status).toBe('Cần làm');
    expect(convRes.body.item.isDone).toBe(true);
    expect(convRes.body.item.convertedTaskId).toBe(p2Id);

    const p3Res = await request(app.getHttpServer())
      .post('/org/tasks')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        title: `Child P3 ${runId}`,
        what: `Child P3 ${runId}`,
        who: employeeAId,
        when: '2026-12-23',
        where: 'QTask',
        dueDate: '2026-12-23',
        assigneeId: employeeAId,
        departmentId: deptAId,
        projectId,
        parentTaskId: p2Id,
      })
      .expect(201);
    const p3Id = p3Res.body.task.id as string;

    // Self-parenting rejected
    await request(app.getHttpServer())
      .patch(`/org/tasks/${p1Id}`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ parentTaskId: p1Id })
      .expect(409);

    // Transitive cycle P1 -> P2 -> P3 -> P1 rejected with HIERARCHY_CYCLE
    const cycleRes = await request(app.getHttpServer())
      .patch(`/org/tasks/${p1Id}`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ parentTaskId: p3Id })
      .expect(409);
    expect(cycleRes.body.code).toBe('HIERARCHY_CYCLE');

    const subtasksRes = await request(app.getHttpServer())
      .get(`/org/tasks/${p1Id}/subtasks`)
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(200);
    expect(subtasksRes.body.map((s: { id: string }) => s.id)).toContain(p2Id);
  });

  it('tracks soft-guard task dependencies, filters blocked tasks, and rejects multi-hop DAG cycles', async () => {
    const mkTask = async (label: string) => {
      const res = await request(app.getHttpServer())
        .post('/org/tasks')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          title: `${label} ${runId}`,
          what: `${label} ${runId}`,
          who: employeeAId,
          when: '2026-12-28',
          where: 'QTask',
          dueDate: '2026-12-28',
          assigneeId: employeeAId,
          departmentId: deptAId,
          projectId,
        })
        .expect(201);
      return res.body.task.id as string;
    };

    const aId = await mkTask('Dep A');
    const bId = await mkTask('Dep B');
    const cId = await mkTask('Dep C');

    // B depends on A; C depends on B
    await request(app.getHttpServer())
      .post(`/org/tasks/${bId}/dependencies`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ dependsOnTaskId: aId })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/org/tasks/${cId}/dependencies`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ dependsOnTaskId: bId })
      .expect(201);

    // Self-dependency rejected
    const selfRes = await request(app.getHttpServer())
      .post(`/org/tasks/${aId}/dependencies`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ dependsOnTaskId: aId })
      .expect(409);
    expect(selfRes.body.code).toBe('DEPENDENCY_CYCLE');

    // 3-hop cycle (A depends on C while C -> B -> A) rejected
    const cycleRes = await request(app.getHttpServer())
      .post(`/org/tasks/${aId}/dependencies`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ dependsOnTaskId: cId })
      .expect(409);
    expect(cycleRes.body.code).toBe('DEPENDENCY_CYCLE');

    const depInfo = await request(app.getHttpServer())
      .get(`/org/tasks/${bId}/dependencies`)
      .set('Authorization', `Bearer ${empAToken}`)
      .expect(200);
    expect(depInfo.body.activeBlockerCount).toBe(1);
    expect(depInfo.body.blockedBy[0].dependsOnTask.id).toBe(aId);

    const blockedList = await request(app.getHttpServer())
      .get(`/org/tasks?q=${encodeURIComponent(`Dep `)}&blocked=true`)
      .set('Authorization', `Bearer ${empAToken}`)
      .expect(200);
    const blockedIds = blockedList.body.items.map((t: { id: string }) => t.id);
    expect(blockedIds).toContain(bId);
    expect(blockedIds).toContain(cId);
    expect(blockedIds).not.toContain(aId);

    // Soft guard allows advancing B to 'Chờ duyệt' while A is still open
    await request(app.getHttpServer())
      .patch(`/org/tasks/${bId}`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ status: 'Chờ duyệt' })
      .expect(200);

    // Completing A clears B's active blocker count
    await request(app.getHttpServer())
      .patch(`/org/tasks/${aId}`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ status: 'Hoàn thành' })
      .expect(200);

    const depInfoAfter = await request(app.getHttpServer())
      .get(`/org/tasks/${bId}/dependencies`)
      .set('Authorization', `Bearer ${empAToken}`)
      .expect(200);
    expect(depInfoAfter.body.activeBlockerCount).toBe(0);

    await request(app.getHttpServer())
      .delete(`/org/tasks/${cId}/dependencies/${bId}`)
      .set('Authorization', `Bearer ${empAToken}`)
      .expect(200);
  });

  it('enforces company-wide tag RBAC, case-insensitive uniqueness, task attachment, and tagId filtering', async () => {
    await request(app.getHttpServer())
      .post('/org/tags')
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ name: `Tag Forbidden ${runId}`, color: 'red' })
      .expect(403);

    const createdTag = await request(app.getHttpServer())
      .post('/org/tags')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ name: `Khẩn Cấp ${runId}`, color: 'red' })
      .expect(201);
    const tagId = createdTag.body.tag.id as string;

    // Case-insensitive duplicate rejected with 409 CONFLICT
    const dupRes = await request(app.getHttpServer())
      .post('/org/tags')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ name: `khẩn cấp ${runId.toLowerCase()}`, color: 'amber' })
      .expect(409);
    expect(dupRes.body.code).toBe('CONFLICT');

    const spareTag = await request(app.getHttpServer())
      .post('/org/tags')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ name: `Tạm ${runId}`, color: 'neutral' })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/org/tags/${tagId}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ color: 'amber' })
      .expect(200);

    const taskRes = await request(app.getHttpServer())
      .post('/org/tasks')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        title: `Tagged Task ${runId}`,
        what: `Tagged Task ${runId}`,
        who: employeeAId,
        when: '2026-12-29',
        where: 'QTask',
        dueDate: '2026-12-29',
        assigneeId: employeeAId,
        departmentId: deptAId,
        projectId,
      })
      .expect(201);
    const taskId = taskRes.body.task.id as string;

    // Assigned employee CAN attach existing company tags to their own task
    const putTags = await request(app.getHttpServer())
      .put(`/org/tasks/${taskId}/tags`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ tagIds: [tagId] })
      .expect(200);
    expect(putTags.body.task.tags).toEqual([
      expect.objectContaining({ id: tagId, color: 'amber' }),
    ]);

    const filtered = await request(app.getHttpServer())
      .get(`/org/tasks?tagId=${encodeURIComponent(tagId)}`)
      .set('Authorization', `Bearer ${empAToken}`)
      .expect(200);
    expect(filtered.body.items.map((t: { id: string }) => t.id)).toEqual([taskId]);

    const allTags = await request(app.getHttpServer())
      .get('/org/tags')
      .set('Authorization', `Bearer ${empBToken}`)
      .expect(200);
    expect(allTags.body.some((t: { id: string }) => t.id === tagId)).toBe(true);

    await request(app.getHttpServer())
      .delete(`/org/tags/${spareTag.body.tag.id}`)
      .set('Authorization', `Bearer ${directorToken}`)
      .expect(200);
  });

  it('spawns recurring tasks idempotently on completion with month-end clamping, reset checklists, and end-date stop', async () => {
    const tagRes = await request(app.getHttpServer())
      .post('/org/tags')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ name: `Định kỳ ${runId}`, color: 'green' })
      .expect(201);
    const tagId = tagRes.body.tag.id as string;

    const createRec = await request(app.getHttpServer())
      .post('/org/tasks')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        title: `Báo cáo cuối tháng ${runId}`,
        what: `Báo cáo cuối tháng ${runId}`,
        who: employeeAId,
        when: '2026-01-31',
        where: 'QTask',
        dueDate: '2026-01-31',
        assigneeId: employeeAId,
        departmentId: deptAId,
        projectId,
        recurrenceRule: 'MONTHLY',
        recurrenceEndDate: '2026-03-01',
        tagIds: [tagId],
      })
      .expect(201);
    const firstId = createRec.body.task.id as string;

    const chk = await request(app.getHttpServer())
      .post(`/org/tasks/${firstId}/checklist`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ title: `Đối soát số liệu ${runId}` })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/org/tasks/${firstId}/checklist/${chk.body.item.id}`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ isDone: true })
      .expect(200);

    // First completion spawns Feb 28 occurrence with reset checklist & copied tags
    const complete1 = await request(app.getHttpServer())
      .patch(`/org/tasks/${firstId}`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ status: 'Hoàn thành' })
      .expect(200);

    expect(complete1.body.spawnedNextTask).toBeTruthy();
    const secondTask = complete1.body.spawnedNextTask;
    expect(secondTask.id).not.toBe(firstId);
    expect(secondTask.code).not.toBe(createRec.body.task.code);
    expect(secondTask.status).toBe('Cần làm');
    expect(secondTask.dueDate).toBe('2026-02-28');
    expect(secondTask.progress).toBe(0);
    expect(secondTask.checklistTotal).toBe(1);
    expect(secondTask.checklistDone).toBe(0);
    expect(secondTask.tags.map((t: { id: string }) => t.id)).toEqual([tagId]);

    // Reopening and re-completing firstId must NOT spawn a second copy
    await request(app.getHttpServer())
      .patch(`/org/tasks/${firstId}`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ status: 'Đang làm' })
      .expect(200);
    const recomplete1 = await request(app.getHttpServer())
      .patch(`/org/tasks/${firstId}`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ status: 'Hoàn thành' })
      .expect(200);
    expect(recomplete1.body.spawnedNextTask).toBeNull();

    // Completing Feb 28 occurrence does NOT spawn March 28 because recurrenceEndDate is 2026-03-01
    const complete2 = await request(app.getHttpServer())
      .patch(`/org/tasks/${secondTask.id}`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ status: 'Hoàn thành' })
      .expect(200);
    expect(complete2.body.spawnedNextTask).toBeNull();
  });

  it('enforces FLOW2_MONITOR_ONLY on child mutations, cross-scope cycle/RLS safety, duplicate convert guard, and strict version/date validation', async () => {
    // 1. C1: DIRECT-flow task blocks MANAGER on checklist, dependencies, and tags
    const directRes = await request(app.getHttpServer())
      .post('/org/tasks')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        title: `Direct Flow Task ${runId}`,
        what: `Direct Flow Task ${runId}`,
        who: employeeAId,
        when: '2026-12-20',
        where: 'QTask',
        dueDate: '2026-12-20',
        assigneeId: employeeAId,
        departmentId: deptAId,
        projectId,
        flow: 'DIRECT',
      })
      .expect(201);
    const directTaskId = directRes.body.task.id as string;

    const mgrChkBlock = await request(app.getHttpServer())
      .post(`/org/tasks/${directTaskId}/checklist`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ title: 'Manager should be blocked' })
      .expect(403);
    expect(mgrChkBlock.body.code).toBe('FLOW2_MONITOR_ONLY');

    await request(app.getHttpServer())
      .put(`/org/tasks/${directTaskId}/tags`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ tagIds: [] })
      .expect(403);

    // 2. C2 & C3: Cross-department dependency neither crashes EmpA GET /org/tasks (500) nor allows cross-scope cycle
    const deptBTaskRes = await request(app.getHttpServer())
      .post('/org/tasks')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        title: `Hidden DeptB Task ${runId}`,
        what: `Hidden DeptB Task ${runId}`,
        who: employeeBId,
        when: '2026-12-21',
        where: 'QTask',
        dueDate: '2026-12-21',
        assigneeId: employeeBId,
        departmentId: deptBId,
        projectId,
      })
      .expect(201);
    const hiddenBId = deptBTaskRes.body.task.id as string;

    const empAC3Res = await request(app.getHttpServer())
      .post('/org/tasks')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        title: `Visible DeptA C3 ${runId}`,
        what: `Visible DeptA C3 ${runId}`,
        who: employeeAId,
        when: '2026-12-22',
        where: 'QTask',
        dueDate: '2026-12-22',
        assigneeId: employeeAId,
        departmentId: deptAId,
        projectId,
      })
      .expect(201);
    const visibleC3Id = empAC3Res.body.task.id as string;

    // Director links visibleC3 -> hiddenB -> directTask (both endpoints in Dept A, middle node in Dept B)
    await request(app.getHttpServer())
      .post(`/org/tasks/${visibleC3Id}/dependencies`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ dependsOnTaskId: hiddenBId })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/org/tasks/${hiddenBId}/dependencies`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ dependsOnTaskId: directTaskId })
      .expect(201);

    // C2: EmpA calling GET /org/tasks and GET /dependencies must NOT crash with 500 despite hiddenBId
    await request(app.getHttpServer())
      .get(`/org/tasks?q=${encodeURIComponent(`Visible DeptA C3 ${runId}`)}`)
      .set('Authorization', `Bearer ${empAToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/org/tasks/${visibleC3Id}/dependencies`)
      .set('Authorization', `Bearer ${empAToken}`)
      .expect(200);

    // C3: EmpA trying to link directTask -> visibleC3 must STILL detect transitive cycle through hiddenBId!
    const crossScopeCycle = await request(app.getHttpServer())
      .post(`/org/tasks/${directTaskId}/dependencies`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ dependsOnTaskId: visibleC3Id })
      .expect(409);
    expect(crossScopeCycle.body.code).toBe('DEPENDENCY_CYCLE');

    // 3. I1 & I2: Checklist position monotonic after deletion + duplicate convert rejected with 409
    const i1 = await request(app.getHttpServer())
      .post(`/org/tasks/${directTaskId}/checklist`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ title: 'Item pos 0' })
      .expect(201);
    const i2 = await request(app.getHttpServer())
      .post(`/org/tasks/${directTaskId}/checklist`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ title: 'Item pos 1' })
      .expect(201);
    await request(app.getHttpServer())
      .delete(`/org/tasks/${directTaskId}/checklist/${i1.body.item.id}`)
      .set('Authorization', `Bearer ${empAToken}`)
      .expect(200);
    const i3 = await request(app.getHttpServer())
      .post(`/org/tasks/${directTaskId}/checklist`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ title: 'Item pos 2 (no collision with pos 1)' })
      .expect(201);
    expect(i3.body.item.position).toBeGreaterThan(i2.body.item.position);

    await request(app.getHttpServer())
      .post(`/org/tasks/${directTaskId}/checklist/${i2.body.item.id}/convert`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({})
      .expect(201);
    await request(app.getHttpServer())
      .post(`/org/tasks/${directTaskId}/checklist/${i2.body.item.id}/convert`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({})
      .expect(409);

    // 4. I3: Invalid version string & non-ISO dueDate return 400 (never 500)
    await request(app.getHttpServer())
      .patch(`/org/tasks/${directTaskId}`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ status: 'Đang làm', version: 'not-a-number' })
      .expect(400);
    await request(app.getHttpServer())
      .patch(`/org/tasks/${directTaskId}`)
      .set('Authorization', `Bearer ${empAToken}`)
      .send({ dueDate: '12/31/2099' })
      .expect(400);

    // 5. Mandatory project assignment: POST /org/tasks without projectId rejects with 400 PROJECT_REQUIRED
    const missingProjectRes = await request(app.getHttpServer())
      .post('/org/tasks')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        title: `Missing Project ${runId}`,
        what: `Missing Project ${runId}`,
        who: employeeAId,
        when: '2026-12-22',
        where: 'QTask',
        assigneeId: employeeAId,
        departmentId: deptAId,
      })
      .expect(400);
    expect(missingProjectRes.body.code).toBe('PROJECT_REQUIRED');
  });
});
