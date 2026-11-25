import { describe, expect, it, vi } from 'vitest';
import { PrismaService, type ScopeViewer } from '../src/prisma/prisma.service';

// No DB: $transaction is stubbed to hand `fn` a fake tx, so we count exactly
// what one forUser() call issues (transactions, set_config, user lookups) and
// what `where` reaches the delegate.
function harness() {
  const svc = new PrismaService();
  const tx = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    user: { findUnique: vi.fn().mockResolvedValue(null) },
    file: { findMany: vi.fn().mockResolvedValue([]) },
    taskChecklistItem: {
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    tag: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  };
  const $transaction = vi.fn(async (fn: (t: unknown) => unknown) => fn(tx));
  (svc as unknown as { $transaction: unknown }).$transaction = $transaction;
  return { svc, tx, $transaction };
}

const mgr: ScopeViewer = { id: 'u-mgr', role: 'MANAGER', managedDepartmentIds: ['d1', 'd2'], departmentId: null };
const emp: ScopeViewer = { id: 'u-emp', role: 'EMPLOYEE', managedDepartmentIds: [], departmentId: 'd1' };

describe('PrismaService.forUser (resolved viewer)', () => {
  it('opens one transaction, sets RLS identity, never re-queries the user', async () => {
    const { svc, tx, $transaction } = harness();
    await svc.forUser(mgr).file.findMany({ where: { key: 'k' } });
    expect($transaction).toHaveBeenCalledTimes(1);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1); // SET LOCAL / set_config still runs
    expect(tx.user.findUnique).toHaveBeenCalledTimes(0);
  });

  it('applies the scope exactly once to the WHERE clause', async () => {
    const { svc, tx } = harness();
    await svc.forUser(mgr).file.findMany({ where: { key: 'k' } });
    expect(tx.file.findMany).toHaveBeenCalledTimes(1);
    expect(tx.file.findMany.mock.calls[0][0].where).toEqual({
      AND: [
        { key: 'k' },
        { OR: [{ ownerId: 'u-mgr' }, { departmentId: { in: ['d1', 'd2'] } }] },
      ],
    });
  });
});

describe('PrismaService.runAsUser (string id)', () => {
  it('still resolves the viewer from the DB for a bare user id', async () => {
    const { svc, tx } = harness();
    await svc.runAsUser('u-1', async () => undefined);
    expect(tx.user.findUnique).toHaveBeenCalledTimes(1);
  });
});

describe('QTask Phase 1 scoped delegates', () => {
  it('includes parent task on SINGLE_WRITES pre-image probe for taskChecklistItem so EMPLOYEE can update own task checklist', async () => {
    const { svc, tx } = harness();
    tx.taskChecklistItem.findUnique.mockResolvedValueOnce({
      id: 'chk-1',
      taskId: 't-1',
      task: { id: 't-1', ownerId: 'u-dir', assigneeId: 'u-emp', departmentId: 'd1' },
    });
    tx.taskChecklistItem.update.mockResolvedValueOnce({ id: 'chk-1', isDone: true });

    const client = svc.forUser(emp) as unknown as {
      taskChecklistItem: { update: (a: unknown) => Promise<unknown> };
    };
    const updated = await client.taskChecklistItem.update({
      where: { id: 'chk-1' },
      data: { isDone: true },
    });

    expect(updated).toEqual({ id: 'chk-1', isDone: true });
    expect(tx.taskChecklistItem.findUnique).toHaveBeenCalledWith({
      where: { id: 'chk-1' },
      include: { task: true },
    });

    tx.taskChecklistItem.findUnique.mockResolvedValueOnce({
      id: 'chk-2',
      taskId: 't-other',
      task: { id: 't-other', ownerId: 'u-dir', assigneeId: 'u-someone-else', departmentId: 'd2' },
    });
    await expect(
      client.taskChecklistItem.update({ where: { id: 'chk-2' }, data: { isDone: true } }),
    ).rejects.toThrow(/scoped access denied/);
  });

  it('allows all roles to read company tags but blocks EMPLOYEE tag writes', async () => {
    const { svc, tx } = harness();
    const empClient = svc.forUser(emp) as unknown as {
      tag: {
        findMany: (a?: unknown) => Promise<unknown>;
        create: (a: unknown) => Promise<unknown>;
      };
    };
    await empClient.tag.findMany({});
    expect(tx.tag.findMany).toHaveBeenCalledWith({ where: undefined });
    await expect(empClient.tag.create({ data: { name: 'VIP', color: 'red' } })).rejects.toThrow(
      /scoped access denied/,
    );
  });
});
