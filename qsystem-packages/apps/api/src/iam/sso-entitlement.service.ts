import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import { PrismaService } from '../prisma/prisma.service';
import type { RequestViewer } from './iam.service';
import { getSsoTenantSlug } from './sso-oidc';

export type GovernanceMode = 'NO_APPS' | 'SINGLE_APP_OWNER' | 'MULTI_APP_DELEGATED';
export type CommercialStatus = 'ACTIVE' | 'GRACE_PERIOD' | 'READ_ONLY';

export interface CommercialProfileSummary {
  commercialStatus: CommercialStatus;
  seatLimit: number | null;
  activeSeats: number;
  seatWarning: boolean;
  expiresAt: string | null;
  gracePeriodDays: number;
  graceEndsAt: string | null;
  allowedEmailDomains: string[];
  logoUrl: string | null;
  primaryColor: string | null;
}

export interface SiloUserEntitlement {
  issuer: string;
  subject: string;
  employeeCode: string;
  email: string;
  fullName: string;
  status: string;
  companyOwner: boolean;
  appAdmin: boolean;
  appRole: string;
  effectiveModules: string[];
  effectiveFeatures: string[];
}

export interface SiloEntitlementSnapshot {
  tenantId: string;
  tenantSlug: string;
  productCode: string;
  governanceMode: GovernanceMode;
  activeProductCount: number;
  productEnabled: boolean;
  enabledModules: string[];
  enabledFeatures: string[];
  commercial: CommercialProfileSummary | null;
  companyOwner: { email?: string; fullName?: string; subject?: string } | null;
  effectiveAppAdmins: Array<{
    identityId?: string | null;
    employeeCode?: string | null;
    email: string;
    fullName: string;
    autoInherited: boolean;
    implicitSingleAppOwner: boolean;
  }>;
  users: SiloUserEntitlement[];
  generatedAt?: string;
}

export interface SubmitAccessRequestInput {
  moduleCode?: string;
  featureCode?: string;
  reason?: string;
}

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const READ_ONLY_EXEMPT_PATTERNS: RegExp[] = [
  /^\/(?:api\/v1\/)?auth(?:\/|$)/i,
  /^\/(?:api\/v1\/)?sso(?:\/|$)/i,
  /^\/(?:api\/v1\/)?registry\/access-requests(?:\/|$)/i,
  /^\/(?:api\/v1\/)?hrm\/sso(?:\/|$)/i,
];

