import { Inject, Injectable } from '@nestjs/common';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import { PrismaService } from '../prisma/prisma.service';
import { getSsoTenantSlug } from './sso-oidc';

export type HrmSyncEventType =
  | 'USER_CREATED'
  | 'USER_UPDATED'
  | 'USER_DISABLED'
  | 'USER_ENABLED'
  | 'USER_DELETED';

export interface QSystemAuthoritativeEmployee {
  userId: string;
  employeeCode: string;
  email: string;
  fullName: string;
  status: string;
  legalHold: boolean;
  sourceVersion: number;
  ssoIssuer: string | null;
  ssoSubject: string | null;
  ssoTenantSlug: string | null;
}

export interface IdentityLinkCallbackInput {
  userId: string;
  employeeCode?: string | null;
  issuer: string;
  subject: string;
  tenantSlug?: string | null;
  sourceVersion?: number | null;
}

interface EmployeeDirectoryRow {
  user_id: string;
  employee_code: string;
  email: string;
  full_name: string;
  status: string;
  legal_hold: boolean;
  source_version: bigint | number | string;
  sso_issuer: string | null;
  sso_subject: string | null;
  sso_tenant_slug: string | null;
}

const HMAC_MAX_SKEW_SECONDS = 300;
const RETRY_DELAYS_MS = [0, 2_000, 5_000];

function readSecretFromEnv(directKey: string, fileKey: string): string | null {
  const direct = process.env[directKey]?.trim();
  if (direct) return direct;
  const filePath = process.env[fileKey]?.trim();
  if (filePath && fs.existsSync(filePath)) {
    const content = fs.readFileSync(filePath, 'utf8').trim();
    if (content) return content;
  }
  return null;
}

function splitFullName(fullName: string, fallback: string): { firstName: string; lastName: string } {
  const trimmed = (fullName || '').trim();
  if (!trimmed) {
    return { firstName: fallback, lastName: '' };
  }
  const idx = trimmed.indexOf(' ');
  if (idx <= 0) {
    return { firstName: trimmed, lastName: '' };
  }
  return {
    firstName: trimmed.slice(0, idx).trim(),
    lastName: trimmed.slice(idx + 1).trim(),
  };
}

function toSafeNumber(value: bigint | number | string | null | undefined): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return Number(value.trim());
  return 1;
}

@Injectable()
export class SsoHrmSyncService {
  private cachedToken: string | null = null;
  private tokenExpiresAtMs = 0;

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  getHmacSecret(): string | null {
    return readSecretFromEnv('SSO_HRM_HMAC_SECRET', 'SSO_HRM_HMAC_SECRET_FILE');
  }

  getClientSecret(): string | null {
    return readSecretFromEnv('SSO_HRM_CLIENT_SECRET', 'SSO_HRM_CLIENT_SECRET_FILE');
  }

  isPushConfigured(): boolean {
    return Boolean(
      process.env.SSO_MANAGEMENT_API_URL?.trim() &&
        process.env.SSO_HRM_TOKEN_URL?.trim() &&
        this.getClientSecret() &&
        this.getHmacSecret(),
    );
  }

  verifyIncomingHmac(
    canonical: string,
    timestampHeader: string | undefined,
    signatureHeader: string | undefined,
  ): boolean {
    const secret = this.getHmacSecret();
    if (!secret || !timestampHeader || !signatureHeader) {
      return false;
    }
    const ts = Number(timestampHeader.trim());
    if (!Number.isFinite(ts)) {
      return false;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSec - ts) > HMAC_MAX_SKEW_SECONDS) {
      return false;
    }
    let candidate = signatureHeader.trim();
    if (candidate.toLowerCase().startsWith('sha256=')) {
      candidate = candidate.slice(7).trim();
    }
    if (!candidate) {
      return false;
    }
    const expectedHex = crypto
      .createHmac('sha256', secret)
      .update(canonical, 'utf8')
      .digest('hex');

    const expectedBuf = Buffer.from(expectedHex, 'utf8');
    const candidateBuf = Buffer.from(candidate.toLowerCase(), 'utf8');
    if (expectedBuf.length !== candidateBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(expectedBuf, candidateBuf);
  }

