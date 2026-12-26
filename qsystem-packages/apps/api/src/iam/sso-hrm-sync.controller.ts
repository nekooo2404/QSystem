import {
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Optional,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request as ExpressRequest } from 'express';
import { Public } from './jwt-auth.guard';
import { SsoEntitlementService } from './sso-entitlement.service';
import { SsoHrmSyncService } from './sso-hrm-sync.service';
import { getSsoTenantSlug } from './sso-oidc';

const EMPLOYEES_PATH = '/api/v1/internal/sso/hrm-employees';
const IDENTITY_LINKS_PATH = '/api/v1/internal/sso/identity-links';
const ENTITLEMENTS_PUSH_PATH = '/api/v1/internal/sso/entitlements-push';

function readHeader(req: ExpressRequest, name: string): string | undefined {
  const raw = req.headers[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0];
  return typeof raw === 'string' ? raw : undefined;
}

@Controller('api/v1/internal/sso')
export class SsoHrmSyncController {
  constructor(
    @Inject(SsoHrmSyncService) private readonly hrmSync: SsoHrmSyncService,
    @Optional() @Inject(SsoEntitlementService) private readonly entitlements?: SsoEntitlementService,
  ) {}

  @Public()
  @Get('hrm-employees')
  async listAuthoritativeEmployees(
    @Req() req: ExpressRequest,
    @Query('tenantSlug') tenantSlug?: string,
  ) {
    const timestamp = readHeader(req, 'x-hrm-timestamp');
    const signature = readHeader(req, 'x-hrm-signature');
    const canonical = `${timestamp ?? ''}\nGET\n${EMPLOYEES_PATH}`;

    if (!this.hrmSync.verifyIncomingHmac(canonical, timestamp, signature)) {
      throw new HttpException(
        { code: 'INVALID_HRM_SIGNATURE', message: 'Invalid or expired HRM sync signature' },
        HttpStatus.UNAUTHORIZED,
      );
    }

    const effectiveSlug = (tenantSlug || getSsoTenantSlug()).trim() || 'cty-b';
    const employees = await this.hrmSync.listAuthoritativeEmployees(effectiveSlug);
    return {
      tenantSlug: effectiveSlug,
      count: employees.length,
      employees,
    };
  }

  @Public()
  @Post('identity-links')
  @HttpCode(HttpStatus.OK)
  async recordIdentityLink(@Req() req: ExpressRequest) {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
    const employeeCode = typeof body.employeeCode === 'string' ? body.employeeCode.trim() : null;
    const issuer = typeof body.issuer === 'string' ? body.issuer.trim() : '';
    const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
    const tenantSlug =
      typeof body.tenantSlug === 'string' && body.tenantSlug.trim()
        ? body.tenantSlug.trim()
        : getSsoTenantSlug();
    const sourceVersion =
      typeof body.sourceVersion === 'number' && Number.isFinite(body.sourceVersion)
        ? body.sourceVersion
        : 1;

    const timestamp = readHeader(req, 'x-hrm-timestamp');
    const signature = readHeader(req, 'x-hrm-signature');
    const canonical = `${timestamp ?? ''}\nPOST\n${IDENTITY_LINKS_PATH}\n${userId}|${issuer}|${subject}|${tenantSlug}`;

    if (!this.hrmSync.verifyIncomingHmac(canonical, timestamp, signature)) {
      throw new HttpException(
        { code: 'INVALID_HRM_SIGNATURE', message: 'Invalid or expired HRM sync signature' },
        HttpStatus.UNAUTHORIZED,
      );
    }

    if (!userId || !issuer || !subject) {
      throw new HttpException(
        { code: 'INVALID_INPUT', message: 'userId, issuer, and subject are required' },
        HttpStatus.BAD_REQUEST,
      );
    }

    await this.hrmSync.recordIdentityLink({
      userId,
      employeeCode,
      issuer,
      subject,
      tenantSlug,
      sourceVersion,
    });
    return { status: 'linked', userId, issuer, subject, tenantSlug };
  }

  @Public()
  @Post('entitlements-push')
  @HttpCode(HttpStatus.OK)
  async pushEntitlementsSnapshot(@Req() req: ExpressRequest) {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const tenantSlug =
      typeof body.tenantSlug === 'string' && body.tenantSlug.trim()
        ? body.tenantSlug.trim()
        : getSsoTenantSlug();
    const productCode =
      typeof body.productCode === 'string' && body.productCode.trim()
        ? body.productCode.trim().toLowerCase()
        : 'qsystem';

    const timestamp = readHeader(req, 'x-hrm-timestamp');
    const signature = readHeader(req, 'x-hrm-signature');
    const canonical = `${timestamp ?? ''}\nPOST\n${ENTITLEMENTS_PUSH_PATH}\n${tenantSlug}|${productCode}`;

    if (!this.hrmSync.verifyIncomingHmac(canonical, timestamp, signature)) {
      throw new HttpException(
        { code: 'INVALID_HRM_SIGNATURE', message: 'Invalid or expired HRM sync signature' },
        HttpStatus.UNAUTHORIZED,
      );
    }

    if (!this.entitlements) {
      throw new HttpException(
        { code: 'ENTITLEMENTS_UNAVAILABLE', message: 'SsoEntitlementService is not available' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const applied = await this.entitlements.applySnapshot(body);
    return {
      status: applied ? 'applied' : 'ignored',
      tenantSlug,
      productCode,
      commercialStatus: this.entitlements.getSnapshot()?.commercial?.commercialStatus ?? 'ACTIVE',
      enabledModules: this.entitlements.getSnapshot()?.enabledModules ?? [],
    };
  }
}