const ROUTE_ENTITLEMENT_RULES: Array<{
  pattern: RegExp;
  moduleCode: string;
  featureCode: string;
}> = [
  { pattern: /^\/(?:api\/v1\/)?hrm\/payroll(?:\/|$)/i, moduleCode: 'qhrm', featureCode: 'qhrm.payroll' },
  { pattern: /^\/(?:api\/v1\/)?hrm\/attendance(?:\/|$)/i, moduleCode: 'qhrm', featureCode: 'qhrm.attendance' },
  { pattern: /^\/(?:api\/v1\/)?hrm\/leave(?:\/|$)/i, moduleCode: 'qhrm', featureCode: 'qhrm.leave' },
  { pattern: /^\/(?:api\/v1\/)?hrm\/contracts(?:\/|$)/i, moduleCode: 'qhrm', featureCode: 'qhrm.contracts' },
  { pattern: /^\/(?:api\/v1\/)?hrm\/recruitment(?:\/|$)/i, moduleCode: 'qhrm', featureCode: 'qhrm.recruitment' },
  { pattern: /^\/(?:api\/v1\/)?hrm\/performance(?:\/|$)/i, moduleCode: 'qhrm', featureCode: 'qhrm.performance' },
  { pattern: /^\/(?:api\/v1\/)?(?:hrm|org|organization)(?:\/|$)/i, moduleCode: 'qhrm', featureCode: 'qhrm.directory' },
  { pattern: /^\/(?:api\/v1\/)?tasks(?:\/|$)/i, moduleCode: 'qtask', featureCode: 'qtask.tasks' },
  { pattern: /^\/(?:api\/v1\/)?projects(?:\/|$)/i, moduleCode: 'qtask', featureCode: 'qtask.projects' },
  { pattern: /^\/(?:api\/v1\/)?calendar(?:\/|$)/i, moduleCode: 'qtask', featureCode: 'qtask.calendar' },
  { pattern: /^\/(?:api\/v1\/)?files(?:\/|$)/i, moduleCode: 'qtask', featureCode: 'qtask.files' },
  { pattern: /^\/(?:api\/v1\/)?crm\/contacts(?:\/|$)/i, moduleCode: 'qcrm', featureCode: 'qcrm.contacts' },
  { pattern: /^\/(?:api\/v1\/)?crm\/deals(?:\/|$)/i, moduleCode: 'qcrm', featureCode: 'qcrm.deals' },
  { pattern: /^\/(?:api\/v1\/)?crm(?:\/|$)/i, moduleCode: 'qcrm', featureCode: 'qcrm.pipeline' },
  { pattern: /^\/(?:api\/v1\/)?social\/groups(?:\/|$)/i, moduleCode: 'qsocial', featureCode: 'qsocial.groups' },
  { pattern: /^\/(?:api\/v1\/)?social\/chat(?:\/|$)/i, moduleCode: 'qsocial', featureCode: 'qsocial.chat' },
  { pattern: /^\/(?:api\/v1\/)?social(?:\/|$)/i, moduleCode: 'qsocial', featureCode: 'qsocial.feed' },
  { pattern: /^\/(?:api\/v1\/)?(?:workflows|flows)(?:\/|$)/i, moduleCode: 'qflow', featureCode: 'qflow.requests' },
  { pattern: /^\/(?:api\/v1\/)?supply(?:\/|$)/i, moduleCode: 'qsupply', featureCode: 'qsupply.inventory' },
  { pattern: /^\/(?:api\/v1\/)?assets?(?:\/|$)/i, moduleCode: 'qasset', featureCode: 'qasset.registry' },
  { pattern: /^\/(?:api\/v1\/)?finance(?:\/|$)/i, moduleCode: 'qfinance', featureCode: 'qfinance.expenses' },
];

function readSecret(directKey: string, fileKey: string): string | null {
  const direct = process.env[directKey]?.trim();
  if (direct) return direct;
  const path = process.env[fileKey]?.trim();
  if (path && fs.existsSync(path)) {
    const val = fs.readFileSync(path, 'utf8').trim();
    if (val) return val;
  }
  return null;
}

function parseCommercialProfile(raw: unknown): CommercialProfileSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawStatus = String(obj.commercialStatus ?? 'ACTIVE').toUpperCase();
  const commercialStatus: CommercialStatus =
    rawStatus === 'READ_ONLY' || rawStatus === 'GRACE_PERIOD' ? rawStatus : 'ACTIVE';
  return {
    commercialStatus,
    seatLimit: typeof obj.seatLimit === 'number' ? obj.seatLimit : null,
    activeSeats: Number(obj.activeSeats ?? 0),
    seatWarning: Boolean(obj.seatWarning),
    expiresAt: typeof obj.expiresAt === 'string' ? obj.expiresAt : null,
    gracePeriodDays: Number(obj.gracePeriodDays ?? 7),
    graceEndsAt: typeof obj.graceEndsAt === 'string' ? obj.graceEndsAt : null,
    allowedEmailDomains: Array.isArray(obj.allowedEmailDomains)
      ? obj.allowedEmailDomains.map(String)
      : [],
    logoUrl: typeof obj.logoUrl === 'string' && obj.logoUrl.trim() ? obj.logoUrl.trim() : null,
    primaryColor:
      typeof obj.primaryColor === 'string' && obj.primaryColor.trim() ? obj.primaryColor.trim() : null,
  };
}

