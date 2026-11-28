import { describe, expect, it } from 'vitest';
import { buildOpenApiSpec } from '@qsystem/contracts';
import {
  createWorkflowInstance,
  decideWorkflowStep,
  listWorkflowTemplates,
} from '../src/modules/workflow/workflow-engine';
import {
  base32Decode,
  base32Encode,
  buildOtpAuthUri,
  consumeRecoveryCode,
  generateRecoveryCodes,
  generateTotpCode,
  generateTotpSecret,
  verifyTotpCode,
} from '../src/modules/iam/mfa-totp';
import {
  buildOidcAuthorizationUrl,
  generatePkceChallenge,
  getConfiguredSsoProviders,
} from '../src/modules/iam/sso-oidc';

describe('Enterprise P1/P2: Workflow Engine, MFA TOTP, OIDC SSO & OpenAPI 3.1', () => {
  describe('Workflow Engine (Multi-step approval state machine)', () => {
    it('routes EXPENSE_CLAIM through 1 step below 10M VND and 2 steps at/above 10M VND', () => {
      const small = createWorkflowInstance({
        type: 'EXPENSE_CLAIM',
        entityId: 'exp-1',
        requesterId: 'emp-1',
        departmentId: 'dept-a',
        amountVnd: 5_000_000,
      });
      expect(small.activeSteps).toHaveLength(1);
      expect(small.activeSteps[0].requiredRole).toBe('MANAGER');

      const approvedSmall = decideWorkflowStep(small, {
        actorId: 'mgr-1',
        actorRole: 'MANAGER',
        decision: 'APPROVE',
      });
      expect(approvedSmall.status).toBe('APPROVED');
      expect(approvedSmall.history).toHaveLength(1);

      const large = createWorkflowInstance({
        type: 'EXPENSE_CLAIM',
        entityId: 'exp-2',
        requesterId: 'emp-1',
        departmentId: 'dept-a',
        amountVnd: 25_000_000,
      });
      expect(large.activeSteps).toHaveLength(2);

      const step1 = decideWorkflowStep(large, {
        actorId: 'mgr-1',
        actorRole: 'MANAGER',
        decision: 'APPROVE',
      });
      expect(step1.status).toBe('IN_PROGRESS');
      expect(step1.currentStepIndex).toBe(1);

      // MANAGER cannot approve step 2 (requires DIRECTOR)
      expect(() =>
        decideWorkflowStep(step1, {
          actorId: 'mgr-2',
          actorRole: 'MANAGER',
          decision: 'APPROVE',
        }),
      ).toThrow(/WORKFLOW_ROLE_FORBIDDEN/);

      const step2 = decideWorkflowStep(step1, {
        actorId: 'dir-1',
        actorRole: 'DIRECTOR',
        decision: 'APPROVE',
      });
      expect(step2.status).toBe('APPROVED');
      expect(step2.history).toHaveLength(2);
    });

    it('enforces separation of duties, delegation rules, and terminal state immutability', () => {
      const leave = createWorkflowInstance({
        type: 'LEAVE_REQUEST',
        entityId: 'leave-1',
        requesterId: 'mgr-1',
        departmentId: 'dept-a',
        durationDays: 2,
      });

      // Requester cannot self-approve
      expect(() =>
        decideWorkflowStep(leave, {
          actorId: 'mgr-1',
          actorRole: 'MANAGER',
          decision: 'APPROVE',
        }),
      ).toThrow(/WORKFLOW_SELF_APPROVAL_FORBIDDEN/);

      // Authorized delegate can approve LEAVE_REQUEST (allowDelegation: true)
      const delegated = decideWorkflowStep(leave, {
        actorId: 'emp-delegate',
        actorRole: 'EMPLOYEE',
        actingForUserId: 'mgr-2',
        hasActiveDelegation: true,
        decision: 'APPROVE',
      });
      expect(delegated.status).toBe('APPROVED');

      // Cannot decide again after terminal status
      expect(() =>
        decideWorkflowStep(delegated, {
          actorId: 'dir-1',
          actorRole: 'DIRECTOR',
          decision: 'REJECT',
        }),
      ).toThrow(/WORKFLOW_ALREADY_TERMINAL/);

      // PAYROLL_APPROVAL forbids delegation
      const payroll = createWorkflowInstance({
        type: 'PAYROLL_APPROVAL',
        entityId: '2026-11',
        requesterId: 'mgr-1',
        departmentId: null,
      });
      expect(() =>
        decideWorkflowStep(payroll, {
          actorId: 'mgr-2',
          actorRole: 'MANAGER',
          actingForUserId: 'dir-1',
          hasActiveDelegation: true,
          decision: 'APPROVE',
        }),
      ).toThrow(/WORKFLOW_ROLE_FORBIDDEN/);

      expect(listWorkflowTemplates().length).toBeGreaterThanOrEqual(4);
    });
  });

  describe('Enterprise MFA (RFC 6238 TOTP & Recovery Codes)', () => {
    it('generates valid TOTP codes, verifies within ±1 window, and rejects invalid/stale codes', () => {
      const raw = Buffer.from('12345678901234567890', 'utf8');
      expect(base32Decode(base32Encode(raw)).equals(raw)).toBe(true);

      const secret = generateTotpSecret();
      const t0 = 1_760_000_000_000;
      const code = generateTotpCode(secret, { timestampMs: t0 });
      expect(code).toMatch(/^\d{6}$/);

      expect(verifyTotpCode(secret, code, { timestampMs: t0 })).toBe(true);
      expect(verifyTotpCode(secret, code, { timestampMs: t0 + 30_000 })).toBe(true);
      expect(verifyTotpCode(secret, code, { timestampMs: t0 + 120_000 })).toBe(false);
      expect(verifyTotpCode(secret, '000000', { timestampMs: t0 })).toBe(code === '000000');

      const uri = buildOtpAuthUri({ issuer: 'QSystem', accountName: 'dir@qsystem.local', secret });
      expect(uri).toContain('otpauth://totp/');
      expect(uri).toContain(`secret=${secret}`);
    });

    it('consumes single-use SHA-256 recovery codes exactly once', () => {
      const bundle = generateRecoveryCodes(8);
      expect(bundle.plaintextCodes).toHaveLength(8);
      expect(bundle.hashedCodes).toHaveLength(8);

      const first = consumeRecoveryCode(bundle.hashedCodes, bundle.plaintextCodes[0]);
      expect(first.matched).toBe(true);
      expect(first.remainingHashes).toHaveLength(7);

      // Reusing the same recovery code fails
      const reuse = consumeRecoveryCode(first.remainingHashes, bundle.plaintextCodes[0]);
      expect(reuse.matched).toBe(false);
    });
  });

  describe('Enterprise SSO (OIDC + PKCE S256)', () => {
    it('builds PKCE S256 authorization URL and discovers configured env providers', () => {
      const pkce = generatePkceChallenge();
      expect(pkce.codeChallengeMethod).toBe('S256');
      expect(pkce.codeVerifier.length).toBeGreaterThanOrEqual(40);

      const url = buildOidcAuthorizationUrl(
        {
          id: 'okta',
          name: 'Okta Enterprise',
          issuer: 'https://corp.okta.com',
          authorizationEndpoint: 'https://corp.okta.com/oauth2/default/v1/authorize',
          clientId: 'qsystem-web',
          redirectUri: 'https://qsystem.example/api/v1/auth/sso/callback',
          scopes: ['openid', 'profile', 'email'],
        },
        pkce,
      );
      const parsed = new URL(url);
      expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
      expect(parsed.searchParams.get('code_challenge')).toBe(pkce.codeChallenge);
      expect(parsed.searchParams.get('state')).toBe(pkce.state);
      expect(parsed.searchParams.get('nonce')).toBe(pkce.nonce);

      expect(getConfiguredSsoProviders({})).toEqual([]);
      expect(
        getConfiguredSsoProviders({
          OIDC_ISSUER: 'https://login.microsoftonline.com/tenant/v2.0',
          OIDC_CLIENT_ID: 'client-123',
          OIDC_PROVIDER_NAME: 'Microsoft Entra ID',
        }),
      ).toEqual([
        {
          id: 'enterprise-oidc',
          name: 'Microsoft Entra ID',
          protocol: 'OIDC',
          issuer: 'https://login.microsoftonline.com/tenant/v2.0',
        },
      ]);
    });
  });

  describe('OpenAPI 3.1 Contract Completeness', () => {
    it('exposes canonical schemas and all hardened v1 paths', () => {
      const spec = buildOpenApiSpec({ version: '1.0.0' });
      expect(spec.openapi).toBe('3.1.0');
      expect(spec.components.schemas.MoneyVnd).toBeDefined();
      expect(spec.components.schemas.IsoDateUtc).toBeDefined();
      expect(spec.components.schemas.PayrollPeriodStatus).toBeDefined();
      expect(spec.components.schemas.PayrollTotalsScope).toBeDefined();

      const paths = Object.keys(spec.paths);
      expect(paths).toContain('/api/v1/jobs/dead-letter');
      expect(paths).toContain('/api/v1/jobs/dead-letter/{id}/retry');
      expect(paths).toContain('/api/v1/hrm/payroll');
      expect(paths).toContain('/api/v1/workflow/templates');
      expect(paths).toContain('/api/v1/auth/sso/providers');
      expect(paths).toContain('/api/v1/observability/metrics');
    });
  });
});