  async listAuthoritativeEmployees(tenantSlug?: string): Promise<QSystemAuthoritativeEmployee[]> {
    const slug = (tenantSlug || getSsoTenantSlug()).trim() || 'cty-b';
    const rows = await this.prisma.$queryRaw<EmployeeDirectoryRow[]>`
      SELECT
        user_id,
        employee_code,
        email,
        full_name,
        status,
        legal_hold,
        source_version,
        sso_issuer,
        sso_subject,
        sso_tenant_slug
      FROM sso_hrm_employee_directory(NULL::text, ${slug}::text)
    `;
    return rows.map((row) => ({
      userId: row.user_id,
      employeeCode: row.employee_code,
      email: row.email,
      fullName: row.full_name,
      status: row.status,
      legalHold: Boolean(row.legal_hold),
      sourceVersion: Math.max(1, toSafeNumber(row.source_version)),
      ssoIssuer: row.sso_issuer,
      ssoSubject: row.sso_subject,
      ssoTenantSlug: row.sso_tenant_slug,
    }));
  }

  async findAuthoritativeEmployee(
    userId: string,
    tenantSlug?: string,
  ): Promise<QSystemAuthoritativeEmployee | null> {
    const slug = (tenantSlug || getSsoTenantSlug()).trim() || 'cty-b';
    const rows = await this.prisma.$queryRaw<EmployeeDirectoryRow[]>`
      SELECT
        user_id,
        employee_code,
        email,
        full_name,
        status,
        legal_hold,
        source_version,
        sso_issuer,
        sso_subject,
        sso_tenant_slug
      FROM sso_hrm_employee_directory(${userId}::text, ${slug}::text)
    `;
    const row = rows[0];
    if (!row) return null;
    return {
      userId: row.user_id,
      employeeCode: row.employee_code,
      email: row.email,
      fullName: row.full_name,
      status: row.status,
      legalHold: Boolean(row.legal_hold),
      sourceVersion: Math.max(1, toSafeNumber(row.source_version)),
      ssoIssuer: row.sso_issuer,
      ssoSubject: row.sso_subject,
      ssoTenantSlug: row.sso_tenant_slug,
    };
  }

  async recordIdentityLink(input: IdentityLinkCallbackInput): Promise<void> {
    const userId = input.userId?.trim();
    const issuer = input.issuer?.trim();
    const subject = input.subject?.trim();
    if (!userId || !issuer || !subject) {
      return;
    }
    const employeeCode = input.employeeCode?.trim() || null;
    const tenantSlug = (input.tenantSlug || getSsoTenantSlug()).trim() || 'cty-b';
    const sourceVersion = BigInt(Math.max(1, Math.trunc(input.sourceVersion ?? 1)));

    await this.prisma.$executeRaw`
      SELECT sso_hrm_upsert_identity_link(
        ${userId}::text,
        ${employeeCode}::text,
        ${issuer}::text,
        ${subject}::text,
        ${tenantSlug}::text,
        ${sourceVersion}::bigint
      )
    `;
  }