@Injectable()
export class SsoEntitlementService implements OnModuleInit, OnModuleDestroy {
  private snapshot: SiloEntitlementSnapshot | null = null;
  private userByLocalId = new Map<string, SiloUserEntitlement>();
  private refreshTimer: ReturnType<typeof setInterval> | null = null;
  private cachedToken: string | null = null;
  private tokenExpiresAtMs = 0;

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  getProductCode(): string {
    return (process.env.SSO_PRODUCT_CODE || 'qsystem').trim().toLowerCase();
  }

  async onModuleInit(): Promise<void> {
    if (!this.isPullConfigured()) return;
    void this.refreshFromSso().catch((err: unknown) => {
      console.warn(
        '[SsoEntitlementService] Initial snapshot pull deferred:',
        err instanceof Error ? err.message : String(err),
      );
    });
    this.refreshTimer = setInterval(() => {
      void this.refreshFromSso().catch(() => {});
    }, 60_000);
    this.refreshTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  getSnapshot(): SiloEntitlementSnapshot | null {
    return this.snapshot;
  }

  /**
   * Returns active enabled module codes for this enterprise Silo.
   * Uses live SSO entitlement ceiling once configured; falls back to ENABLED_MODULES env if tenant has no entitlements configured yet.
   */
  getEffectiveEnabledModules(): Set<string> | null {
    if (this.snapshot && (this.snapshot.governanceMode !== 'NO_APPS' || this.snapshot.enabledModules.length > 0)) {
      if (!this.snapshot.productEnabled) {
        return new Set<string>();
      }
      return new Set(this.snapshot.enabledModules.map((m) => m.toLowerCase()));
    }
    const raw = process.env.ENABLED_MODULES?.trim();
    if (!raw) return null;
    return new Set(raw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
  }

  findViewerEntitlement(viewer: RequestViewer | undefined): SiloUserEntitlement | null {
    if (!this.snapshot || !viewer) return null;
    const viewerObj = viewer as unknown as { id?: string; sub?: string; email?: string };
    const viewerId = (viewerObj.id || viewerObj.sub || '').trim();
    const viewerEmail = (viewerObj.email || '').trim().toLowerCase();
    const matched =
      (viewerId ? this.userByLocalId.get(viewerId) : undefined) ??
      (viewerEmail
        ? this.snapshot.users.find((u) => u.email.trim().toLowerCase() === viewerEmail)
        : undefined);
    return matched ?? null;
  }

  async applySnapshot(raw: Record<string, unknown>): Promise<boolean> {
    const productCode = typeof raw.productCode === 'string' ? raw.productCode.trim().toLowerCase() : '';
    if (productCode && productCode !== this.getProductCode()) {
      return false;
    }
    const tenantSlug = typeof raw.tenantSlug === 'string' ? raw.tenantSlug.trim() : getSsoTenantSlug();
    if (tenantSlug && tenantSlug !== getSsoTenantSlug()) {
      return false;
    }

    const snap: SiloEntitlementSnapshot = {
      tenantId: String(raw.tenantId ?? ''),
      tenantSlug,
      productCode: productCode || this.getProductCode(),
      governanceMode: (raw.governanceMode as GovernanceMode) || 'NO_APPS',
      activeProductCount: Number(raw.activeProductCount ?? 0),
      productEnabled: Boolean(raw.productEnabled),
      enabledModules: Array.isArray(raw.enabledModules) ? raw.enabledModules.map(String) : [],
      enabledFeatures: Array.isArray(raw.enabledFeatures) ? raw.enabledFeatures.map(String) : [],
      commercial: parseCommercialProfile(raw.commercial),
      companyOwner: (raw.companyOwner as SiloEntitlementSnapshot['companyOwner']) ?? null,
      effectiveAppAdmins: Array.isArray(raw.effectiveAppAdmins)
        ? (raw.effectiveAppAdmins as SiloEntitlementSnapshot['effectiveAppAdmins'])
        : [],
      users: Array.isArray(raw.users) ? (raw.users as SiloUserEntitlement[]) : [],
      generatedAt: typeof raw.generatedAt === 'string' ? raw.generatedAt : new Date().toISOString(),
    };

    this.snapshot = snap;

    // Sync Core HRM employees & App Admin (DIRECTOR) roles into local Silo Postgres
    if (snap.productEnabled && snap.users.length > 0) {
      for (const u of snap.users) {
        if (!u.issuer || !u.subject || !u.email) continue;
        const targetRole = u.appAdmin ? 'DIRECTOR' : (u.appRole || 'EMPLOYEE');
        try {
          const rows = await this.prisma.$queryRaw<Array<{ sso_entitlement_sync_user: string | null }>>`
            SELECT sso_entitlement_sync_user(
              ${u.issuer},
              ${u.subject},
              ${u.employeeCode || ''},
              ${u.email},
              ${u.fullName || u.email},
              ${u.status || 'ACTIVE'},
              ${targetRole},
              ${tenantSlug}
            )
          `;
          const localId = rows?.[0]?.sso_entitlement_sync_user;
          if (localId) {
            this.userByLocalId.set(localId, u);
          }
        } catch (err: unknown) {
          console.warn(
            `[SsoEntitlementService] Failed syncing user ${u.email} into local DB:`,
            err instanceof Error ? err.message : String(err),
          );
        }
      }
    }
    return true;
  }

  assertRequestAllowed(requestPath: string, viewer: RequestViewer | undefined, method = 'GET'): void {
    // Layer 0: Commercial Read-Only Guardrail (post-grace-period expiry)
    if (
      this.snapshot?.commercial?.commercialStatus === 'READ_ONLY' &&
      WRITE_METHODS.has(method.toUpperCase()) &&
      !READ_ONLY_EXEMPT_PATTERNS.some((p) => p.test(requestPath))
    ) {
      throw new HttpException(
        {
          code: 'SUBSCRIPTION_READ_ONLY',
          message:
            'Gói dịch vụ của doanh nghiệp đã quá thời hạn gia hạn và đang ở chế độ Chỉ đọc (Read-Only). Vui lòng liên hệ quản trị viên để gia hạn.',
          graceEndsAt: this.snapshot.commercial.graceEndsAt,
          expiresAt: this.snapshot.commercial.expiresAt,
        },
        HttpStatus.FORBIDDEN,
      );
    }

    // Only enforce entitlements once SSO has active entitlements configured for this tenant
    if (!this.snapshot) return;
    if (this.snapshot.governanceMode === 'NO_APPS' && this.snapshot.enabledModules.length === 0) {
      return;
    }

    const rule = ROUTE_ENTITLEMENT_RULES.find((r) => r.pattern.test(requestPath));
    if (!rule) return;

    // Layer 1: Tenant Entitlement Ceiling (Global Admin decision)
    if (!this.snapshot.productEnabled) {
      throw new HttpException(
        {
          code: 'PRODUCT_NOT_ENTITLED',
          message: `Enterprise '${this.snapshot.tenantSlug}' does not have access to ${this.snapshot.productCode}`,
        },
        HttpStatus.FORBIDDEN,
      );
    }

    const enabledMods = new Set(this.snapshot.enabledModules.map((m) => m.toLowerCase()));
    if (!enabledMods.has(rule.moduleCode)) {
      throw new HttpException(
        {
          code: 'MODULE_NOT_ENTITLED',
          message: `Module '${rule.moduleCode}' is not enabled for enterprise '${this.snapshot.tenantSlug}'`,
          moduleCode: rule.moduleCode,
          featureCode: rule.featureCode,
        },
        HttpStatus.FORBIDDEN,
      );
    }

    const enabledFeats = new Set(this.snapshot.enabledFeatures.map((f) => f.toLowerCase()));
    if (enabledFeats.size > 0 && !enabledFeats.has(rule.featureCode)) {
      throw new HttpException(
        {
          code: 'FEATURE_NOT_ENTITLED',
          message: `Feature '${rule.featureCode}' is not enabled for enterprise '${this.snapshot.tenantSlug}'`,
          moduleCode: rule.moduleCode,
          featureCode: rule.featureCode,
        },
        HttpStatus.FORBIDDEN,
      );
    }

    // Layer 2: User Effective Grant inside Tenant Ceiling (Company Owner decision)
    const matchedUser = this.findViewerEntitlement(viewer);
    if (!matchedUser) return;
    if (matchedUser.appAdmin) {
      return; // App Admins & Single-App Company Owners have full access up to the Tenant Ceiling
    }

    const userMods = new Set(matchedUser.effectiveModules.map((m) => m.toLowerCase()));
    const userFeats = new Set(matchedUser.effectiveFeatures.map((f) => f.toLowerCase()));
    if (!userMods.has(rule.moduleCode) || (userFeats.size > 0 && !userFeats.has(rule.featureCode))) {
      throw new HttpException(
        {
          code: 'USER_FEATURE_NOT_GRANTED',
          message: `User '${matchedUser.email}' is not granted '${rule.featureCode}'`,
          moduleCode: rule.moduleCode,
          featureCode: rule.featureCode,
        },
        HttpStatus.FORBIDDEN,
      );
    }
  }

  async submitAccessRequest(
    viewer: RequestViewer | undefined,
    input: SubmitAccessRequestInput,
  ): Promise<Record<string, unknown>> {
    if (!this.isPullConfigured()) {
      throw new HttpException(
        {
          code: 'SSO_NOT_CONFIGURED',
          message: 'Silo chưa cấu hình kết nối gửi yêu cầu mở quyền về SSO.',
        },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const viewerObj = (viewer ?? {}) as unknown as {
      id?: string;
      email?: string;
      name?: string;
      fullName?: string;
    };
    const matchedUser = this.findViewerEntitlement(viewer);
    let requesterEmail = (viewerObj.email || matchedUser?.email || '').trim().toLowerCase();
    let requesterName = (viewerObj.name || viewerObj.fullName || matchedUser?.fullName || '').trim();

    if (!requesterEmail && viewerObj.id) {
      const dbUser = await this.prisma.user.findUnique({
        where: { id: viewerObj.id },
        select: { email: true, name: true },
      });
      if (dbUser?.email) {
        requesterEmail = dbUser.email.trim().toLowerCase();
        requesterName = requesterName || dbUser.name || requesterEmail;
      }
    }

    if (!requesterEmail) {
      throw new HttpException(
        {
          code: 'REQUESTER_EMAIL_REQUIRED',
          message: 'Không xác định được email người gửi yêu cầu.',
        },
        HttpStatus.BAD_REQUEST,
      );
    }

    const baseUrl = (process.env.SSO_MANAGEMENT_API_URL || '').replace(/\/+$/, '');
    const hmacSecret = readSecret('SSO_HRM_HMAC_SECRET', 'SSO_HRM_HMAC_SECRET_FILE');
    if (!baseUrl || !hmacSecret) {
      throw new HttpException(
        { code: 'SSO_NOT_CONFIGURED', message: 'Thiếu cấu hình HMAC hoặc SSO URL.' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const tenantSlug = getSsoTenantSlug();
    const productCode = this.getProductCode();
    const payload = {
      tenantSlug,
      requesterEmail,
      requesterName: requesterName || requesterEmail,
      productCode,
      moduleCode: input.moduleCode?.trim() || null,
      featureCode: input.featureCode?.trim() || null,
      reason: input.reason?.trim() || null,
    };

    const body = JSON.stringify(payload);
    const sig = crypto.createHmac('sha256', hmacSecret).update(body, 'utf8').digest('hex');
    const idem = `acc-req-${tenantSlug}-${productCode}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

    const doFetch = async () => {
      const token = await this.getAccessToken();
      return fetch(`${baseUrl}/api/v1/hrm/entitlements/access-requests`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'Idempotency-Key': idem.slice(0, 128),
          'X-HRM-Signature': `sha256=${sig}`,
        },
        body,
      });
    };

    let resp = await doFetch();
    if (resp.status === 401) {
      this.cachedToken = null;
      this.tokenExpiresAtMs = 0;
      resp = await doFetch();
    }
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new HttpException(
        {
          code: 'SSO_ACCESS_REQUEST_FAILED',
          message: `Không gửi được yêu cầu mở quyền về SSO (HTTP ${resp.status}).`,
          detail: errText.slice(0, 300),
        },
        resp.status >= 400 && resp.status < 500 ? resp.status : HttpStatus.BAD_GATEWAY,
      );
    }

    return (await resp.json()) as Record<string, unknown>;
  }

  async refreshFromSso(): Promise<SiloEntitlementSnapshot | null> {
    if (!this.isPullConfigured()) return null;
    const baseUrl = (process.env.SSO_MANAGEMENT_API_URL || '').replace(/\/+$/, '');
    const hmacSecret = readSecret('SSO_HRM_HMAC_SECRET', 'SSO_HRM_HMAC_SECRET_FILE');
    if (!baseUrl || !hmacSecret) return null;

    const tenantSlug = getSsoTenantSlug();
    const productCode = this.getProductCode();
    const body = JSON.stringify({ tenantSlug, productCode });
    const sig = crypto.createHmac('sha256', hmacSecret).update(body, 'utf8').digest('hex');
    const idem = `ent-snap-${tenantSlug}-${productCode}-${Date.now()}`;

    const doFetch = async () => {
      const token = await this.getAccessToken();
      return fetch(`${baseUrl}/api/v1/hrm/entitlements/snapshot`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'Idempotency-Key': idem.slice(0, 128),
          'X-HRM-Signature': `sha256=${sig}`,
        },
        body,
      });
    };

    let resp = await doFetch();
    if (resp.status === 401) {
      this.cachedToken = null;
      this.tokenExpiresAtMs = 0;
      resp = await doFetch();
    }
    if (!resp.ok) {
      throw new Error(`Entitlement snapshot pull failed: HTTP ${resp.status}`);
    }
    const json = (await resp.json()) as Record<string, unknown>;
    await this.applySnapshot(json);
    return this.snapshot;
  }

  private isPullConfigured(): boolean {
    return Boolean(
      process.env.SSO_MANAGEMENT_API_URL?.trim() &&
        process.env.SSO_HRM_TOKEN_URL?.trim() &&
        readSecret('SSO_HRM_CLIENT_SECRET', 'SSO_HRM_CLIENT_SECRET_FILE') &&
        readSecret('SSO_HRM_HMAC_SECRET', 'SSO_HRM_HMAC_SECRET_FILE'),
    );
  }

  private async getAccessToken(): Promise<string> {
    const now = Date.now();
    if (this.cachedToken && now < this.tokenExpiresAtMs) {
      return this.cachedToken;
    }
    const tokenUrl = process.env.SSO_HRM_TOKEN_URL?.trim();
    const clientId = (process.env.SSO_HRM_CLIENT_ID || 'hrm-sync-client').trim();
    const clientSecret = readSecret('SSO_HRM_CLIENT_SECRET', 'SSO_HRM_CLIENT_SECRET_FILE');
    if (!tokenUrl || !clientSecret) {
      throw new Error('SSO OAuth2 credentials not configured');
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/x-www-form-urlencoded',
    };
    const tokenHost = process.env.SSO_HRM_TOKEN_HOST?.trim();
    if (tokenHost) {
      headers['X-Forwarded-Proto'] = 'https';
      headers['X-Forwarded-Host'] = tokenHost;
    }
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
      scope: 'hrm:sync',
    });
    const resp = await fetch(tokenUrl, { method: 'POST', headers, body: body.toString() });
    if (!resp.ok) {
      throw new Error(`SSO token request failed (${resp.status})`);
    }
    const json = (await resp.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) {
      throw new Error('SSO token response missing access_token');
    }
    const ttlMs = Math.max(5_000, ((json.expires_in ?? 60) - 20) * 1000);
    this.cachedToken = json.access_token;
    this.tokenExpiresAtMs = Date.now() + ttlMs;
    return this.cachedToken;
  }
}
