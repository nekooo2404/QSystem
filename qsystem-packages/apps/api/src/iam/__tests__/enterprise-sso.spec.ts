import { generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpException, HttpStatus, ServiceUnavailableException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request as ExpressRequest } from 'express';
import request from 'supertest';
import amqplib from 'amqplib';
import { QSystemSsoClient, base64UrlEncode } from '@qsystem/sso-client';
import { applyHttpHardening } from '../../common/http-hardening';
import { CacheService } from '../../infrastructure/cache/cache.service';
import { PrismaService } from '../../prisma/prisma.service';
import { IamService } from '../iam.service';
import { IamController } from '../iam.controller';
import { LoginRateLimiter } from '../login-rate-limit';
import { SessionStoreService } from '../session-store.service';
import { SsoEntitlementService } from '../sso-entitlement.service';
import { SsoLifecycleConsumer, SSO_ACK_QUEUE } from '../sso-lifecycle.consumer';
import { createSsoClientFromEnv, resetSsoClientCache } from '../sso-oidc';

function createSignedJwt(
  payload: Record<string, unknown>,
  privateKeyPem: string,
  kid = 'kc-key-1',
  extraHeader: Record<string, unknown> = {},
): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid, ...extraHeader }));
  const body = base64UrlEncode(JSON.stringify(payload));
  const input = `${header}.${body}`;
  const sig = sign('RSA-SHA256', Buffer.from(input, 'utf8'), privateKeyPem);
  return `${input}.${base64UrlEncode(sig)}`;
}

interface MockUserRow {
  id: string;
  email: string;
  name: string;
  role: 'DIRECTOR' | 'MANAGER' | 'EMPLOYEE' | 'HR' | 'ACCOUNTANT';
  status: string;
  passwordHash: string;
  departmentId: string | null;
  tenantId?: string;
}

interface MockLinkRow {
  id: string;
  issuer: string;
  subject: string;
  userId: string;
  tenantSlug: string;
  lastEventVersion: bigint;
  ssoDisabled: boolean;
  tenantDisabled?: boolean;
  appDetached?: boolean;
}

interface MockRefreshRow {
  id: string;
  userId: string;
  revokedAt: Date | null;
}

function createInMemoryPrisma(seed?: { users?: MockUserRow[]; links?: MockLinkRow[] }) {
  const users = new Map<string, MockUserRow>();
  for (const u of seed?.users ?? []) users.set(u.id, { ...u });
  const links = new Map<string, MockLinkRow>();
  for (const l of seed?.links ?? []) links.set(`${l.issuer}::${l.subject}`, { ...l });
  const processedEvents = new Map<string, { eventId: string; issuer: string | null; subject: string | null; eventVersion: bigint }>();
  const refreshTokens: MockRefreshRow[] = [];

  const buildTx = () => ({
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
        if (where.id) return users.get(where.id) ?? null;
        if (where.email) {
          for (const u of users.values()) {
            if (u.email.toLowerCase() === where.email.toLowerCase()) return u;
          }
        }
        return null;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<MockUserRow> }) => {
        const u = users.get(where.id);
        if (!u) throw new Error('User not found');
        Object.assign(u, data);
        return { ...u };
      }),
      create: vi.fn(async ({ data }: { data: Partial<MockUserRow> }) => {
        const created: MockUserRow = {
          id: `user-${users.size + 1}`,
          email: data.email ?? '',
          name: data.name ?? 'User',
          role: (data.role as MockUserRow['role']) ?? 'EMPLOYEE',
          status: data.status ?? 'ACTIVE',
          passwordHash: data.passwordHash ?? 'hash',
          departmentId: null,
        };
        users.set(created.id, created);
        return created;
      }),
    },
    ssoIdentityLink: {
      findUnique: vi.fn(
        async ({
          where,
          include,
        }: {
          where: { issuer_subject?: { issuer: string; subject: string } };
          include?: { user?: unknown };
        }) => {
          const key = where.issuer_subject
            ? `${where.issuer_subject.issuer}::${where.issuer_subject.subject}`
            : '';
          const link = links.get(key);
          if (!link) return null;
          if (include?.user) {
            const user = users.get(link.userId);
            return user ? { ...link, user: { ...user } } : null;
          }
          return { ...link };
        },
      ),
      findMany: vi.fn(async ({ where }: { where?: { tenantSlug?: string } }) => {
        const out: MockLinkRow[] = [];
        for (const l of links.values()) {
          if (!where?.tenantSlug || l.tenantSlug === where.tenantSlug) {
            out.push({ ...l });
          }
        }
        return out;
      }),
      create: vi.fn(async ({ data }: { data: Omit<MockLinkRow, 'id'> }) => {
        const row: MockLinkRow = {
          id: `link-${links.size + 1}`,
          issuer: data.issuer,
          subject: data.subject,
          userId: data.userId,
          tenantSlug: data.tenantSlug,
          lastEventVersion: data.lastEventVersion ?? 0n,
          ssoDisabled: data.ssoDisabled ?? false,
          tenantDisabled: data.tenantDisabled ?? false,
          appDetached: data.appDetached ?? false,
        };
        links.set(`${row.issuer}::${row.subject}`, row);
        return { ...row };
      }),
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id?: string; issuer_subject?: { issuer: string; subject: string } };
          data: Partial<MockLinkRow>;
        }) => {
          let target: MockLinkRow | undefined;
          if (where.issuer_subject) {
            target = links.get(`${where.issuer_subject.issuer}::${where.issuer_subject.subject}`);
          } else if (where.id) {
            for (const l of links.values()) {
              if (l.id === where.id) target = l;
            }
          }
          if (!target) throw new Error('Link not found');
          Object.assign(target, data);
          return { ...target };
        },
      ),
      updateMany: vi.fn(
        async ({ where, data }: { where?: { tenantSlug?: string }; data: Partial<MockLinkRow> }) => {
          let count = 0;
          for (const l of links.values()) {
            if (!where?.tenantSlug || l.tenantSlug === where.tenantSlug) {
              Object.assign(l, data);
              count++;
            }
          }
          return { count };
        },
      ),
    },
    ssoProcessedEvent: {
      findUnique: vi.fn(async ({ where }: { where: { eventId: string } }) => {
        return processedEvents.get(where.eventId) ?? null;
      }),
      create: vi.fn(
        async ({
          data,
        }: {
          data: { eventId: string; issuer?: string | null; subject?: string | null; eventVersion?: bigint };
        }) => {
          const rec = {
            eventId: data.eventId,
            issuer: data.issuer ?? null,
            subject: data.subject ?? null,
            eventVersion: data.eventVersion ?? 0n,
          };
          processedEvents.set(rec.eventId, rec);
          return rec;
        },
      ),
    },
    refreshToken: {
      create: vi.fn(async ({ data }: { data: { userId: string } }) => {
        const row: MockRefreshRow = {
          id: `rt-${refreshTokens.length + 1}`,
          userId: data.userId,
          revokedAt: null,
        };
        refreshTokens.push(row);
        return { id: row.id };
      }),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { userId?: string | { in: string[] }; revokedAt?: null };
          data: { revokedAt: Date };
        }) => {
          let count = 0;
          const userIds =
            typeof where.userId === 'string'
              ? [where.userId]
              : Array.isArray(where.userId?.in)
                ? where.userId.in
                : [];
          for (const rt of refreshTokens) {
            if (userIds.includes(rt.userId) && rt.revokedAt === null) {
              rt.revokedAt = data.revokedAt;
              count++;
            }
          }
          return { count };
        },
      ),
    },
  });

  const baseTx = buildTx();
  return {
    ...baseTx,
    users,
    links,
    processedEvents,
    refreshTokens,
    lookupIdentity: vi.fn(async (email: string) => {
      const normalized = email.trim().toLowerCase();
      for (const u of users.values()) {
        if (u.email.toLowerCase() === normalized) {
          return [
            {
              id: u.id,
              password_hash: u.passwordHash,
              role: u.role,
              department_id: u.departmentId,
              status: u.status,
            },
          ];
        }
      }
      return [];
    }),
    withIdentity: vi.fn(async (_uid: string, fn: (tx: unknown) => Promise<unknown>) => fn(baseTx)),
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(baseTx)),
  };
}

function createMockRes() {
  const cookies = new Map<string, { value: string; opts: Record<string, unknown> }>();
  return {
    cookies,
    cookie(name: string, val: string, opts: Record<string, unknown>) {
      cookies.set(name, { value: val, opts });
    },
    clearCookie(name: string) {
      cookies.delete(name);
    },
  };
}