  pushUserEventAsync(userId: string, eventType: HrmSyncEventType): void {
    if (!this.isPushConfigured()) {
      return;
    }
    void this.pushUserEventWithRetry(userId, eventType).catch((err: unknown) => {
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'SSO_HRM_PUSH_FAILED',
          userId,
          eventType,
          error: err instanceof Error ? err.message : String(err),
          timestamp: new Date().toISOString(),
        }),
      );
    });
  }

  private async pushUserEventWithRetry(userId: string, eventType: HrmSyncEventType): Promise<void> {
    let lastError: unknown;
    for (let attempt = 0; attempt < RETRY_DELAYS_MS.length; attempt++) {
      if (RETRY_DELAYS_MS[attempt] > 0) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
      }
      try {
        await this.pushUserEvent(userId, eventType);
        return;
      } catch (err: unknown) {
        lastError = err;
      }
    }
    throw lastError;
  }

  async pushUserEvent(userId: string, eventType: HrmSyncEventType): Promise<boolean> {
    if (!this.isPushConfigured()) {
      return false;
    }
    const tenantSlug = getSsoTenantSlug();
    const emp = await this.findAuthoritativeEmployee(userId, tenantSlug);
    if (!emp) {
      return false;
    }

    const effectiveType: HrmSyncEventType =
      eventType === 'USER_UPDATED' && !emp.ssoSubject ? 'USER_CREATED' : eventType;

    const { firstName, lastName } = splitFullName(emp.fullName, emp.employeeCode);
    const sourceVersion = Math.max(Date.now(), emp.sourceVersion);
    const operationId = `qsystem-${effectiveType.toLowerCase()}-${emp.userId}-${sourceVersion}`;

    const sendEvent = async (evtType: HrmSyncEventType, opId: string) => {
      const payload = {
        operationId: opId,
        tenantSlug,
        employeeCode: emp.employeeCode,
        sourceVersion,
        eventType: evtType,
        email: emp.email,
        firstName,
        lastName,
      };
      const rawBody = JSON.stringify(payload);
      const hmacSecret = this.getHmacSecret();
      if (!hmacSecret) {
        throw new Error('SSO_HRM_HMAC_SECRET is not configured');
      }
      const signature = crypto
        .createHmac('sha256', hmacSecret)
        .update(rawBody, 'utf8')
        .digest('hex');

      const token = await this.getAccessToken();
      const baseUrl = (process.env.SSO_MANAGEMENT_API_URL || '').replace(/\/+$/, '');
      const resp = await fetch(`${baseUrl}/api/v1/hrm/identity-events`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'Idempotency-Key': opId.slice(0, 128),
          'X-HRM-Signature': `sha256=${signature}`,
        },
        body: rawBody,
      });
      return resp;
    };

    let resp = await sendEvent(effectiveType, operationId);
    if (resp.status === 401) {
      this.cachedToken = null;
      this.tokenExpiresAtMs = 0;
      resp = await sendEvent(effectiveType, operationId);
    }

    // If USER_CREATED conflicts because employee already exists in SSO, fall back to USER_UPDATED
    if (resp.status === 409 && effectiveType === 'USER_CREATED') {
      const fallbackOpId = `qsystem-user_updated-${emp.userId}-${sourceVersion}`;
      resp = await sendEvent('USER_UPDATED', fallbackOpId);
    }

    // If USER_UPDATED returns 404 because user hasn't been synced to SSO yet, create them instead
    if (resp.status === 404 && effectiveType === 'USER_UPDATED' && emp.status === 'ACTIVE') {
      const fallbackOpId = `qsystem-user_created-${emp.userId}-${sourceVersion}`;
      resp = await sendEvent('USER_CREATED', fallbackOpId);
    }

    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      throw new Error(`SSO HRM push failed (${resp.status}): ${text}`);
    }

    const result = (await resp.json().catch(() => null)) as
      | { issuer?: string; subject?: string; sourceVersion?: number }
      | null;
    if (result?.issuer && result?.subject) {
      await this.recordIdentityLink({
        userId: emp.userId,
        employeeCode: emp.employeeCode,
        issuer: result.issuer,
        subject: result.subject,
        tenantSlug,
        sourceVersion: result.sourceVersion ?? sourceVersion,
      });
    }
    return true;
  }

  private async getAccessToken(): Promise<string> {
    const now = Date.now();
    if (this.cachedToken && now < this.tokenExpiresAtMs) {
      return this.cachedToken;
    }
    const tokenUrl = process.env.SSO_HRM_TOKEN_URL?.trim();
    const clientId = (process.env.SSO_HRM_CLIENT_ID || 'hrm-sync-client').trim();
    const clientSecret = this.getClientSecret();
    if (!tokenUrl || !clientSecret) {
      throw new Error('SSO HRM OAuth2 client credentials are not configured');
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

    const resp = await fetch(tokenUrl, {
      method: 'POST',
      headers,
      body: body.toString(),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`SSO HRM token request failed (${resp.status}): ${errText}`);
    }
    const json = (await resp.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) {
      throw new Error('SSO HRM token response missing access_token');
    }
    const expiresInSec = typeof json.expires_in === 'number' ? json.expires_in : 60;
    const ttlMs = Math.max(5_000, (expiresInSec - 20) * 1000);
    this.cachedToken = json.access_token;
    this.tokenExpiresAtMs = Date.now() + ttlMs;
    return this.cachedToken;
  }
}
