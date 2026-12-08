import { createPublicKey, generateKeyPairSync } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { SignJWT, decodeProtectedHeader, importJWK, importPKCS8, jwtVerify, type KeyLike } from 'jose';
import type { JwksDocument, RsaJwk } from '@qsystem/sso-client';
import { SsoPrismaService } from '../prisma/sso-prisma.service';
import { SsoKmsService } from './kms.service';
import { generateOpaqueToken } from './hash';

export interface ActiveSigningKey {
  kid: string;
  privateKeyPem: string;
  publicJwk: RsaJwk;
  primary: boolean;
}

/**
 * Enterprise RS256 JWKS Service powered by `panva/jose` (P1.12) and `SsoKmsService` (P0.2):
 * - Private signing keys are ALWAYS encrypted via KMS/AES-256-GCM before persisting to PostgreSQL.
 * - All JWT signing & verification delegates strictly to `jose` (RS256 allowlist, anti-key-injection).
 */
@Injectable()
export class JwksService {
  private cachedKeys: ActiveSigningKey[] = [];
  private readonly signingKeyCache = new Map<string, KeyLike>();
  private readonly verifyKeyCache = new Map<string, KeyLike>();

  constructor(
    @Optional() @Inject(SsoPrismaService) private readonly prisma?: SsoPrismaService,
    @Optional() @Inject(SsoKmsService) private readonly kms?: SsoKmsService,
  ) {}

  private getKms(): SsoKmsService {
    return this.kms ?? new SsoKmsService();
  }

  private buildKeyFromPem(privateKeyPem: string, kid: string, primary = true): ActiveSigningKey {
    const publicKey = createPublicKey(privateKeyPem);
    const exported = publicKey.export({ format: 'jwk' }) as { kty: 'RSA'; n: string; e: string };
    return {
      kid,
      privateKeyPem,
      primary,
      publicJwk: {
        kty: 'RSA',
        use: 'sig',
        alg: 'RS256',
        kid,
        n: exported.n,
        e: exported.e,
      },
    };
  }

  private generateFreshKey(primary = true): ActiveSigningKey {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const kid = `qsystem-sso-${generateOpaqueToken(6)}`;
    return this.buildKeyFromPem(privateKeyPem, kid, primary);
  }

  private async persistEncryptedKey(key: ActiveSigningKey): Promise<void> {
    if (!this.prisma || process.env.SSO_SKIP_DB_CONNECT === 'true') return;
    const encryptedPem = await this.getKms().encrypt(key.privateKeyPem, `signing-key:${key.kid}`);
    await this.prisma.ssoSigningKey.create({
      data: {
        kid: key.kid,
        publicJwk: key.publicJwk as unknown as object,
        privateKeyPem: encryptedPem,
        primary: key.primary,
        active: true,
      },
    });
  }

  async ensureKeysLoaded(forceReload = false): Promise<ActiveSigningKey[]> {
    if (!forceReload && this.cachedKeys.length > 0) return this.cachedKeys;

    const envPem = process.env.SSO_SIGNING_PRIVATE_KEY_PEM?.trim();
    if (envPem && this.cachedKeys.length === 0) {
      const kid = process.env.SSO_SIGNING_KEY_ID?.trim() || 'qsystem-sso-env-k1';
      this.cachedKeys = [this.buildKeyFromPem(envPem.replace(/\\n/g, '\n'), kid, true)];
      return this.cachedKeys;
    }

    if (this.prisma && process.env.SSO_SKIP_DB_CONNECT !== 'true') {
      const dbKeys = await this.prisma.ssoSigningKey.findMany({
        where: { active: true },
        orderBy: [{ primary: 'desc' }, { createdAt: 'desc' }],
      });
      if (dbKeys.length > 0) {
        const kms = this.getKms();
        const loaded: ActiveSigningKey[] = [];
        for (const row of dbKeys) {
          const decryptedPem = await kms.decrypt(row.privateKeyPem, `signing-key:${row.kid}`);
          // Transparently upgrade legacy plaintext DB keys to encrypted at rest
          if (!kms.isEncrypted(row.privateKeyPem)) {
            const reEncrypted = await kms.encrypt(decryptedPem, `signing-key:${row.kid}`);
            await this.prisma.ssoSigningKey
              .update({ where: { id: row.id }, data: { privateKeyPem: reEncrypted } })
              .catch(() => undefined);
          }
          loaded.push({
            kid: row.kid,
            privateKeyPem: decryptedPem,
            publicJwk: row.publicJwk as unknown as RsaJwk,
            primary: row.primary,
          });
        }
        this.cachedKeys = loaded;
        return this.cachedKeys;
      }

      const fresh = this.generateFreshKey(true);
      await this.persistEncryptedKey(fresh);
      this.cachedKeys = [fresh];
      return this.cachedKeys;
    }

    if (this.cachedKeys.length === 0) {
      this.cachedKeys = [this.generateFreshKey(true)];
    }
    return this.cachedKeys;
  }

