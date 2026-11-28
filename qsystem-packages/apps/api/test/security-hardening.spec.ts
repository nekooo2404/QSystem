import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isPrivateOrLoopbackIp,
  MetricsController,
} from '../src/infrastructure/observability/metrics.controller';
import {
  allowedPayrollPeriodFields,
  evaluatePolicy,
  resolvePermissionScope,
} from '../src/modules/iam/policy-engine';
import { SearchService } from '../src/search/search.service';
import type { ScopeViewer } from '../src/prisma/prisma.service';

describe('Section 5.2 & 5.3 Enterprise Security Hardening', () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe('5.2 P1: Fail-closed Prometheus /metrics endpoint', () => {
    const makeController = () =>
      new MetricsController(
        { toPrometheusText: vi.fn(() => '# TYPE qsystem_up gauge\nqsystem_up 1\n') } as never,
        { getQueueMetrics: vi.fn(async () => undefined) } as never,
        {} as never,
      );

    it('fails closed with 403 in production when METRICS_AUTH_TOKEN is unset', async () => {
      process.env.NODE_ENV = 'production';
      delete process.env.METRICS_AUTH_TOKEN;

      const ctrl = makeController();
      await expect(ctrl.prometheusMetrics(undefined, { ip: '127.0.0.1' } as never)).rejects.toThrow(
        /disabled in production/i,
      );
    });

    it('rejects external public IPs in dev when METRICS_AUTH_TOKEN is unset, allows loopback', async () => {
      process.env.NODE_ENV = 'development';
      delete process.env.METRICS_AUTH_TOKEN;

      expect(isPrivateOrLoopbackIp('127.0.0.1')).toBe(true);
      expect(isPrivateOrLoopbackIp('10.0.1.5')).toBe(true);
      expect(isPrivateOrLoopbackIp('203.0.113.10')).toBe(false);

      const ctrl = makeController();
      await expect(
        ctrl.prometheusMetrics(undefined, { ip: '203.0.113.10' } as never),
      ).rejects.toThrow(/private networks/i);

      const ok = await ctrl.prometheusMetrics(undefined, { ip: '127.0.0.1' } as never);
      expect(ok).toContain('qsystem_up 1');
    });

    it('requires exact Bearer token match when METRICS_AUTH_TOKEN is configured', async () => {
      process.env.NODE_ENV = 'production';
      process.env.METRICS_AUTH_TOKEN = 'super-secret-scrape-token-32-chars';

      const ctrl = makeController();
      await expect(ctrl.prometheusMetrics('Bearer wrong-token')).rejects.toThrow(
        /Invalid metrics scrape token/i,
      );
      const ok = await ctrl.prometheusMetrics('Bearer super-secret-scrape-token-32-chars');
      expect(ok).toContain('qsystem_up 1');
    });
  });

  describe('5.2 P1: Search live PostgreSQL RLS post-filtering against stale index hits', () => {
    it('strips stale Meilisearch hits that are no longer visible under live PostgreSQL RLS', async () => {
      globalThis.fetch = vi.fn(async () =>
        new Response(
          JSON.stringify({
            hits: [
              { id: 'doc-allowed', title: 'Allowed Doc', owner_id: 'emp-1', department_id: 'd1' },
              { id: 'doc-stale-revoked', title: 'Revoked Doc', owner_id: 'emp-2', department_id: 'd2' },
            ],
            estimatedTotalHits: 2,
            limit: 10,
            offset: 0,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ) as typeof fetch;

      const prisma = {
        withIdentity: vi.fn(async (_uid: string, fn: (tx: unknown) => Promise<unknown>) =>
          fn({
            file: {
              // Live Postgres RLS only returns doc-allowed; doc-stale-revoked is hidden!
              findMany: vi.fn(async () => [{ id: 'doc-allowed' }]),
            },
          }),
        ),
      } as never;

      const svc = new SearchService({ url: 'http://localhost:7700', masterKey: 'test' }, prisma);
      const viewer: ScopeViewer = {
        id: 'emp-1',
        role: 'EMPLOYEE',
        departmentId: 'd1',
        managedDepartmentIds: [],
      };

      const res = await svc.search(viewer, { q: 'Doc', limit: 10, offset: 0 });
      expect(res.hits).toHaveLength(1);
      expect(res.hits[0].id).toBe('doc-allowed');
      expect(res.total).toBe(1);
    });
  });

  describe('5.3: Enterprise IAM RBAC + ABAC Policy Engine', () => {
    it('evaluates functional roles (HR_ADMIN, ACCOUNTANT, AUDITOR) and scopes cleanly', () => {
      const accountant = {
        id: 'acc-1',
        role: 'EMPLOYEE' as const,
        functionalRoles: ['ACCOUNTANT' as const],
        departmentId: 'dept-fin',
      };
      expect(resolvePermissionScope(accountant, 'payroll.pay')).toBe('COMPANY');
      expect(resolvePermissionScope(accountant, 'payroll.approve')).toBeNull();
      expect(evaluatePolicy(accountant, 'payroll.pay').allowed).toBe(true);
      expect(evaluatePolicy(accountant, 'payroll.approve').allowed).toBe(false);

      const auditor = {
        id: 'aud-1',
        role: 'EMPLOYEE' as const,
        functionalRoles: ['AUDITOR' as const],
      };
      expect(evaluatePolicy(auditor, 'audit.read').allowed).toBe(true);
      expect(evaluatePolicy(auditor, 'payroll.pay').allowed).toBe(false);

      const managerA = {
        id: 'mgr-a',
        role: 'MANAGER' as const,
        departmentId: 'dept-a',
        managedDepartmentIds: ['dept-a'],
      };
      expect(
        evaluatePolicy(managerA, 'payroll.read', { ownerId: 'emp-a1', departmentId: 'dept-a' }).allowed,
      ).toBe(true);
      expect(
        evaluatePolicy(managerA, 'payroll.read', { ownerId: 'emp-b1', departmentId: 'dept-b' }).allowed,
      ).toBe(false);
      expect(allowedPayrollPeriodFields(managerA)).toEqual({
        totalsScope: 'DEPARTMENT',
        canSeeCompanyTotals: false,
        canEditSnapshot: false,
      });
    });

    it('enforces ABAC MFA requirement on RESTRICTED resources when REQUIRE_MFA_FOR_RESTRICTED=true', () => {
      process.env.REQUIRE_MFA_FOR_RESTRICTED = 'true';
      const directorNoMfa = { id: 'dir-1', role: 'DIRECTOR' as const, mfaVerified: false };
      const directorWithMfa = { id: 'dir-1', role: 'DIRECTOR' as const, mfaVerified: true };

      expect(
        evaluatePolicy(directorNoMfa, 'payroll.pay', { sensitivity: 'RESTRICTED' }),
      ).toMatchObject({ allowed: false, reason: 'DENY_MFA_REQUIRED' });

      expect(
        evaluatePolicy(directorWithMfa, 'payroll.pay', { sensitivity: 'RESTRICTED' }),
      ).toMatchObject({ allowed: true });
    });
  });
});
