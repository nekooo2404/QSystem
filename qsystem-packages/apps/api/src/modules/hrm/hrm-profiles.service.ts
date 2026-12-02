import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { HrmContractStatus, HrmContractType, Role } from '@prisma/client';
import {
  CreateHrmContractSchema,
  CreateHrmDocumentSchema,
  UpdateHrmContractStatusSchema,
  UpdateHrmProfileSchema,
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

function ymd(d: Date | null | undefined): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

export interface HrmContractDto {
  id: string;
  userId: string;
  contractNo: string;
  type: HrmContractType;
  status: HrmContractStatus;
  startDate: string;
  endDate: string | null;
  baseSalaryVnd: number;
  allowanceVnd: number;
  workLocation: string | null;
  notes: string | null;
  createdAt: string;
}

export interface HrmDocumentDto {
  id: string;
  userId: string;
  title: string;
  category: string;
  fileUrl: string;
  fileName: string;
  mimeType: string | null;
  sizeBytes: number | null;
  createdAt: string;
}

export interface HrmEmployeeDetailDto {
  userId: string;
  email: string;
  name: string;
  role: Role;
  status: string;
  jobTitle: string | null;
  avatarUrl: string | null;
  birthDate: string | null;
  departmentId: string | null;
  departmentName: string | null;
  reportsToId: string | null;
  reportsToName: string | null;
  profile: {
    employeeCode: string | null;
    phone: string | null;
    nationalId: string | null;
    nationalIdIssuedAt: string | null;
    nationalIdIssuedPlace: string | null;
    taxCode: string | null;
    socialInsuranceNo: string | null;
    bankName: string | null;
    bankAccount: string | null;
    bankBranch: string | null;
    permanentAddress: string | null;
    currentAddress: string | null;
    emergencyContactName: string | null;
    emergencyContactPhone: string | null;
    hireDate: string | null;
    dependentsCount: number;
  };
  contracts: HrmContractDto[];
  documents: HrmDocumentDto[];
}

export interface HrmOrgChartNode {
  id: string;
  name: string;
  role: Role;
  jobTitle: string | null;
  avatarUrl: string | null;
  departmentId: string | null;
  departmentName: string | null;
  reportsToId: string | null;
}

export interface HrmOrgChartDepartment {
  id: string;
  name: string;
  parentId: string | null;
  managerId: string | null;
  managerName: string | null;
  members: HrmOrgChartNode[];
}

@Injectable()
export class HrmProfilesService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async assertCanReadEmployee(
    tx: Parameters<Parameters<PrismaService['withIdentity']>[1]>[0],
    viewer: ScopeViewer,
    targetUserId: string,
  ) {
    if (viewer.role === 'EMPLOYEE' && viewer.id !== targetUserId) {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Insufficient permissions to view this employee profile' },
        HttpStatus.FORBIDDEN,
      );
    }
    const target = await tx.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, departmentId: true, reportsToId: true },
    });
    if (!target) {
      throw new HttpException({ code: 'NOT_FOUND', message: 'Employee not found' }, HttpStatus.NOT_FOUND);
    }
    if (viewer.id === targetUserId || viewer.role === 'DIRECTOR' || viewer.role === 'HR') return target;
    if (viewer.role === 'MANAGER') {
      const sameManagedDept =
        Boolean(target.departmentId) && viewer.managedDepartmentIds.includes(target.departmentId!);
      if (sameManagedDept || target.reportsToId === viewer.id) return target;
    }
    throw new HttpException(
      { code: 'FORBIDDEN', message: 'Insufficient permissions to view this employee profile' },
      HttpStatus.FORBIDDEN,
    );
  }

  private async assertCanManageEmployee(
    tx: Parameters<Parameters<PrismaService['withIdentity']>[1]>[0],
    viewer: ScopeViewer,
    targetUserId: string,
  ) {
    if (viewer.role !== 'DIRECTOR' && viewer.role !== 'MANAGER' && viewer.role !== 'HR') {
      throw new HttpException(
        { code: 'FORBIDDEN', message: 'Only HR, managers or directors can manage HR records' },
        HttpStatus.FORBIDDEN,
      );
    }
    return this.assertCanReadEmployee(tx, viewer, targetUserId);
  }

  async getEmployeeDetail(viewer: ScopeViewer, userId: string): Promise<HrmEmployeeDetailDto> {
    const user = await this.prisma.withIdentity(viewer.id, async (tx) => {
      await this.assertCanReadEmployee(tx, viewer, userId);

      return tx.user.findUniqueOrThrow({
        where: { id: userId },
        include: {
          department: { select: { name: true } },
          reportsTo: { select: { name: true } },
          hrmProfile: true,
          hrmContracts: { orderBy: { startDate: 'desc' } },
          hrmDocuments: { orderBy: { createdAt: 'desc' } },
        },
      });
    });

    const p = user.hrmProfile;
    return {
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      status: user.status,
      jobTitle: user.jobTitle,
      avatarUrl: user.avatarUrl,
      birthDate: ymd(user.birthDate),
      departmentId: user.departmentId,
      departmentName: user.department?.name ?? null,
      reportsToId: user.reportsToId,
      reportsToName: user.reportsTo?.name ?? null,
      profile: {
        employeeCode: p?.employeeCode ?? null,
        phone: p?.phone ?? null,
        nationalId: p?.nationalId ?? null,
        nationalIdIssuedAt: ymd(p?.nationalIdIssuedAt),
        nationalIdIssuedPlace: p?.nationalIdIssuedPlace ?? null,
        taxCode: p?.taxCode ?? null,
        socialInsuranceNo: p?.socialInsuranceNo ?? null,
        bankName: p?.bankName ?? null,
        bankAccount: p?.bankAccount ?? null,
        bankBranch: p?.bankBranch ?? null,
        permanentAddress: p?.permanentAddress ?? null,
        currentAddress: p?.currentAddress ?? null,
        emergencyContactName: p?.emergencyContactName ?? null,
        emergencyContactPhone: p?.emergencyContactPhone ?? null,
        hireDate: ymd(p?.hireDate),
        dependentsCount: p?.dependentsCount ?? 0,
      },
      contracts: user.hrmContracts.map((c) => ({
        id: c.id,
        userId: c.userId,
        contractNo: c.contractNo,
        type: c.type,
        status: c.status,
        startDate: ymd(c.startDate)!,
        endDate: ymd(c.endDate),
        baseSalaryVnd: c.baseSalaryVnd,
        allowanceVnd: c.allowanceVnd,
        workLocation: c.workLocation,
        notes: c.notes,
        createdAt: c.createdAt.toISOString(),
      })),
      documents: user.hrmDocuments.map((d) => ({
        id: d.id,
        userId: d.userId,
        title: d.title,
        category: d.category,
        fileUrl: d.fileUrl,
        fileName: d.fileName,
        mimeType: d.mimeType,
        sizeBytes: d.sizeBytes,
        createdAt: d.createdAt.toISOString(),
      })),
    };
  }

  async updateEmployeeProfile(
    viewer: ScopeViewer,
    userId: string,
    raw: unknown,
  ): Promise<HrmEmployeeDetailDto> {
    const input = parseOrBadRequest(UpdateHrmProfileSchema, raw);

    // Non-Director users editing their own profile (Employee OR Manager) can only edit personal contact fields
    const isRestrictedSelfEdit = viewer.id === userId && viewer.role !== 'DIRECTOR';
    if (viewer.role === 'EMPLOYEE' && viewer.id !== userId) {
      throw new HttpException({ code: 'FORBIDDEN', message: 'Forbidden' }, HttpStatus.FORBIDDEN);
    }

    const toDate = (val: string | null | undefined) =>
      val === undefined ? undefined : val === null ? null : new Date(`${val}T00:00:00.000Z`);

    await this.prisma.withIdentity(viewer.id, async (tx) => {
      await this.assertCanReadEmployee(tx, viewer, userId);

      if (!isRestrictedSelfEdit && input.birthDate !== undefined) {
        await tx.user.update({
          where: { id: userId },
          data: { birthDate: toDate(input.birthDate) },
        });
      }

      const data = isRestrictedSelfEdit
        ? {
            ...(input.phone !== undefined ? { phone: input.phone } : {}),
            ...(input.currentAddress !== undefined ? { currentAddress: input.currentAddress } : {}),
            ...(input.emergencyContactName !== undefined
              ? { emergencyContactName: input.emergencyContactName }
              : {}),
            ...(input.emergencyContactPhone !== undefined
              ? { emergencyContactPhone: input.emergencyContactPhone }
              : {}),
          }
        : {
            ...(input.employeeCode !== undefined ? { employeeCode: input.employeeCode } : {}),
            ...(input.phone !== undefined ? { phone: input.phone } : {}),
            ...(input.nationalId !== undefined ? { nationalId: input.nationalId } : {}),
            ...(input.nationalIdIssuedAt !== undefined
              ? { nationalIdIssuedAt: toDate(input.nationalIdIssuedAt) }
              : {}),
            ...(input.nationalIdIssuedPlace !== undefined
              ? { nationalIdIssuedPlace: input.nationalIdIssuedPlace }
              : {}),
            ...(input.taxCode !== undefined ? { taxCode: input.taxCode } : {}),
            ...(input.socialInsuranceNo !== undefined
              ? { socialInsuranceNo: input.socialInsuranceNo }
              : {}),
            ...(input.bankName !== undefined ? { bankName: input.bankName } : {}),
            ...(input.bankAccount !== undefined ? { bankAccount: input.bankAccount } : {}),
            ...(input.bankBranch !== undefined ? { bankBranch: input.bankBranch } : {}),
            ...(input.permanentAddress !== undefined ? { permanentAddress: input.permanentAddress } : {}),
            ...(input.currentAddress !== undefined ? { currentAddress: input.currentAddress } : {}),
            ...(input.emergencyContactName !== undefined
              ? { emergencyContactName: input.emergencyContactName }
              : {}),
            ...(input.emergencyContactPhone !== undefined
              ? { emergencyContactPhone: input.emergencyContactPhone }
              : {}),
            ...(input.hireDate !== undefined ? { hireDate: toDate(input.hireDate) } : {}),
            ...(input.dependentsCount !== undefined ? { dependentsCount: input.dependentsCount } : {}),
          };

      await tx.hrmEmployeeProfile.upsert({
        where: { userId },
        create: { userId, ...data },
        update: data,
      });
    });

    await this.audit.writeAudit({
      actorId: viewer.id,
      action: 'HRM_PROFILE_UPDATE',
      entity: 'HrmEmployeeProfile',
      entityId: userId,
    });

    return this.getEmployeeDetail(viewer, userId);
  }

  async createContract(
    viewer: ScopeViewer,
    userId: string,
    raw: unknown,
  ): Promise<HrmContractDto> {
    const input = parseOrBadRequest(CreateHrmContractSchema, raw);

    const created = await this.prisma.withIdentity(viewer.id, async (tx) => {
      await this.assertCanManageEmployee(tx, viewer, userId);

      return tx.hrmContract.create({
        data: {
          userId,
          contractNo: input.contractNo,
          type: input.type,
          status: 'ACTIVE',
          startDate: new Date(`${input.startDate}T00:00:00.000Z`),
          endDate: input.endDate ? new Date(`${input.endDate}T00:00:00.000Z`) : null,
          baseSalaryVnd: input.baseSalaryVnd,
          allowanceVnd: input.allowanceVnd ?? 0,
          workLocation: input.workLocation ?? null,
          notes: input.notes ?? null,
          createdById: viewer.id,
        },
      });
    });

    await this.audit.writeAudit({
      actorId: viewer.id,
      action: 'HRM_CONTRACT_CREATE',
      entity: 'HrmContract',
      entityId: created.id,
      newData: { userId, contractNo: created.contractNo, type: created.type },
    });

    return {
      id: created.id,
      userId: created.userId,
      contractNo: created.contractNo,
      type: created.type,
      status: created.status,
      startDate: ymd(created.startDate)!,
      endDate: ymd(created.endDate),
      baseSalaryVnd: created.baseSalaryVnd,
      allowanceVnd: created.allowanceVnd,
      workLocation: created.workLocation,
      notes: created.notes,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async updateContractStatus(
    viewer: ScopeViewer,
    contractId: string,
    raw: unknown,
  ): Promise<HrmContractDto> {
    const input = parseOrBadRequest(UpdateHrmContractStatusSchema, raw);
    const { existing, updated } = await this.prisma.withIdentity(viewer.id, async (tx) => {
      const ex = await tx.hrmContract.findUnique({ where: { id: contractId } });
      if (!ex) {
        throw new HttpException({ code: 'NOT_FOUND', message: 'Contract not found' }, HttpStatus.NOT_FOUND);
      }
      await this.assertCanManageEmployee(tx, viewer, ex.userId);

      const upd = await tx.hrmContract.update({
        where: { id: contractId },
        data: { status: input.status },
      });
      return { existing: ex, updated: upd };
    });

    await this.audit.writeAudit({
      actorId: viewer.id,
      action: 'HRM_CONTRACT_STATUS',
      entity: 'HrmContract',
      entityId: contractId,
      oldData: { status: existing.status },
      newData: { status: updated.status },
    });

    return {
      id: updated.id,
      userId: updated.userId,
      contractNo: updated.contractNo,
      type: updated.type,
      status: updated.status,
      startDate: ymd(updated.startDate)!,
      endDate: ymd(updated.endDate),
      baseSalaryVnd: updated.baseSalaryVnd,
      allowanceVnd: updated.allowanceVnd,
      workLocation: updated.workLocation,
      notes: updated.notes,
      createdAt: updated.createdAt.toISOString(),
    };
  }

  async addDocument(
    viewer: ScopeViewer,
    userId: string,
    raw: unknown,
  ): Promise<HrmDocumentDto> {
    const input = parseOrBadRequest(CreateHrmDocumentSchema, raw);

    const created = await this.prisma.withIdentity(viewer.id, async (tx) => {
      await this.assertCanManageEmployee(tx, viewer, userId);

      return tx.hrmDocument.create({
        data: {
          userId,
          title: input.title,
          category: input.category,
          fileUrl: input.fileUrl,
          fileName: input.fileName,
          mimeType: input.mimeType ?? null,
          sizeBytes: input.sizeBytes ?? null,
          uploadedById: viewer.id,
        },
      });
    });

    return {
      id: created.id,
      userId: created.userId,
      title: created.title,
      category: created.category,
      fileUrl: created.fileUrl,
      fileName: created.fileName,
      mimeType: created.mimeType,
      sizeBytes: created.sizeBytes,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async deleteDocument(viewer: ScopeViewer, docId: string): Promise<{ deleted: true; id: string }> {
    await this.prisma.withIdentity(viewer.id, async (tx) => {
      const existing = await tx.hrmDocument.findUnique({ where: { id: docId } });
      if (!existing) {
        throw new HttpException({ code: 'NOT_FOUND', message: 'Document not found' }, HttpStatus.NOT_FOUND);
      }
      await this.assertCanManageEmployee(tx, viewer, existing.userId);
      await tx.hrmDocument.delete({ where: { id: docId } });
    });
    return { deleted: true, id: docId };
  }

  async getOrgChart(viewer?: ScopeViewer): Promise<{
    departments: HrmOrgChartDepartment[];
    unassigned: HrmOrgChartNode[];
  }> {
    const run = async (db: Pick<PrismaService, 'department' | 'user'>) =>
      Promise.all([
        db.department.findMany({
          orderBy: { name: 'asc' },
          include: { manager: { select: { name: true } } },
        }),
        db.user.findMany({
          where: { status: 'ACTIVE' },
          orderBy: [{ role: 'asc' }, { name: 'asc' }],
          select: {
            id: true,
            name: true,
            role: true,
            jobTitle: true,
            avatarUrl: true,
            departmentId: true,
            reportsToId: true,
            department: { select: { name: true } },
          },
        }),
      ]);
    const [departments, users] = viewer
      ? await this.prisma.withIdentity(viewer.id, (tx) => run(tx))
      : await run(this.prisma);

    const nodes: HrmOrgChartNode[] = users.map((u) => ({
      id: u.id,
      name: u.name,
      role: u.role,
      jobTitle: u.jobTitle,
      avatarUrl: u.avatarUrl,
      departmentId: u.departmentId,
      departmentName: u.department?.name ?? null,
      reportsToId: u.reportsToId,
    }));

    const byDept = new Map<string, HrmOrgChartNode[]>();
    const unassigned: HrmOrgChartNode[] = [];
    for (const n of nodes) {
      if (!n.departmentId) {
        unassigned.push(n);
      } else {
        const list = byDept.get(n.departmentId) ?? [];
        list.push(n);
        byDept.set(n.departmentId, list);
      }
    }

    return {
      departments: departments.map((d) => ({
        id: d.id,
        name: d.name,
        parentId: d.parentId,
        managerId: d.managerId,
        managerName: d.manager?.name ?? null,
        members: byDept.get(d.id) ?? [],
      })),
      unassigned,
    };
  }
}
