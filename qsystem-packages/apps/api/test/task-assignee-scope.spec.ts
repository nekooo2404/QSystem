import { describe, expect, it, vi } from 'vitest';
import type { ScopeViewer } from '../src/prisma/prisma.service';
import { TaskService } from '../src/modules/task/application/task.service';

const manager: ScopeViewer = {
  id: 'manager', role: 'MANAGER', managedDepartmentIds: ['dept-a'], tenantId: 'tenant',
};
const director: ScopeViewer = { ...manager, id: 'director', role: 'DIRECTOR' };
const employee: ScopeViewer = { ...manager, id: 'employee', role: 'EMPLOYEE', managedDepartmentIds: [] };
const assignment = {
  what: 'Prepare report', who: 'recipient', when: '2026-12-08', where: 'Office',
  assigneeId: 'recipient', departmentId: 'dept-a', projectId: 'project',
};
type Assignee = { id: string; departmentId: string; status: string };

function fixture(assignee: Assignee | null) {
  const findUnique = vi.fn().mockResolvedValue(assignee);
  const runAsUser = vi.fn();
  const repo = {
    scoped: vi.fn().mockReturnValue({ user: { findUnique } }),
    findById: vi.fn().mockResolvedValue({
      id: 'task', dueDate: '2026-12-08', startDate: null, assigneeId: 'employee',
      departmentId: 'dept-a', flow: null,
    }),
    runAsUser,
  };
  const service = new TaskService(
    repo as never, null as never, null as never, null as never,
    null as never, null as never, null as never,
  );
  return { service, findUnique, runAsUser };
}

describe('QTask assignee scope and activity checks', () => {
  it('returns forbidden on creation when a manager cannot see the requested assignee', async () => {
    const { service, runAsUser } = fixture(null);
    await expect(service.createTask(manager, assignment)).rejects.toMatchObject({ status: 403 });
    expect(runAsUser).not.toHaveBeenCalled();
  });

  it('does not disclose an out-of-scope recipient status, even if returned by a lookup', async () => {
    const { service, runAsUser } = fixture({ id: 'recipient', departmentId: 'dept-b', status: 'INACTIVE' });
    await expect(service.createTask(manager, assignment)).rejects.toMatchObject({ status: 403 });
    expect(runAsUser).not.toHaveBeenCalled();
  });

  it('keeps validation for an accessible but inactive employee', async () => {
    const { service, runAsUser } = fixture({ id: 'recipient', departmentId: 'dept-a', status: 'INACTIVE' });
    await expect(service.createTask(manager, assignment)).rejects.toMatchObject({ status: 400 });
    await expect(service.updateTask(manager, 'task', { assigneeId: 'recipient' })).rejects.toMatchObject({ status: 400 });
    expect(runAsUser).not.toHaveBeenCalled();
  });

  it('retains a bad-request error for an unknown assignee seen by a director', async () => {
    const { service } = fixture(null);
    await expect(service.createTask(director, assignment)).rejects.toMatchObject({ status: 400 });
  });

  it('rejects an out-of-scope reassignment before any write', async () => {
    const { service, runAsUser } = fixture(null);
    await expect(service.updateTask(manager, 'task', { assigneeId: 'recipient' })).rejects.toMatchObject({ status: 403 });
    expect(runAsUser).not.toHaveBeenCalled();
  });

  it('rejects employee reassignment before querying the recipient', async () => {
    const { service, findUnique } = fixture(null);
    await expect(service.updateTask(employee, 'task', { assigneeId: 'recipient' })).rejects.toMatchObject({ status: 403 });
    expect(findUnique).not.toHaveBeenCalled();
  });
});