  async rotateKey(): Promise<{ newKid: string; activeKids: string[] }> {
    const existing = await this.ensureKeysLoaded();
    const fresh = this.generateFreshKey(true);

    if (this.prisma && process.env.SSO_SKIP_DB_CONNECT !== 'true') {
      await this.prisma.ssoSigningKey.updateMany({
        where: { active: true, primary: true },
        data: { primary: false },
      });
      await this.persistEncryptedKey(fresh);
    }

    this.signingKeyCache.clear();
    this.verifyKeyCache.clear();
    this.cachedKeys = [fresh, ...existing.map((k) => ({ ...k, primary: false }))];
    return {
      newKid: fresh.kid,
      activeKids: this.cachedKeys.map((k) => k.kid),
    };
  }

  async emergencyRotateKey(): Promise<{ newKid: string; retiredKids: string[] }> {
    const existing = await this.ensureKeysLoaded();
    const retiredKids = existing.map((k) => k.kid);
    const fresh = this.generateFreshKey(true);

    if (this.prisma && process.env.SSO_SKIP_DB_CONNECT !== 'true') {
      await this.prisma.ssoSigningKey.updateMany({
        where: { active: true },
        data: { active: false, primary: false, retiredAt: new Date() },
      });
      await this.persistEncryptedKey(fresh);
    }

    this.signingKeyCache.clear();
    this.verifyKeyCache.clear();
    this.cachedKeys = [fresh];
    return { newKid: fresh.kid, retiredKids };
  }

  async retireNonPrimaryKeys(): Promise<{ retiredKids: string[] }> {
    const existing = await this.ensureKeysLoaded();
    const retired = existing.filter((k) => !k.primary).map((k) => k.kid);
    if (this.prisma && process.env.SSO_SKIP_DB_CONNECT !== 'true') {
      await this.prisma.ssoSigningKey.updateMany({
        where: { active: true, primary: false },
        data: { active: false, retiredAt: new Date() },
      });
    }
    this.signingKeyCache.clear();
    this.verifyKeyCache.clear();
    this.cachedKeys = existing.filter((k) => k.primary);
    return { retiredKids: retired };
  }

  async getJwks(): Promise<JwksDocument> {
    const keys = await this.ensureKeysLoaded();
    return {
      keys: keys.map((k) => k.publicJwk),
    };
  }

  async signJwt(payload: Record<string, unknown>, typ = 'JWT'): Promise<string> {
    const keys = await this.ensureKeysLoaded();
    const active = keys.find((k) => k.primary) ?? keys[0];
    let privKey = this.signingKeyCache.get(active.kid);
    if (!privKey) {
      privKey = await importPKCS8(active.privateKeyPem, 'RS256');
      this.signingKeyCache.set(active.kid, privKey);
    }
    return new SignJWT(payload)
      .setProtectedHeader({ alg: 'RS256', typ, kid: active.kid })
      .sign(privKey);
  }

  async verifyToken<TPayload = Record<string, unknown>>(
    token: string,
    options?: {
      expectedIssuer?: string;
      expectedAudience?: string;
      expectedTyp?: string;
      clockToleranceSeconds?: number;
    },
  ): Promise<TPayload | null> {
    try {
      const header = decodeProtectedHeader(token) as Record<string, unknown>;
      if (header.alg !== 'RS256') return null;
      if ('jku' in header || 'x5u' in header || 'jwk' in header || 'x5c' in header) {
        return null;
      }
      if (options?.expectedTyp && header.typ !== options.expectedTyp) {
        return null;
      }
      const kid = typeof header.kid === 'string' ? header.kid : undefined;
      if (!kid) return null;

      const keys = await this.ensureKeysLoaded();
      const match = keys.find((k) => k.kid === kid);
      if (!match) return null;

      let pubKey = this.verifyKeyCache.get(kid);
      if (!pubKey) {
        const imported = await importJWK(match.publicJwk, 'RS256');
        pubKey = imported as KeyLike;
        this.verifyKeyCache.set(kid, pubKey);
      }

      const { payload } = await jwtVerify(token, pubKey, {
        algorithms: ['RS256'],
        issuer: options?.expectedIssuer,
        audience: options?.expectedAudience,
        clockTolerance: options?.clockToleranceSeconds ?? 30,
      });

      return payload as unknown as TPayload;
    } catch {
      return null;
    }
  }
}
