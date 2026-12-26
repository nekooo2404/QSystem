import { Body, Controller, Get, Inject, Optional, Post } from '@nestjs/common';
import { CurrentUser, Public, type RequestViewer, SsoEntitlementService } from '../iam';

export interface RegistryModuleItem {
  id: 'qtask' | 'qhrm' | 'qcrm' | 'qsocial' | 'qflow' | 'qsupply' | 'qasset' | 'qfinance';
  name: string;
  description: string;
  routes: { label: string; href: string }[];
  enabled: boolean;
}

const ALL_MODULES: RegistryModuleItem[] = [
  {
    id: 'qtask',
    name: 'QTask',
    description: 'Quản lý công việc và dự án',
    routes: [
      { label: 'Tất cả công việc', href: '/' },
      { label: 'Công việc của tôi', href: '/tasks' },
      { label: 'Dự án', href: '/projects' },
      { label: 'Tài liệu', href: '/files' },
    ],
    enabled: true,
  },
  {
    id: 'qhrm',
    name: 'QHRM',
    description: 'Nhân sự và cơ cấu tổ chức',
    routes: [{ label: 'Danh bạ nhân sự', href: '/org' }],
    enabled: true,
  },
  {
    id: 'qcrm',
    name: 'QCRM',
    description: 'Khách hàng và hợp đồng',
    routes: [{ label: 'Khách hàng', href: '/crm' }],
    enabled: true,
  },
  {
    id: 'qsocial',
    name: 'QSocial',
    description: 'Bảng tin nội bộ',
    routes: [{ label: 'Bảng tin', href: '/social' }],
    enabled: true,
  },
  {
    id: 'qflow',
    name: 'QFlow',
    description: 'Quy trình phê duyệt động',
    routes: [{ label: 'Quy trình', href: '/workflows' }],
    enabled: true,
  },
  {
    id: 'qsupply',
    name: 'QSupply',
    description: 'Kho và mua hàng',
    routes: [{ label: 'Kho hàng', href: '/supply' }],
    enabled: true,
  },
  {
    id: 'qasset',
    name: 'QAsset',
    description: 'Quản lý tài sản',
    routes: [{ label: 'Tài sản', href: '/assets' }],
    enabled: true,
  },
  {
    id: 'qfinance',
    name: 'QFinance',
    description: 'Tài chính nội bộ',
    routes: [{ label: 'Tài chính', href: '/finance' }],
    enabled: true,
  },
];

@Controller('registry')
export class RegistryController {
  constructor(
    @Optional() @Inject(SsoEntitlementService) private readonly entitlements?: SsoEntitlementService,
  ) {}

  @Public()
  @Get()
  list(): RegistryModuleItem[] {
    const allowed = this.entitlements?.getEffectiveEnabledModules();
    if (!allowed) {
      return ALL_MODULES.slice(0, 4);
    }
    return ALL_MODULES.filter((mod) => allowed.has(mod.id));
  }

  @Public()
  @Get('entitlements')
  entitlementsSummary() {
    const snap = this.entitlements?.getSnapshot();
    if (!snap) {
      return {
        enforced: false,
        governanceMode: 'UNCONFIGURED',
        enabledModules: this.list().map((m) => m.id),
        enabledFeatures: [],
        commercial: null,
        appAdmins: [],
      };
    }
    return {
      enforced: snap.governanceMode !== 'NO_APPS' || snap.enabledModules.length > 0,
      tenantSlug: snap.tenantSlug,
      productCode: snap.productCode,
      governanceMode: snap.governanceMode,
      activeProductCount: snap.activeProductCount,
      productEnabled: snap.productEnabled,
      enabledModules: snap.enabledModules,
      enabledFeatures: snap.enabledFeatures,
      commercial: snap.commercial,
      companyOwner: snap.companyOwner,
      appAdmins: snap.effectiveAppAdmins,
      generatedAt: snap.generatedAt,
    };
  }

  @Get('my-entitlements')
  myEntitlements(@CurrentUser() viewer: RequestViewer) {
    const base = this.entitlementsSummary();
    const matched = this.entitlements?.findViewerEntitlement(viewer) ?? null;
    const tenantModules = base.enabledModules ?? [];
    const effectiveModules = matched
      ? matched.appAdmin
        ? tenantModules
        : matched.effectiveModules
      : tenantModules;

    return {
      ...base,
      viewer: matched
        ? {
            email: matched.email,
            fullName: matched.fullName,
            companyOwner: matched.companyOwner,
            appAdmin: matched.appAdmin,
            appRole: matched.appRole,
            effectiveModules,
            effectiveFeatures: matched.appAdmin ? (base.enabledFeatures ?? []) : matched.effectiveFeatures,
          }
        : {
            email: (viewer as unknown as { email?: string })?.email ?? null,
            companyOwner: false,
            appAdmin: (viewer as unknown as { role?: string })?.role === 'DIRECTOR',
            appRole: (viewer as unknown as { role?: string })?.role ?? 'EMPLOYEE',
            effectiveModules: tenantModules,
            effectiveFeatures: base.enabledFeatures ?? [],
          },
    };
  }

  @Post('access-requests')
  async submitAccessRequest(
    @CurrentUser() viewer: RequestViewer,
    @Body() body: { moduleCode?: string; featureCode?: string; reason?: string },
  ) {
    if (!this.entitlements) {
      return { ok: false, message: 'Entitlement service unavailable' };
    }
    return this.entitlements.submitAccessRequest(viewer, {
      moduleCode: body?.moduleCode,
      featureCode: body?.featureCode,
      reason: body?.reason,
    });
  }
}
