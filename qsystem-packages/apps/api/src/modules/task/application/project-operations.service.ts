import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { PurchaseLineItemSchema } from '@qsystem/contracts';
import { PrismaService, type ScopeViewer } from '../../../prisma/prisma.service';
import { taskError, assertIsoDate } from '../domain/task.rules';
import { calculateWorkload } from '../domain/workload.rules';

const day = (offset = 0) => new Date(Date.now() + 7 * 3600000 + offset * 86400000).toISOString().slice(0, 10);
@Injectable()
export class ProjectOperationsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async overview(viewer: ScopeViewer, id: string) {
    return this.prisma.runAsUser(viewer, async tx => {
      const project = await tx.project.findUnique({ where: { id }, include: { workPackages: true } });
      if (!project) throw taskError('NOT_FOUND', 'Không tìm thấy dự án', HttpStatus.NOT_FOUND);
      const canManage = viewer.role === 'DIRECTOR' || (viewer.role === 'MANAGER' && project.ownerId === viewer.id);
      const canFinance = viewer.role === 'DIRECTOR' || viewer.role === 'ACCOUNTANT';
      const [tasks, requests, vouchers] = await Promise.all([
        tx.task.findMany({ where: { projectId: id }, orderBy: [{ dueDate: 'asc' }, { id: 'asc' }], select: {
          id: true, title: true, code: true, status: true, startDate: true, dueDate: true,
          estimatedHours: true, assigneeId: true, assigneeName: true, version: true, workPackageId: true,
        }}),
        tx.purchaseRequest.findMany({ where: { projectId: id, ...(viewer.role === 'MANAGER' ? { OR: [{requesterId:viewer.id},{requesterId:{in:(await tx.user.findMany({select:{id:true}})).map(u=>u.id)}}] } : {}) }, orderBy: { createdAt: 'desc' }, include: { purchaseOrders: { select: { id: true, status: true } } } }),
        canFinance ? tx.cashVoucher.findMany({ where: { projectId: id }, orderBy: { voucherDate: 'desc' } }) : Promise.resolve([]),
      ]);
      const lines = new Map<string, { productId: string; name: string; quantity: number; requests: number }>();
      for (const request of requests) {
        if (!['SUBMITTED', 'APPROVED'].includes(request.status) || !Array.isArray(request.items)) continue;
        for (const item of request.items) {
          const parsed = PurchaseLineItemSchema.safeParse(item);
          if (!parsed.success) continue;
          const line = parsed.data;
          const existing = lines.get(line.productId) ?? { productId: line.productId, name: line.name, quantity: 0, requests: 0 };
          existing.quantity += line.quantity; existing.requests += 1;
          lines.set(line.productId, existing);
        }
      }
      const posted = vouchers.filter(v => v.status === 'POSTED');
      const receipts = posted.filter(v => v.type === 'RECEIPT').reduce((sum,v) => sum + Number(v.amountVnd), 0);
      const expenses = posted.filter(v => v.type === 'PAYMENT').reduce((sum,v) => sum + Number(v.amountVnd), 0);
      const { budgetVnd, ...safeProject } = project;
      return {
        generatedAt: new Date().toISOString(), project: safeProject, canManage, tasks,
        materials: requests.map(r => ({ ...r, estimatedVnd: Number(r.estimatedVnd) })),
        consolidatedMaterials: [...lines.values()],
        finance: canFinance ? { budgetVnd, receipts, expenses, netCash: receipts - expenses, remaining: budgetVnd - expenses,
          vouchers: vouchers.map(v => ({ id: v.id, code: v.code, status: v.status, type: v.type, amountVnd: Number(v.amountVnd), description: v.description, taskId: v.taskId, date: v.voucherDate })) } : null,
      };
    });
  }

  async workload(viewer: ScopeViewer, from = day(), to = day(6)) {
    assertIsoDate(from); assertIsoDate(to);
    if (from > to || Date.parse(to) - Date.parse(from) > 31 * 86400000) {
      throw taskError('INVALID_INPUT', 'Chọn khoảng thời gian tối đa 31 ngày', HttpStatus.BAD_REQUEST);
    }
    return this.prisma.runAsUser(viewer, async tx => {
      const [users, tasks, leaves] = await Promise.all([
        tx.user.findMany({ where: viewer.role === 'DIRECTOR' ? {} : viewer.role === 'MANAGER' ? { OR: [{ id: viewer.id }, { departmentId: { in: viewer.managedDepartmentIds } }] } : { id: viewer.id }, select: { id: true, name: true, status: true }, orderBy: { name: 'asc' } }),
        tx.task.findMany({ where: { status: { not: 'Hoàn thành' } }, select: { id: true, title: true, status: true, assigneeId: true, assigneeName: true, startDate: true, dueDate: true, estimatedHours: true, version: true } }),
        tx.leaveRequest.findMany({ where: { status: 'APPROVED', fromDate: { lte: to }, toDate: { gte: from } }, select: { userId: true, fromDate: true, toDate: true } }),
      ]);
      return { from, to, dailyCapacity: 8, generatedAt: new Date().toISOString(), people: calculateWorkload(users, tasks, leaves, from, to), tasks };
    });
  }
}
