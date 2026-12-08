import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SsoPrismaService } from '../src/prisma/sso-prisma.service';
import { SsoKmsService } from '../src/crypto/kms.service';
import { JwksService } from '../src/crypto/jwks.service';
import { SsoAuditService } from '../src/audit/sso-audit.service';
import { SsoRedisService } from '../src/infrastructure/sso-redis.service';

const RUN_INTEGRATION = process.env.SSO_INTEGRATION_TEST === 'true';

describe.skipIf(!RUN_INTEGRATION)('SSO Real PostgreSQL & Redis Integration Suite (P0.7)', () => {
  let prisma: SsoPrismaService;
  let kms: SsoKmsService;
  let jwks: JwksService;
  let audit: SsoAuditService;
  let redis: SsoRedisService;

  beforeAll(async () => {
    process.env.SSO_SKIP_DB_CONNECT = 'false';
    process.env.SSO_MASTER_KEY = process.env.SSO_MASTER_KEY || 'integration-test-master-key-32bytes-minimum';
    prisma = new SsoPrismaService();
    await prisma.$connect();
    kms = new SsoKmsService();
    jwks = new JwksService(prisma, kms);
    audit = new SsoAuditService(prisma);
    redis = new SsoRedisService();
  });

  afterAll(async () => {
    await redis?.onModuleDestroy();
    await prisma?.$disconnect();
  });

  it('persists KMS-encrypted signing keys in PostgreSQL and rotates with zero plaintext PEM storage', async () => {
    await jwks.ensureKeysLoaded();
    const rotated = await jwks.rotateKey();
    expect(rotated.newKid).toBeTruthy();

    const dbKey = await prisma.ssoSigningKey.findUnique({ where: { kid: rotated.newKid } });
    expect(dbKey).not.toBeNull();
    expect(dbKey!.privateKeyPem.startsWith('enc:v1:')).toBe(true);
    expect(dbKey!.privateKeyPem).not.toContain('BEGIN PRIVATE KEY');

    const jwt = await jwks.signJwt({ sub: 'pg-test-user', iss: 'https://sso.test', exp: Math.floor(Date.now() / 1000) + 300 });
    const verified = await jwks.verifyToken<{ sub: string }>(jwt, { expectedIssuer: 'https://sso.test' });
    expect(verified?.sub).toBe('pg-test-user');
  });

  it('maintains a tamper-evident hash chain under concurrent PostgreSQL writes via pg_advisory_xact_lock', async () => {
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        audit.record({
          action: 'LOGIN_SUCCESS',
          tenantId: 'default',
          result: 'SUCCESS',
          metadata: { batchIndex: i },
        }),
      ),
    );
    const check = await audit.verifyIntegrity();
    expect(check.valid).toBe(true);
    expect(check.checked).toBeGreaterThanOrEqual(10);
  });

  it('stores single-use challenges and distributed rate-limit counters in Redis', async () => {
    expect(await redis.ping()).toBe(true);
    const key = `itest:${Date.now()}`;
    await redis.setJson(key, { hello: 'world' }, 30);
    const first = await redis.consumeJson<{ hello: string }>(key);
    const second = await redis.consumeJson<{ hello: string }>(key);
    expect(first?.hello).toBe('world');
    expect(second).toBeNull();

    const rlKey = `rl-itest:${Date.now()}`;
    expect(await redis.incrementRateLimit(rlKey, 30)).toBe(1);
    expect(await redis.incrementRateLimit(rlKey, 30)).toBe(2);
  });
});