describe('Enterprise SSO Proposal v2.3 Compliance (H08, H13, H15, H16, H19, H20)', () => {
  const originalEnv = { ...process.env };
  const issuer = 'http://localhost:8180/realms/cty-b';
  const clientId = 'qsystem-web';
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const publicJwk = publicKey.export({ format: 'jwk' }) as { kty: 'RSA'; n: string; e: string };
  const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

  function createMockOidcFetch() {
    return (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === `${issuer}/.well-known/openid-configuration`) {
        return new Response(
          JSON.stringify({
            issuer,
            authorization_endpoint: `${issuer}/protocol/openid-connect/auth`,
            token_endpoint: `${issuer}/protocol/openid-connect/token`,
            userinfo_endpoint: `${issuer}/protocol/openid-connect/userinfo`,
            jwks_uri: `${issuer}/protocol/openid-connect/certs`,
            end_session_endpoint: `${issuer}/protocol/openid-connect/logout`,
            response_types_supported: ['code'],
            subject_types_supported: ['public'],
            id_token_signing_alg_values_supported: ['RS256'],
            scopes_supported: ['openid', 'profile', 'email'],
            code_challenge_methods_supported: ['S256'],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === `${issuer}/protocol/openid-connect/certs`) {
        return new Response(
          JSON.stringify({
            keys: [{ kty: 'RSA', use: 'sig', alg: 'RS256', kid: 'kc-key-1', n: publicJwk.n, e: publicJwk.e }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;
  }

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    process.env.TEST_JWT_SECRET = 'enterprise-sso-v23-test-secret';
    process.env.OIDC_ISSUER = issuer;
    process.env.OIDC_CLIENT_ID = clientId;
    process.env.SSO_TENANT_SLUG = 'cty-b';
    process.env.SSO_APP_ID = '11111111-1111-4111-8111-111111111111';
    process.env.SSO_JIT_PROVISIONING = 'false';
    vi.stubGlobal('fetch', createMockOidcFetch());
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    resetSsoClientCache();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('resolves (iss, sub) identity even after HRM USER_UPDATED changes email, and rejects ungranted users with 403 when SSO_JIT_PROVISIONING=false', async () => {
    const prisma = createInMemoryPrisma({
      users: [
        {
          id: 'u-alice',
          email: 'alice.old@cty-b.vn',
          name: 'Alice Old',
          role: 'MANAGER',
          status: 'ACTIVE',
          passwordHash: 'hash',
          departmentId: null,
        },
      ],
    });
    const sessions = new SessionStoreService();
    const iam = new IamService(prisma as never, sessions);

    // 1. First SSO login links pre-provisioned local user by verified email -> creates (iss, sub) link
    const firstLogin = await iam.completeSsoLoginByIdentity(
      {
        issuer,
        subject: 'kc-sub-alice-001',
        email: 'alice.old@cty-b.vn',
        emailVerified: true,
        name: 'Alice Old',
        ssoSid: 'kc-sid-1',
        tenantSlug: 'cty-b',
      },
      createMockRes(),
      true,
      null,
    );
    expect(firstLogin.userId).toBe('u-alice');
    expect(firstLogin.role).toBe('MANAGER');

    // 2. HRM USER_UPDATED changes email & name while preserving (iss, sub) link
    const updateStatus = await iam.applySsoLifecycleEvent({
      eventId: 'evt-update-1',
      eventType: 'USER_UPDATED',
      eventVersion: 2,
      tenantSlug: 'cty-b',
      issuer,
      subject: 'kc-sub-alice-001',
      payload: { email: 'alice.married@cty-b.vn', fullName: 'Alice Married' },
    });
    expect(updateStatus).toBe('PROCESSED');
    expect(prisma.users.get('u-alice')?.email).toBe('alice.married@cty-b.vn');
    expect(prisma.users.get('u-alice')?.name).toBe('Alice Married');
    expect(prisma.users.get('u-alice')?.role).toBe('MANAGER');

    // 3. Subsequent SSO login resolves by (iss, sub) even with brand new email (never creates duplicate user)
    const secondLogin = await iam.completeSsoLoginByIdentity(
      {
        issuer,
        subject: 'kc-sub-alice-001',
        email: 'alice.married@cty-b.vn',
        ssoSid: 'kc-sid-2',
        tenantSlug: 'cty-b',
      },
      createMockRes(),
      true,
      null,
    );
    expect(secondLogin.userId).toBe('u-alice');
    expect(prisma.users.size).toBe(1);

    // 4. Ungranted user with SSO_JIT_PROVISIONING=false -> HTTP 403 SSO_USER_NOT_GRANTED (no auto-grant!)
    await expect(
      iam.completeSsoLoginByIdentity(
        {
          issuer,
          subject: 'kc-sub-stranger-999',
          email: 'stranger@cty-b.vn',
          emailVerified: true,
          name: 'Stranger',
          tenantSlug: 'cty-b',
        },
        createMockRes(),
        true,
        null,
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      response: expect.objectContaining({ code: 'SSO_USER_NOT_GRANTED' }),
    });
    expect(prisma.users.size).toBe(1);
  });

  it('handles RFC 8962 Back-Channel Logout without email, revokes sessions, preserves role, and blocks replayed jti with 400', async () => {
    const prisma = createInMemoryPrisma({
      users: [
        {
          id: 'u-bob',
          email: 'bob@cty-b.vn',
          name: 'Bob Manager',
          role: 'MANAGER',
          status: 'ACTIVE',
          passwordHash: 'hash',
          departmentId: null,
        },
      ],
      links: [
        {
          id: 'link-bob',
          issuer,
          subject: 'kc-sub-bob',
          userId: 'u-bob',
          tenantSlug: 'cty-b',
          lastEventVersion: 1n,
          ssoDisabled: false,
        },
      ],
    });
    const sessions = new SessionStoreService();
    const iam = new IamService(prisma as never, sessions);
    const controller = new IamController(iam, {} as never);

    // Create an active session for Bob
    await iam.completeSsoLoginByIdentity(
      { issuer, subject: 'kc-sub-bob', ssoSid: 'kc-sid-bob-1', tenantSlug: 'cty-b' },
      createMockRes(),
      true,
      null,
    );
    expect(prisma.refreshTokens.some((rt) => rt.userId === 'u-bob' && rt.revokedAt === null)).toBe(true);

    const now = Math.floor(Date.now() / 1000);
    // Keycloak RFC 8962 logout_token: NO email claim!
    const logoutToken = createSignedJwt(
      {
        iss: issuer,
        sub: 'kc-sub-bob',
        sid: 'kc-sid-bob-1',
        aud: clientId,
        iat: now,
        exp: now + 120,
        jti: 'bcl-jti-unique-1',
        events: { 'http://schemas.openid.net/event/backchannel-logout': {} },
      },
      privatePem,
    );

    const req = { body: { logout_token: logoutToken } } as unknown as ExpressRequest;
    const result = await controller.handleSsoBackchannelLogout({ logout_token: logoutToken }, req);
    expect(result).toEqual({ ok: true, sub: 'kc-sub-bob', sid: 'kc-sid-bob-1' });

    // Sessions revoked & sid tombstoned, role strictly preserved (H19)
    expect(prisma.refreshTokens.every((rt) => rt.revokedAt !== null)).toBe(true);
    expect(await sessions.isSsoSidRevoked('kc-sid-bob-1')).toBe(true);
    expect(prisma.users.get('u-bob')?.role).toBe('MANAGER');

    // Replaying exact same jti MUST fail with HTTP 400 INVALID_LOGOUT_TOKEN
    await expect(
      controller.handleSsoBackchannelLogout({ logout_token: logoutToken }, req),
    ).rejects.toMatchObject({
      status: HttpStatus.BAD_REQUEST,
      response: expect.objectContaining({ code: 'INVALID_LOGOUT_TOKEN' }),
    });
  });

  it('enforces idempotency, monotonic eventVersion, session revocation on USER_DISABLED, no role elevation on USER_ENABLED, and publishes DeliveryAckMessage only after DB commit', async () => {
    const prisma = createInMemoryPrisma({
      users: [
        {
          id: 'u-carol',
          email: 'carol@cty-b.vn',
          name: 'Carol Employee',
          role: 'EMPLOYEE',
          status: 'ACTIVE',
          passwordHash: 'hash',
          departmentId: null,
        },
      ],
      links: [
        {
          id: 'link-carol',
          issuer,
          subject: 'kc-sub-carol',
          userId: 'u-carol',
          tenantSlug: 'cty-b',
          lastEventVersion: 5n,
          ssoDisabled: false,
        },
      ],
    });
    const sessions = new SessionStoreService();
    const iam = new IamService(prisma as never, sessions);
    await iam.completeSsoLoginByIdentity(
      { issuer, subject: 'kc-sub-carol', ssoSid: 'kc-sid-carol-1', tenantSlug: 'cty-b' },
      createMockRes(),
      true,
      null,
    );

    // 1. USER_DISABLED v12 -> marks ssoDisabled=true + revokes sessions
    const r1 = await iam.applySsoLifecycleEvent({
      eventId: 'evt-12',
      eventType: 'USER_DISABLED',
      eventVersion: 12,
      tenantSlug: 'cty-b',
      issuer,
      subject: 'kc-sub-carol',
      payload: { reason: 'TERMINATED' },
    });
    expect(r1).toBe('PROCESSED');
    expect(prisma.links.get(`${issuer}::kc-sub-carol`)?.ssoDisabled).toBe(true);
    expect(prisma.links.get(`${issuer}::kc-sub-carol`)?.lastEventVersion).toBe(12n);
    expect(prisma.refreshTokens.every((rt) => rt.revokedAt !== null)).toBe(true);

    // 2. Duplicate eventId -> IGNORED_DUPLICATE
    const rDup = await iam.applySsoLifecycleEvent({
      eventId: 'evt-12',
      eventType: 'USER_DISABLED',
      eventVersion: 12,
      tenantSlug: 'cty-b',
      issuer,
      subject: 'kc-sub-carol',
    });
    expect(rDup).toBe('IGNORED_DUPLICATE');

    // 3. Stale USER_ENABLED v11 -> IGNORED_STALE (must NOT re-enable user!)
    const rStale = await iam.applySsoLifecycleEvent({
      eventId: 'evt-11-stale',
      eventType: 'USER_ENABLED',
      eventVersion: 11,
      tenantSlug: 'cty-b',
      issuer,
      subject: 'kc-sub-carol',
    });
    expect(rStale).toBe('IGNORED_STALE');
    expect(prisma.links.get(`${issuer}::kc-sub-carol`)?.ssoDisabled).toBe(true);

    // 4. Newer USER_ENABLED v13 -> clears ssoDisabled WITHOUT elevating role
    const rEnable = await iam.applySsoLifecycleEvent({
      eventId: 'evt-13',
      eventType: 'USER_ENABLED',
      eventVersion: 13,
      tenantSlug: 'cty-b',
      issuer,
      subject: 'kc-sub-carol',
      payload: { role: 'DIRECTOR' }, // untrusted payload must NEVER elevate role
    });
    expect(rEnable).toBe('PROCESSED');
    expect(prisma.links.get(`${issuer}::kc-sub-carol`)?.ssoDisabled).toBe(false);
    expect(prisma.links.get(`${issuer}::kc-sub-carol`)?.lastEventVersion).toBe(13n);
    expect(prisma.users.get('u-carol')?.role).toBe('EMPLOYEE');

    // 5. RabbitMQ SsoLifecycleConsumer publishes exact DeliveryAckMessage JSON ONLY AFTER DB commit
    const consumer = new SsoLifecycleConsumer(iam);
    const sendToQueue = vi.fn();
    const ack = vi.fn();
    const nack = vi.fn();
    const fakeChannel = { sendToQueue, ack, nack };

    const amqpMsg = {
      content: Buffer.from(JSON.stringify({ email: 'carol.new@cty-b.vn', fullName: 'Carol Updated' }), 'utf8'),
      properties: {
        messageId: 'evt-14',
        headers: {
          eventId: 'evt-14',
          tenantId: '22222222-2222-4222-8222-222222222222',
          tenantSlug: 'cty-b',
          issuer,
          eventType: 'USER_UPDATED',
          eventVersion: 14,
          subject: 'kc-sub-carol',
        },
      },
    };
    await consumer.handleMessage(fakeChannel as never, amqpMsg as never);

    expect(prisma.users.get('u-carol')?.email).toBe('carol.new@cty-b.vn');
    expect(sendToQueue).toHaveBeenCalledTimes(1);
    const [queueName, payloadBuf, publishOpts] = sendToQueue.mock.calls[0];
    expect(queueName).toBe(SSO_ACK_QUEUE);
    expect(publishOpts).toMatchObject({ contentType: 'application/json' });
    const parsedAck = JSON.parse((payloadBuf as Buffer).toString('utf8'));
    expect(parsedAck).toMatchObject({
      eventId: 'evt-14',
      applicationId: '11111111-1111-4111-8111-111111111111',
      consumerAppCode: 'qsystem',
    });
    expect(typeof parsedAck.ackedAt).toBe('string');
    expect(ack).toHaveBeenCalledWith(amqpMsg);
    expect(nack).not.toHaveBeenCalled();

    // 6. If DB throws, consumer must NACK to DLQ and NOT publish ACK
    sendToQueue.mockClear();
    ack.mockClear();
    prisma.$transaction.mockRejectedValueOnce(new Error('DB connection lost'));
    const failMsg = {
      content: Buffer.from('{}', 'utf8'),
      properties: {
        messageId: 'evt-15',
        headers: {
          eventId: 'evt-15',
          tenantSlug: 'cty-b',
          issuer,
          eventType: 'USER_DISABLED',
          eventVersion: 15,
          subject: 'kc-sub-carol',
        },
      },
    };
    await consumer.handleMessage(fakeChannel as never, failMsg as never);
    expect(sendToQueue).not.toHaveBeenCalled();
    expect(ack).not.toHaveBeenCalled();
    expect(nack).toHaveBeenCalledWith(failMsg, false, false);
  });

  it('verifies offline RS256 Bearer tokens strictly: accepts QSystem aud, rejects demo-crm aud (401), ID token (401), revoked sid (401), and ssoDisabled user (403)', async () => {
    const prisma = createInMemoryPrisma({
      users: [
        {
          id: 'u-dave',
          email: 'dave@cty-b.vn',
          name: 'Dave HR',
          role: 'HR',
          status: 'ACTIVE',
          passwordHash: 'hash',
          departmentId: null,
        },
      ],
      links: [
        {
          id: 'link-dave',
          issuer,
          subject: 'kc-sub-dave',
          userId: 'u-dave',
          tenantSlug: 'cty-b',
          lastEventVersion: 1n,
          ssoDisabled: false,
        },
      ],
    });
    const sessions = new SessionStoreService();
    const iam = new IamService(prisma as never, sessions);
    const ssoClient = new QSystemSsoClient({
      issuer,
      clientId,
      redirectUri: 'http://localhost:3000/api/auth/sso/callback',
      fetchImpl: createMockOidcFetch(),
    });
    const now = Math.floor(Date.now() / 1000);

    // 1. Valid access token for QSystem aud -> 200 with local RBAC role
    const validAccess = createSignedJwt(
      {
        iss: issuer,
        sub: 'kc-sub-dave',
        aud: clientId,
        sid: 'kc-sid-dave-ok',
        typ: 'Bearer',
        iat: now,
        exp: now + 300,
      },
      privatePem,
    );
    const verified = await iam.verifyExternalSsoBearer(validAccess, ssoClient);
    expect(verified).toEqual({
      userId: 'u-dave',
      role: 'HR',
      issuer,
      subject: 'kc-sub-dave',
      email: 'dave@cty-b.vn',
    });

    // 2. Wrong audience (demo-crm) -> 401
    const demoCrmToken = createSignedJwt(
      { iss: issuer, sub: 'kc-sub-dave', aud: 'demo-crm', typ: 'Bearer', iat: now, exp: now + 300 },
      privatePem,
    );
    await expect(iam.verifyExternalSsoBearer(demoCrmToken, ssoClient)).rejects.toMatchObject({
      status: HttpStatus.UNAUTHORIZED,
    });

    // 3. ID token substituted as Bearer -> 401
    const idToken = createSignedJwt(
      {
        iss: issuer,
        sub: 'kc-sub-dave',
        aud: clientId,
        typ: 'ID',
        nonce: 'abc-nonce',
        iat: now,
        exp: now + 300,
      },
      privatePem,
    );
    await expect(iam.verifyExternalSsoBearer(idToken, ssoClient)).rejects.toMatchObject({
      status: HttpStatus.UNAUTHORIZED,
    });

    // 4. Revoked sid -> 401
    await sessions.revokeSsoSid('kc-sid-dave-ok');
    await expect(iam.verifyExternalSsoBearer(validAccess, ssoClient)).rejects.toMatchObject({
      status: HttpStatus.UNAUTHORIZED,
    });

    // 5. Disabled user -> 403
    const freshAccess = createSignedJwt(
      {
        iss: issuer,
        sub: 'kc-sub-dave',
        aud: clientId,
        sid: 'kc-sid-dave-2',
        typ: 'Bearer',
        iat: now,
        exp: now + 300,
      },
      privatePem,
    );
    prisma.links.get(`${issuer}::kc-sub-dave`)!.ssoDisabled = true;
    await expect(iam.verifyExternalSsoBearer(freshAccess, ssoClient)).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      response: expect.objectContaining({ code: 'SSO_USER_DISABLED' }),
    });

    // 6. Controller GET /api/v1/auth/sso/verify-bearer returns 401 when missing header
    const controller = new IamController(iam, {} as never);
    await expect(
      controller.verifySsoBearer({ headers: {} } as unknown as ExpressRequest),
    ).rejects.toBeInstanceOf(HttpException);
  });

  it('disables all tenant links & revokes sessions on TENANT_DISABLED / APP_DETACHED, defaults OIDC scopes to openid profile email, and parses Keycloak application/x-www-form-urlencoded backchannel-logout over HTTP', async () => {
    // 1. Default scopes exclude Keycloak-rejected "groups"
    const ssoClient = createSsoClientFromEnv({
      OIDC_ISSUER: issuer,
      OIDC_CLIENT_ID: clientId,
    });
    expect(ssoClient).not.toBeNull();
    const authReq = await ssoClient!.createAuthorizationRequest();
    expect(new URL(authReq.url).searchParams.get('scope')).toBe('openid profile email');

    // 2. TENANT_DISABLED marks all links for tenantSlug disabled and revokes sessions
    const prisma = createInMemoryPrisma({
      users: [
        {
          id: 'u-eve',
          email: 'eve@cty-b.vn',
          name: 'Eve',
          role: 'ACCOUNTANT',
          status: 'ACTIVE',
          passwordHash: 'hash',
          departmentId: null,
        },
        {
          id: 'u-other',
          email: 'other@cty-c.vn',
          name: 'Other',
          role: 'EMPLOYEE',
          status: 'ACTIVE',
          passwordHash: 'hash',
          departmentId: null,
        },
      ],
      links: [
        {
          id: 'link-eve',
          issuer,
          subject: 'kc-sub-eve',
          userId: 'u-eve',
          tenantSlug: 'cty-b',
          lastEventVersion: 1n,
          ssoDisabled: false,
        },
        {
          id: 'link-other',
          issuer: 'http://localhost:8180/realms/cty-c',
          subject: 'kc-sub-other',
          userId: 'u-other',
          tenantSlug: 'cty-c',
          lastEventVersion: 1n,
          ssoDisabled: false,
        },
      ],
    });
    const sessions = new SessionStoreService();
    const iam = new IamService(prisma as never, sessions);
    await iam.completeSsoLoginByIdentity(
      { issuer, subject: 'kc-sub-eve', ssoSid: 'kc-sid-eve-1', tenantSlug: 'cty-b' },
      createMockRes(),
      true,
      null,
    );

    const tenantDisabledRes = await iam.applySsoLifecycleEvent({
      eventId: 'evt-tenant-disabled-1',
      eventType: 'TENANT_DISABLED',
      eventVersion: 100,
      tenantSlug: 'cty-b',
    });
    expect(tenantDisabledRes).toBe('PROCESSED');
    expect(prisma.links.get(`${issuer}::kc-sub-eve`)?.tenantDisabled).toBe(true);
    expect(prisma.links.get('http://localhost:8180/realms/cty-c::kc-sub-other')?.tenantDisabled).toBeFalsy();
    expect(prisma.refreshTokens.every((rt) => rt.revokedAt !== null)).toBe(true);

    // 3. Real NestJS Express HTTP pipeline with applyHttpHardening + global ValidationPipe
    //    accepts Keycloak application/x-www-form-urlencoded POST /api/v1/auth/sso/backchannel-logout
    prisma.links.get(`${issuer}::kc-sub-eve`)!.tenantDisabled = false;
    const moduleRef = await Test.createTestingModule({
      controllers: [IamController],
      providers: [
        { provide: IamService, useValue: iam },
        { provide: LoginRateLimiter, useValue: {} },
      ],
    }).compile();

    const app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
    applyHttpHardening(app);
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    try {
      const now = Math.floor(Date.now() / 1000);
      const formLogoutToken = createSignedJwt(
        {
          iss: issuer,
          sub: 'kc-sub-eve',
          sid: 'kc-sid-eve-http',
          aud: clientId,
          iat: now,
          exp: now + 120,
          jti: 'http-bcl-jti-1',
          events: { 'http://schemas.openid.net/event/backchannel-logout': {} },
        },
        privatePem,
      );

      const firstRes = await request(app.getHttpServer())
        .post('/api/v1/auth/sso/backchannel-logout')
        .set('Content-Type', 'application/x-www-form-urlencoded')
        .send(`logout_token=${encodeURIComponent(formLogoutToken)}`);

      expect(firstRes.status).toBe(200);
      expect(firstRes.body).toEqual({ ok: true, sub: 'kc-sub-eve', sid: 'kc-sid-eve-http' });
      expect(await sessions.isSsoSidRevoked('kc-sid-eve-http')).toBe(true);

      // Replay returns HTTP 400
      const replayRes = await request(app.getHttpServer())
        .post('/api/v1/auth/sso/backchannel-logout')
        .set('Content-Type', 'application/x-www-form-urlencoded')
        .send(`logout_token=${encodeURIComponent(formLogoutToken)}`);
      expect(replayRes.status).toBe(400);
      expect(replayRes.body).toMatchObject({ code: 'INVALID_LOGOUT_TOKEN' });

      // GET /api/v1/auth/sso/verify-bearer returns 200 for active link + valid aud
      const bearerToken = createSignedJwt(
        {
          iss: issuer,
          sub: 'kc-sub-eve',
          aud: clientId,
          sid: 'kc-sid-eve-active',
          typ: 'Bearer',
          iat: now + 5,
          exp: now + 300,
        },
        privatePem,
      );
      const bearerRes = await request(app.getHttpServer())
        .get('/api/v1/auth/sso/verify-bearer')
        .set('Authorization', `Bearer ${bearerToken}`);
      expect(bearerRes.status).toBe(200);
      expect(bearerRes.body).toMatchObject({
        userId: 'u-eve',
        role: 'ACCOUNTANT',
        issuer,
        subject: 'kc-sub-eve',
        email: 'eve@cty-b.vn',
      });
    } finally {
      await app.close();
    }
  });

  it('loads linked users via PrismaService.withIdentity for RLS compatibility, enforces email_verified on initial linking, sets both user and tenant GUCs, ignores APP_DETACHED for other apps, guards concurrent jti replays atomically, and configures AMQP safely', async () => {
    const executedSql: string[] = [];
    const prisma = createInMemoryPrisma({
      users: [
        {
          id: 'u-rls',
          email: 'rls@cty-b.vn',
          name: 'RLS User',
          role: 'MANAGER',
          status: 'ACTIVE',
          passwordHash: 'hash',
          departmentId: null,
        },
        {
          id: 'u-unverified',
          email: 'unverified@cty-b.vn',
          name: 'Unverified User',
          role: 'EMPLOYEE',
          status: 'ACTIVE',
          passwordHash: 'hash',
          departmentId: null,
        },
      ],
      links: [
        {
          id: 'link-rls',
          issuer,
          subject: 'kc-sub-rls',
          userId: 'u-rls',
          tenantSlug: 'cty-b',
          lastEventVersion: 1n,
          ssoDisabled: false,
        },
      ],
    });
    // Add tenantId & $executeRaw spy on base tx to verify setTxUserContext sets BOTH GUCs
    const baseTx = (prisma as unknown as { user: { findUnique: ReturnType<typeof vi.fn> } });
    (prisma as unknown as { $executeRaw: ReturnType<typeof vi.fn> }).$executeRaw = vi.fn(
      async (query: { strings?: readonly string[]; values?: readonly unknown[] }) => {
        executedSql.push(`${(query?.strings ?? []).join('?')}::${JSON.stringify(query?.values ?? [])}`);
        return 1;
      },
    );
    const origTransaction = prisma.$transaction;
    prisma.$transaction = vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      origTransaction(async (tx: unknown) =>
        fn({ ...(tx as Record<string, unknown>), $executeRaw: (prisma as unknown as { $executeRaw: unknown }).$executeRaw }),
      ),
    );
    // Ensure ssoIdentityLink.findUnique returns NO embedded user (simulating Postgres RLS hiding users without withIdentity)
    const origLinkFind = prisma.ssoIdentityLink.findUnique;
    prisma.ssoIdentityLink.findUnique = vi.fn(
      async (args: {
        where: { issuer_subject?: { issuer: string; subject: string } };
        include?: { user?: unknown };
      }) => {
        if (args.include) {
          // Under real Postgres RLS without SET LOCAL app.current_user_id, joining users fails / returns null user!
          throw new Error('RLS violation: must not include user before withIdentity');
        }
        return origLinkFind(args);
      },
    );

    const sessions = new SessionStoreService();
    const iam = new IamService(prisma as never, sessions);
    const ssoClient = new QSystemSsoClient({
      issuer,
      clientId,
      redirectUri: 'http://localhost:3000/api/auth/sso/callback',
      fetchImpl: createMockOidcFetch(),
    });

    // 1. Returning SSO login loads user via withIdentity (never joins users directly)
    prisma.withIdentity.mockClear();
    const returningLogin = await iam.completeSsoLoginByIdentity(
      { issuer, subject: 'kc-sub-rls', ssoSid: 'sid-rls-1', tenantSlug: 'cty-b' },
      createMockRes(),
      true,
      null,
    );
    expect(returningLogin.userId).toBe('u-rls');
    expect(prisma.withIdentity).toHaveBeenCalledWith('u-rls', expect.any(Function));

    // 2. verifyExternalSsoBearer loads user via withIdentity (never joins users directly)
    prisma.withIdentity.mockClear();
    const now = Math.floor(Date.now() / 1000);
    const bearer = createSignedJwt(
      { iss: issuer, sub: 'kc-sub-rls', aud: clientId, sid: 'sid-rls-2', typ: 'Bearer', iat: now, exp: now + 300 },
      privatePem,
    );
    const verified = await iam.verifyExternalSsoBearer(bearer, ssoClient);
    expect(verified.userId).toBe('u-rls');
    expect(prisma.withIdentity).toHaveBeenCalledWith('u-rls', expect.any(Function));

    // 3. Refuses initial email-based linking when emailVerified === false (403 SSO_EMAIL_UNVERIFIED)
    await expect(
      iam.completeSsoLoginByIdentity(
        {
          issuer,
          subject: 'kc-sub-unverified-new',
          email: 'unverified@cty-b.vn',
          emailVerified: false,
          tenantSlug: 'cty-b',
        },
        createMockRes(),
        true,
        null,
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      response: expect.objectContaining({ code: 'SSO_EMAIL_UNVERIFIED' }),
    });
    expect(prisma.links.has(`${issuer}::kc-sub-unverified-new`)).toBe(false);

    // 4. setTxUserContext sets BOTH app.current_user_id AND app.current_tenant_id on lifecycle USER_UPDATED
    executedSql.length = 0;
    await iam.applySsoLifecycleEvent({
      eventId: 'evt-rls-update-2',
      eventType: 'USER_UPDATED',
      eventVersion: 2,
      tenantSlug: 'cty-b',
      issuer,
      subject: 'kc-sub-rls',
      payload: { fullName: 'RLS Updated' },
    });
    expect(executedSql.some((s) => s.includes('app.current_user_id'))).toBe(true);
    expect(executedSql.some((s) => s.includes('app.current_tenant_id'))).toBe(true);
    expect(baseTx.user.findUnique).toHaveBeenCalled();

    // 5. APP_DETACHED for another app (demo-crm) MUST NOT disable QSystem links or revoke QSystem sessions
    const otherAppDetach = await iam.applySsoLifecycleEvent({
      eventId: 'evt-detach-demo-crm',
      eventType: 'APP_DETACHED',
      eventVersion: 3,
      tenantSlug: 'cty-b',
      subject: 'demo-crm',
      payload: { clientId: 'demo-crm', applicationId: '99999999-9999-4999-8999-999999999999' },
    });
    expect(otherAppDetach).toBe('PROCESSED');
    expect(prisma.links.get(`${issuer}::kc-sub-rls`)?.ssoDisabled).toBe(false);
    expect(prisma.refreshTokens.some((rt) => rt.userId === 'u-rls' && rt.revokedAt === null)).toBe(true);

    // APP_DETACHED targeting QSystem DOES mark appDetached=true and revoke QSystem sessions
    const qsystemDetach = await iam.applySsoLifecycleEvent({
      eventId: 'evt-detach-qsystem',
      eventType: 'APP_DETACHED',
      eventVersion: 4,
      tenantSlug: 'cty-b',
      subject: clientId,
      payload: { clientId, applicationId: process.env.SSO_APP_ID },
    });
    expect(qsystemDetach).toBe('PROCESSED');
    expect(prisma.links.get(`${issuer}::kc-sub-rls`)?.appDetached).toBe(true);
    expect(prisma.refreshTokens.every((rt) => rt.revokedAt !== null)).toBe(true);

    // 6. Concurrent Promise.all tryConsumeLogoutJti allows strictly 1 of 2 calls to succeed (both fallback and CacheService)
    const [firstAttempt, secondAttempt] = await Promise.all([
      sessions.tryConsumeLogoutJti('concurrent-jti-1'),
      sessions.tryConsumeLogoutJti('concurrent-jti-1'),
    ]);
    expect([firstAttempt, secondAttempt].filter(Boolean)).toHaveLength(1);

    const cache = new CacheService();
    const cachedSessions = new SessionStoreService(cache);
    const [c1, c2] = await Promise.all([
      cachedSessions.tryConsumeLogoutJti('concurrent-jti-cache-1'),
      cachedSessions.tryConsumeLogoutJti('concurrent-jti-cache-1'),
    ]);
    expect([c1, c2].filter(Boolean)).toHaveLength(1);

    // 7. SsoLifecycleConsumer.onModuleInit attaches error/close listeners, uses ConfirmChannel, sets prefetch(10), and does NOT assertQueue(sso.ack.queue)
    process.env.SSO_RABBITMQ_URL = 'amqp://guest:guest@localhost:5672';
    const connOn = vi.fn();
    const chOn = vi.fn();
    const assertExchange = vi.fn(async () => undefined);
    const assertQueue = vi.fn(async () => undefined);
    const bindQueue = vi.fn(async () => undefined);
    const prefetch = vi.fn(async () => undefined);
    const consume = vi.fn(async () => undefined);
    const close = vi.fn(async () => undefined);
    const waitForConfirms = vi.fn(async () => undefined);
    const fakeChannel = {
      on: chOn,
      assertExchange,
      assertQueue,
      bindQueue,
      prefetch,
      consume,
      close,
      waitForConfirms,
    };
    const fakeConn = {
      on: connOn,
      createConfirmChannel: vi.fn(async () => fakeChannel),
      close,
    };
    vi.spyOn(amqplib, 'connect').mockResolvedValueOnce(fakeConn as never);

    const consumer = new SsoLifecycleConsumer(iam);
    await consumer.onModuleInit();
    expect(fakeConn.createConfirmChannel).toHaveBeenCalledTimes(1);
    expect(connOn).toHaveBeenCalledWith('error', expect.any(Function));
    expect(connOn).toHaveBeenCalledWith('close', expect.any(Function));
    expect(chOn).toHaveBeenCalledWith('error', expect.any(Function));
    expect(chOn).toHaveBeenCalledWith('close', expect.any(Function));
    expect(prefetch).toHaveBeenCalledWith(10);
    expect(assertQueue).not.toHaveBeenCalledWith(SSO_ACK_QUEUE, expect.anything());
    await consumer.onModuleDestroy();
  });

  it('prevents USER_ENABLED from reversing TENANT_DISABLED or APP_DETACHED (Important #1)', async () => {
    const prisma = createInMemoryPrisma({
      users: [
        {
          id: 'u-lock',
          email: 'lock@cty-b.vn',
          name: 'Locked User',
          role: 'EMPLOYEE',
          status: 'ACTIVE',
          passwordHash: 'hash',
          departmentId: null,
        },
      ],
      links: [
        {
          id: 'link-lock',
          issuer,
          subject: 'kc-sub-lock',
          userId: 'u-lock',
          tenantSlug: 'cty-b',
          lastEventVersion: 1n,
          ssoDisabled: false,
          tenantDisabled: false,
          appDetached: false,
        },
      ],
    });
    const sessions = new SessionStoreService();
    const iam = new IamService(prisma as never, sessions);
    const ssoClient = new QSystemSsoClient({
      issuer,
      clientId,
      redirectUri: 'http://localhost:3000/api/auth/sso/callback',
      fetchImpl: createMockOidcFetch(),
    });
    const futureIat = Math.floor(Date.now() / 1000) + 5;
    const freshBearer = createSignedJwt(
      { iss: issuer, sub: 'kc-sub-lock', aud: clientId, sid: 'sid-lock-1', typ: 'Bearer', iat: futureIat, exp: futureIat + 300 },
      privatePem,
    );

    // 1. TENANT_DISABLED followed by USER_ENABLED MUST still deny with 403 SSO_TENANT_DISABLED
    await iam.applySsoLifecycleEvent({
      eventId: 'evt-td-1',
      eventType: 'TENANT_DISABLED',
      eventVersion: 2,
      tenantSlug: 'cty-b',
    });
    await iam.applySsoLifecycleEvent({
      eventId: 'evt-ue-after-td',
      eventType: 'USER_ENABLED',
      eventVersion: 3,
      tenantSlug: 'cty-b',
      issuer,
      subject: 'kc-sub-lock',
    });
    await expect(iam.verifyExternalSsoBearer(freshBearer, ssoClient)).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      response: expect.objectContaining({ code: 'SSO_TENANT_DISABLED' }),
    });
    await expect(
      iam.completeSsoLoginByIdentity({ issuer, subject: 'kc-sub-lock', tenantSlug: 'cty-b' }, createMockRes()),
    ).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      response: expect.objectContaining({ code: 'SSO_TENANT_DISABLED' }),
    });

    // TENANT_ENABLED clears tenantDisabled
    await iam.applySsoLifecycleEvent({
      eventId: 'evt-te-1',
      eventType: 'TENANT_ENABLED',
      eventVersion: 4,
      tenantSlug: 'cty-b',
    });
    await expect(iam.verifyExternalSsoBearer(freshBearer, ssoClient)).resolves.toMatchObject({ userId: 'u-lock' });

    // 2. APP_DETACHED followed by USER_ENABLED MUST still deny with 403 SSO_APP_DETACHED
    await iam.applySsoLifecycleEvent({
      eventId: 'evt-ad-1',
      eventType: 'APP_DETACHED',
      eventVersion: 5,
      tenantSlug: 'cty-b',
      subject: clientId,
      payload: { clientId, applicationId: process.env.SSO_APP_ID },
    });
    await iam.applySsoLifecycleEvent({
      eventId: 'evt-ue-after-ad',
      eventType: 'USER_ENABLED',
      eventVersion: 6,
      tenantSlug: 'cty-b',
      issuer,
      subject: 'kc-sub-lock',
    });
    await expect(iam.verifyExternalSsoBearer(freshBearer, ssoClient)).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      response: expect.objectContaining({ code: 'SSO_APP_DETACHED' }),
    });
    await expect(
      iam.completeSsoLoginByIdentity({ issuer, subject: 'kc-sub-lock', tenantSlug: 'cty-b' }, createMockRes()),
    ).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      response: expect.objectContaining({ code: 'SSO_APP_DETACHED' }),
    });
  });

  it('rejects logout_token as Bearer (Important #3), resolves multi-tenant RLS via auth_user_tenant_lookup and blocks JIT auto-grant (Important #4), requires emailVerified===true and transactional ACTIVE USER_CREATED lookup (Important #5)', async () => {
    const queryRawCalls: Array<{ sql: string; values: unknown[] }> = [];
    const executeRawCalls: Array<{ sql: string; values: unknown[] }> = [];

    const prisma = createInMemoryPrisma({
      users: [
        {
          id: 'u-tenant-b',
          email: 'tb@cty-b.vn',
          name: 'Tenant B User',
          role: 'EMPLOYEE',
          status: 'ACTIVE',
          passwordHash: 'hash',
          departmentId: null,
          tenantId: 'tenant-b',
        },
        {
          id: 'u-tenant-c',
          email: 'tc@cty-b.vn',
          name: 'Tenant C User',
          role: 'MANAGER',
          status: 'ACTIVE',
          passwordHash: 'hash',
          departmentId: null,
          tenantId: 'tenant-c',
        },
        {
          id: 'u-suspended',
          email: 'suspended@cty-b.vn',
          name: 'Suspended User',
          role: 'EMPLOYEE',
          status: 'SUSPENDED',
          passwordHash: 'hash',
          departmentId: null,
          tenantId: 'tenant-b',
        },
        {
          id: 'u-omit-ev',
          email: 'omitted@cty-b.vn',
          name: 'Omitted EV',
          role: 'EMPLOYEE',
          status: 'ACTIVE',
          passwordHash: 'hash',
          departmentId: null,
          tenantId: 'tenant-b',
        },
      ],
      links: [
        {
          id: 'link-tb',
          issuer,
          subject: 'kc-sub-tb',
          userId: 'u-tenant-b',
          tenantSlug: 'cty-b',
          lastEventVersion: 1n,
          ssoDisabled: false,
        },
        {
          id: 'link-tc',
          issuer,
          subject: 'kc-sub-tc',
          userId: 'u-tenant-c',
          tenantSlug: 'cty-b',
          lastEventVersion: 1n,
          ssoDisabled: false,
        },
      ],
    });

    const mockQueryRaw = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join('?');
      queryRawCalls.push({ sql, values });
      if (sql.includes('auth_user_tenant_lookup')) {
        const uid = String(values[0]);
        const u = prisma.users.get(uid);
        return u ? [{ tenant_id: u.tenantId ?? 'qsystem-default' }] : [];
      }
      if (sql.includes('auth_user_lookup')) {
        const email = String(values[0]).toLowerCase();
        for (const u of prisma.users.values()) {
          if (u.email.toLowerCase() === email) {
            return [{ id: u.id, password_hash: u.passwordHash, role: u.role, department_id: u.departmentId, status: u.status }];
          }
        }
        return [];
      }
      return [];
    });

    const mockExecuteRaw = vi.fn(async (query: { strings?: readonly string[]; values?: readonly unknown[] }) => {
      executeRawCalls.push({
        sql: (query?.strings ?? []).join('?'),
        values: [...(query?.values ?? [])],
      });
      return 1;
    });

    const origTx = prisma.$transaction;
    prisma.$transaction = vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      origTx(async (tx: unknown) =>
        fn({
          ...(tx as Record<string, unknown>),
          $queryRaw: mockQueryRaw,
          $executeRaw: mockExecuteRaw,
        }),
      ),
    );

    const sessions = new SessionStoreService();
    const iam = new IamService(prisma as never, sessions);
    const ssoClient = new QSystemSsoClient({
      issuer,
      clientId,
      redirectUri: 'http://localhost:3000/api/auth/sso/callback',
      fetchImpl: createMockOidcFetch(),
    });

    // 1. Important #3: valid RS256 RFC 8962 logout_token rejected as Bearer with 401
    const now = Math.floor(Date.now() / 1000);
    const logoutToken = createSignedJwt(
      {
        iss: issuer,
        sub: 'kc-sub-tb',
        sid: 'sid-logout-bearer',
        aud: clientId,
        iat: now,
        exp: now + 120,
        jti: 'jti-bcl-bearer-1',
        events: { 'http://schemas.openid.net/event/backchannel-logout': {} },
      },
      privatePem,
      'kc-key-1',
      { typ: 'logout+jwt' },
    );
    await expect(iam.verifyExternalSsoBearer(logoutToken, ssoClient)).rejects.toMatchObject({
      status: HttpStatus.UNAUTHORIZED,
      response: expect.objectContaining({ code: 'TOKEN_SUBSTITUTION' }),
    });

    // 2. Important #4: multi-tenant TENANT_DISABLED resolves each user's real tenant_id via auth_user_tenant_lookup BEFORE setting app.current_tenant_id
    queryRawCalls.length = 0;
    executeRawCalls.length = 0;
    await iam.applySsoLifecycleEvent({
      eventId: 'evt-multi-tenant-disable',
      eventType: 'TENANT_DISABLED',
      eventVersion: 10,
      tenantSlug: 'cty-b',
    });
    expect(queryRawCalls.some((q) => q.sql.includes('auth_user_tenant_lookup') && q.values[0] === 'u-tenant-b')).toBe(true);
    expect(queryRawCalls.some((q) => q.sql.includes('auth_user_tenant_lookup') && q.values[0] === 'u-tenant-c')).toBe(true);
    expect(executeRawCalls.some((q) => q.sql.includes('app.current_tenant_id') && q.values.includes('tenant-b'))).toBe(true);
    expect(executeRawCalls.some((q) => q.sql.includes('app.current_tenant_id') && q.values.includes('tenant-c'))).toBe(true);

    // 3. Important #4: PrismaService.withIdentity(bareId) resolves non-default tenant_id via auth_user_tenant_lookup BEFORE tx.user.findUnique
    const prismaSvc = new PrismaService();
    const withIdCalls: string[] = [];
    const fakeWithIdTx = {
      $queryRaw: vi.fn(async () => {
        withIdCalls.push('queryRaw:auth_user_tenant_lookup');
        return [{ tenant_id: 'tenant-non-default' }];
      }),
      $executeRaw: vi.fn(async (q: { values?: readonly unknown[] }) => {
        withIdCalls.push(`executeRaw:${JSON.stringify(q?.values ?? [])}`);
        return 1;
      }),
      user: {
        findUnique: vi.fn(async () => {
          withIdCalls.push('user.findUnique');
          return { role: 'MANAGER', departmentId: null, tenantId: 'tenant-non-default', managedDepartments: [] };
        }),
      },
    };
    (prismaSvc as unknown as { $transaction: unknown }).$transaction = vi.fn(
      async (fn: (tx: unknown) => Promise<unknown>) => fn(fakeWithIdTx),
    );
    await prismaSvc.withIdentity('u-non-default', async () => 'ok');
    expect(withIdCalls[0]).toBe('queryRaw:auth_user_tenant_lookup');
    expect(withIdCalls[1]).toContain('tenant-non-default');
    expect(withIdCalls[2]).toBe('user.findUnique');

    // 4. Important #4: completeSsoLoginByIdentity never creates ACTIVE EMPLOYEE even if SSO_JIT_PROVISIONING=true
    process.env.SSO_JIT_PROVISIONING = 'true';
    await expect(
      iam.completeSsoLoginByIdentity(
        {
          issuer,
          subject: 'kc-sub-jit-attempt',
          email: 'nobody@cty-b.vn',
          emailVerified: true,
          tenantSlug: 'cty-b',
        },
        createMockRes(),
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      response: expect.objectContaining({ code: 'SSO_USER_NOT_GRANTED' }),
    });

    // 5. Important #5: omitted/undefined emailVerified MUST reject initial email linking with 403 SSO_EMAIL_UNVERIFIED
    await expect(
      iam.completeSsoLoginByIdentity(
        {
          issuer,
          subject: 'kc-sub-omitted-ev',
          email: 'omitted@cty-b.vn',
          tenantSlug: 'cty-b',
        },
        createMockRes(),
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      response: expect.objectContaining({ code: 'SSO_EMAIL_UNVERIFIED' }),
    });
    expect(prisma.links.has(`${issuer}::kc-sub-omitted-ev`)).toBe(false);

    // 6. Important #5: USER_CREATED queries auth_user_lookup INSIDE tx.$queryRaw and honors user status
    prisma.lookupIdentity.mockClear();
    queryRawCalls.length = 0;
    await iam.applySsoLifecycleEvent({
      eventId: 'evt-uc-active',
      eventType: 'USER_CREATED',
      eventVersion: 1,
      tenantSlug: 'cty-b',
      issuer,
      subject: 'kc-sub-uc-active',
      payload: { email: 'omitted@cty-b.vn' },
    });
    expect(prisma.lookupIdentity).not.toHaveBeenCalled();
    expect(queryRawCalls.some((q) => q.sql.includes('auth_user_lookup') && q.values[0] === 'omitted@cty-b.vn')).toBe(true);
    expect(prisma.links.get(`${issuer}::kc-sub-uc-active`)?.ssoDisabled).toBe(false);

    await iam.applySsoLifecycleEvent({
      eventId: 'evt-uc-suspended',
      eventType: 'USER_CREATED',
      eventVersion: 1,
      tenantSlug: 'cty-b',
      issuer,
      subject: 'kc-sub-uc-suspended',
      payload: { email: 'suspended@cty-b.vn' },
    });
    expect(prisma.links.get(`${issuer}::kc-sub-uc-suspended`)?.ssoDisabled).toBe(true);
  });

  it('handles concurrent P2002 duplicate events cleanly, confirms ACK before inbound ack, handles reconnect timer cleanup (Important #7), and fails closed on Redis outage for SSO security keys (Important #8)', async () => {
    const prisma = createInMemoryPrisma();
    const sessions = new SessionStoreService();
    const iam = new IamService(prisma as never, sessions);

    // 1. Concurrent P2002 on ssoProcessedEvent.create returns IGNORED_DUPLICATE instead of throwing
    prisma.ssoProcessedEvent.create.mockRejectedValueOnce(
      Object.assign(new Error('Unique constraint failed on event_id'), { code: 'P2002' }),
    );
    const p2002Outcome = await iam.applySsoLifecycleEvent({
      eventId: 'evt-concurrent-dup-1',
      eventType: 'USER_CREATED',
      eventVersion: 1,
      tenantSlug: 'cty-b',
      issuer,
      subject: 'kc-sub-dup',
      payload: {},
    });
    expect(p2002Outcome).toBe('IGNORED_DUPLICATE');

    // 2. SsoLifecycleConsumer awaits broker confirm callback strictly BEFORE calling channel.ack(msg)
    const consumer = new SsoLifecycleConsumer(iam);
    const order: string[] = [];
    const confirmChannel = {
      waitForConfirms: vi.fn(async () => undefined),
      sendToQueue: vi.fn((_q: string, _buf: Buffer, _opts: unknown, cb?: (err: unknown) => void) => {
        order.push('sendToQueue');
        setTimeout(() => {
          order.push('brokerConfirm');
          cb?.(null);
        }, 10);
        return true;
      }),
      ack: vi.fn(() => {
        order.push('inboundAck');
      }),
      nack: vi.fn(),
    };
    const msg1 = {
      content: Buffer.from('{}', 'utf8'),
      properties: {
        messageId: 'evt-confirm-1',
        headers: { eventId: 'evt-confirm-1', tenantSlug: 'cty-b', issuer, eventType: 'USER_CREATED', eventVersion: 1, subject: 'sub-1' },
      },
    };
    await consumer.handleMessage(confirmChannel as never, msg1 as never);
    expect(order).toEqual(['sendToQueue', 'brokerConfirm', 'inboundAck']);
    expect(confirmChannel.nack).not.toHaveBeenCalled();

    // If broker rejects ACK publish confirm, consumer MUST NACK and NOT inbound ack
    const failingConfirmChannel = {
      waitForConfirms: vi.fn(async () => undefined),
      sendToQueue: vi.fn((_q: string, _buf: Buffer, _opts: unknown, cb?: (err: unknown) => void) => {
        cb?.(new Error('broker nacked ack publish'));
        return true;
      }),
      ack: vi.fn(),
      nack: vi.fn(),
    };
    const msg2 = {
      content: Buffer.from('{}', 'utf8'),
      properties: {
        messageId: 'evt-confirm-fail',
        headers: { eventId: 'evt-confirm-fail', tenantSlug: 'cty-b', issuer, eventType: 'USER_CREATED', eventVersion: 1, subject: 'sub-2' },
      },
    };
    await consumer.handleMessage(failingConfirmChannel as never, msg2 as never);
    expect(failingConfirmChannel.ack).not.toHaveBeenCalled();
    expect(failingConfirmChannel.nack).toHaveBeenCalledWith(msg2, false, false);

    // If SSO_APP_ID is unset, skip publishing broken null-applicationId ACK and still ACK inbound msg cleanly
    const prevAppId = process.env.SSO_APP_ID;
    delete process.env.SSO_APP_ID;
    const noAppIdChannel = {
      waitForConfirms: vi.fn(async () => undefined),
      sendToQueue: vi.fn(),
      ack: vi.fn(),
      nack: vi.fn(),
    };
    await consumer.handleMessage(noAppIdChannel as never, {
      content: Buffer.from('{}', 'utf8'),
      properties: {
        messageId: 'evt-no-appid',
        headers: { eventId: 'evt-no-appid', tenantSlug: 'cty-b', issuer, eventType: 'USER_CREATED', eventVersion: 1, subject: 'sub-3' },
      },
    } as never);
    expect(noAppIdChannel.sendToQueue).not.toHaveBeenCalled();
    expect(noAppIdChannel.ack).toHaveBeenCalledTimes(1);
    process.env.SSO_APP_ID = prevAppId;

    // Reconnect scheduling on connection close + clean timer cancellation on onModuleDestroy
    process.env.SSO_RABBITMQ_URL = 'amqp://guest:guest@localhost:5672';
    let onCloseHandler: (() => void) | undefined;
    const fakeCh = {
      on: vi.fn(),
      assertExchange: vi.fn(async () => undefined),
      assertQueue: vi.fn(async () => undefined),
      bindQueue: vi.fn(async () => undefined),
      prefetch: vi.fn(async () => undefined),
      consume: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
      waitForConfirms: vi.fn(async () => undefined),
    };
    const fakeConn = {
      on: vi.fn((ev: string, fn: () => void) => {
        if (ev === 'close') onCloseHandler = fn;
      }),
      createConfirmChannel: vi.fn(async () => fakeCh),
      close: vi.fn(async () => undefined),
    };
    vi.spyOn(amqplib, 'connect').mockResolvedValueOnce(fakeConn as never);
    await consumer.onModuleInit();
    expect(onCloseHandler).toBeTypeOf('function');
    onCloseHandler!(); // triggers scheduleReconnect timer
    await consumer.onModuleDestroy(); // must clear timer cleanly without throwing

    // 3. Important #8: When Redis is configured and fails, security-critical SSO keys MUST fail closed with 503
    const cache = new CacheService();
    const brokenRedis = {
      get: vi.fn(async () => {
        throw new Error('ECONNREFUSED Redis down');
      }),
      set: vi.fn(async () => {
        throw new Error('ECONNREFUSED Redis down');
      }),
      del: vi.fn(async () => 0),
      quit: vi.fn(async () => 'OK'),
    };
    (cache as unknown as { redis: unknown }).redis = brokenRedis;
    const failClosedSessions = new SessionStoreService(cache);

    await expect(failClosedSessions.tryConsumeLogoutJti('jti-redis-down')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(failClosedSessions.isSsoSidRevoked('sid-redis-down')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(failClosedSessions.isUserRevokedBefore('u-redis-down', Date.now())).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(failClosedSessions.isSessionRevoked('sid-redis-down', 'u-redis-down', Date.now())).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(failClosedSessions.revokeSsoSid('sid-redis-down')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );

    // Lazy-connected Redis (status === 'wait') connects cleanly on first failClosed call instead of spurious 503
    const lazyCache = new CacheService();
    const lazyRedis = {
      status: 'wait',
      connect: vi.fn(async () => {
        lazyRedis.status = 'ready';
      }),
      get: vi.fn(async () => null),
      set: vi.fn(async () => 'OK'),
      del: vi.fn(async () => 0),
      quit: vi.fn(async () => 'OK'),
    };
    (lazyCache as unknown as { redis: unknown }).redis = lazyRedis;
    const lazySessions = new SessionStoreService(lazyCache);
    expect(await lazySessions.isSsoSidRevoked('sid-lazy-ok')).toBe(false);
    expect(lazyRedis.connect).toHaveBeenCalledTimes(1);
    expect(await lazySessions.tryConsumeLogoutJti('jti-lazy-ok')).toBe(true);
  });

  it('SsoEntitlementService persists snapshots durably across cold-start and fails closed on unmatched users, READ_ONLY, and missing cold-start cache', async () => {
    const prevEnv = {
      SSO_MANAGEMENT_API_URL: process.env.SSO_MANAGEMENT_API_URL,
      SSO_HRM_TOKEN_URL: process.env.SSO_HRM_TOKEN_URL,
      SSO_HRM_CLIENT_SECRET: process.env.SSO_HRM_CLIENT_SECRET,
      SSO_HRM_HMAC_SECRET: process.env.SSO_HRM_HMAC_SECRET,
      SSO_TENANT_SLUG: process.env.SSO_TENANT_SLUG,
    };
    process.env.SSO_MANAGEMENT_API_URL = 'http://sso-management-api:8081';
    process.env.SSO_HRM_TOKEN_URL = 'http://sso-keycloak:8080/realms/platform/protocol/openid-connect/token';
    process.env.SSO_HRM_CLIENT_SECRET = 'test-client-secret';
    process.env.SSO_HRM_HMAC_SECRET = 'test-hmac-secret';
    process.env.SSO_TENANT_SLUG = 'cty-b';

    try {
      let persistedJson: unknown = null;
      const mockPrisma = {
        $queryRaw: vi.fn(async (strings: TemplateStringsArray) => {
          const sql = strings.join(' ');
          if (sql.includes('sso_entitlement_sync_user')) {
            return [{ sso_entitlement_sync_user: 'local-emp-1' }];
          }
          if (sql.includes('sso_entitlement_load_snapshot')) {
            return [{ sso_entitlement_load_snapshot: persistedJson }];
          }
          return [];
        }),
        $executeRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
          const sql = strings.join(' ');
          if (sql.includes('sso_entitlement_save_snapshot')) {
            persistedJson = JSON.parse(String(values[2]));
          }
          return 1;
        }),
      };

      // 1. Cold-start with NO persisted snapshot and SSO configured -> MUST fail-closed 503 on module routes!
      const coldService = new SsoEntitlementService(mockPrisma as never);
      expect(() =>
        coldService.assertRequestAllowed('/crm/customers', { id: 'local-emp-1', role: 'EMPLOYEE' }, 'GET'),
      ).toThrowError(HttpException);
      try {
        coldService.assertRequestAllowed('/crm/customers', { id: 'local-emp-1', role: 'EMPLOYEE' }, 'GET');
      } catch (err) {
        expect((err as HttpException).getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
        expect((err as HttpException).getResponse()).toMatchObject({ code: 'ENTITLEMENT_SYNC_PENDING' });
      }
      // Exempt /me route still works during sync
      expect(() =>
        coldService.assertRequestAllowed('/me', { id: 'local-emp-1', role: 'EMPLOYEE' }, 'GET'),
      ).not.toThrow();

      // 2. Apply snapshot (qtask enabled, qcrm disabled, READ_ONLY active, user local-emp-1 granted qtask only)
      await coldService.applySnapshot({
        tenantId: 't-1',
        tenantSlug: 'cty-b',
        productCode: 'qsystem',
        governanceMode: 'SINGLE_APP_OWNER',
        activeProductCount: 1,
        productEnabled: true,
        enabledModules: ['qtask'],
        enabledFeatures: ['qtask.tasks'],
        commercial: {
          commercialStatus: 'READ_ONLY',
          seatLimit: 50,
          activeSeats: 10,
          seatWarning: false,
          expiresAt: '2026-01-01T00:00:00Z',
          gracePeriodDays: 7,
          graceEndsAt: '2026-01-08T00:00:00Z',
        },
        users: [
          {
            issuer: 'https://sso.qtsgroup.vn/realms/cty-b',
            subject: 'sub-emp-1',
            employeeCode: 'NV-01',
            email: 'emp1@cty-b.vn',
            fullName: 'Emp 1',
            status: 'ACTIVE',
            companyOwner: false,
            appAdmin: false,
            appRole: 'EMPLOYEE',
            effectiveModules: ['qtask'],
            effectiveFeatures: ['qtask.tasks'],
          },
        ],
      });
      expect(persistedJson).not.toBeNull();

      // 3. Simulate full process restart (brand-new instance) while SSO is offline -> hydrates from PostgreSQL!
      const restartedService = new SsoEntitlementService(mockPrisma as never);
      expect(await restartedService.loadPersistedSnapshot()).toBe(true);

      // Layer 0: READ_ONLY blocks POST /tasks with 403 SUBSCRIPTION_READ_ONLY, allows GET /tasks, exempts access-requests
      expect(() =>
        restartedService.assertRequestAllowed('/tasks', { id: 'local-emp-1', role: 'EMPLOYEE' }, 'GET'),
      ).not.toThrow();
      expect(() =>
        restartedService.assertRequestAllowed('/registry/access-requests', { id: 'local-emp-1', role: 'EMPLOYEE' }, 'POST'),
      ).not.toThrow();
      try {
        restartedService.assertRequestAllowed('/tasks', { id: 'local-emp-1', role: 'EMPLOYEE' }, 'POST');
        throw new Error('Expected READ_ONLY block');
      } catch (err) {
        expect((err as HttpException).getStatus()).toBe(HttpStatus.FORBIDDEN);
        expect((err as HttpException).getResponse()).toMatchObject({ code: 'SUBSCRIPTION_READ_ONLY' });
      }

      // Layer 1: Disabled module qcrm (both /api/v1/crm/* AND /org/crm/*) & qflow (/api/v1/workflow/*) blocked with 403 MODULE_NOT_ENTITLED
      for (const blockedPath of ['/api/v1/crm/customers', '/org/crm/customers', '/api/v1/workflow/requests']) {
        try {
          restartedService.assertRequestAllowed(blockedPath, { id: 'local-emp-1', role: 'EMPLOYEE' }, 'GET');
          throw new Error(`Expected MODULE_NOT_ENTITLED block for ${blockedPath}`);
        } catch (err) {
          expect((err as HttpException).getStatus()).toBe(HttpStatus.FORBIDDEN);
          expect((err as HttpException).getResponse()).toMatchObject({ code: 'MODULE_NOT_ENTITLED' });
        }
      }
      // /org/tasks maps to qtask (NOT qhrm!) so qtask-only employee can access /org/tasks
      expect(() =>
        restartedService.assertRequestAllowed('/org/tasks', { id: 'local-emp-1', role: 'EMPLOYEE' }, 'GET'),
      ).not.toThrow();

      // App-owned RBAC: active employees (even without per-user SSO grants) are NOT blocked by SSO;
      // QSystem's own internal policy engine governs per-user roles & permissions inside the tenant ceiling.
      expect(() =>
        restartedService.assertRequestAllowed('/tasks', { id: 'brand-new-unmatched-emp', role: 'EMPLOYEE' }, 'GET'),
      ).not.toThrow();

      // Account status enforcement: disabled users in SSO snapshot MUST still be blocked with 403 USER_DISABLED!
      await restartedService.applySnapshot({
        tenantId: 't-1',
        tenantSlug: 'cty-b',
        productCode: 'qsystem',
        governanceMode: 'SINGLE_APP_OWNER',
        activeProductCount: 1,
        productEnabled: true,
        enabledModules: ['qtask'],
        enabledFeatures: ['qtask.tasks'],
        commercial: null,
        users: [
          {
            issuer: 'https://sso.qtsgroup.vn/realms/cty-b',
            subject: 'sub-disabled-1',
            employeeCode: 'NV-99',
            email: 'disabled@cty-b.vn',
            fullName: 'Disabled User',
            status: 'DISABLED',
            companyOwner: false,
            appAdmin: false,
            appRole: 'EMPLOYEE',
            effectiveModules: [],
            effectiveFeatures: [],
          },
        ],
      });
      try {
        restartedService.assertRequestAllowed(
          '/tasks',
          { id: 'other-id', email: 'disabled@cty-b.vn', role: 'EMPLOYEE' } as never,
          'GET',
        );
        throw new Error('Expected USER_DISABLED block');
      } catch (err) {
        expect((err as HttpException).getStatus()).toBe(HttpStatus.FORBIDDEN);
        expect((err as HttpException).getResponse()).toMatchObject({ code: 'USER_DISABLED' });
      }
    } finally {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});
