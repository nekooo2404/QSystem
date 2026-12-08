import { createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  base64UrlEncode,
  decodeJwt,
  verifyRs256Signature,
  type JwksDocument,
  type RsaJwk,
} from '@qsystem/sso-client';
import { SsoPrismaService } from '../prisma/sso-prisma.service';
import { generateOpaqueToken } from './hash';

export interface ActiveSigningKey {
  kid: string;
  privateKeyPem: string;
  publicJwk: RsaJwk;
  primary: boolean;
}

@Injectable()
export class JwksService {
  private cachedKeys: ActiveSigningKey[] = [];

  constructor(
    @Optional() @Inject(SsoPrismaService) private readonly prisma?: SsoPrismaService,
  ) {}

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
        this.cachedKeys = dbKeys.map((k) => ({
          kid: k.kid,
          privateKeyPem: k.privateKeyPem,
          publicJwk: k.publicJwk as unknown as RsaJwk,
          primary: k.primary,
        }));
        return this.cachedKeys;
      }

      const fresh = this.generateFreshKey(true);
      await this.prisma.ssoSigningKey.create({
        data: {
          kid: fresh.kid,
          publicJwk: fresh.publicJwk as unknown as object,
          privateKeyPem: fresh.privateKeyPem,
          primary: true,
          active: true,
        },
      });
      this.cachedKeys = [fresh];
      return this.cachedKeys;
    }

    if (this.cachedKeys.length === 0) {
      this.cachedKeys = [this.generateFreshKey(true)];
    }
    return this.cachedKeys;
  }

  /**
   * Standard zero-downtime key rotation (K1 -> K2):
   * Creates K2 as primary signing key while keeping K1 published in JWKS so in-flight tokens stay valid.
   */
  async rotateKey(): Promise<{ newKid: string; activeKids: string[] }> {
    const existing = await this.ensureKeysLoaded();
    const fresh = this.generateFreshKey(true);

    if (this.prisma && process.env.SSO_SKIP_DB_CONNECT !== 'true') {
      await this.prisma.ssoSigningKey.updateMany({
        where: { active: true, primary: true },
        data: { primary: false },
      });
      await this.prisma.ssoSigningKey.create({
        data: {
          kid: fresh.kid,
          publicJwk: fresh.publicJwk as unknown as object,
          privateKeyPem: fresh.privateKeyPem,
          primary: true,
          active: true,
        },
      });
    }

    this.cachedKeys = [
      fresh,
      ...existing.map((k) => ({ ...k, primary: false })),
    ];
    return {
      newKid: fresh.kid,
      activeKids: this.cachedKeys.map((k) => k.kid),
    };
  }

  /**
   * Emergency key rotation (compromised key):
   * Creates K2 as sole active key and IMMEDIATELY retires all previous keys.
   */
  async emergencyRotateKey(): Promise<{ newKid: string; retiredKids: string[] }> {
    const existing = await this.ensureKeysLoaded();
    const retiredKids = existing.map((k) => k.kid);
    const fresh = this.generateFreshKey(true);

    if (this.prisma && process.env.SSO_SKIP_DB_CONNECT !== 'true') {
      await this.prisma.ssoSigningKey.updateMany({
        where: { active: true },
        data: { active: false, primary: false, retiredAt: new Date() },
      });
      await this.prisma.ssoSigningKey.create({
        data: {
          kid: fresh.kid,
          publicJwk: fresh.publicJwk as unknown as object,
          privateKeyPem: fresh.privateKeyPem,
          primary: true,
          active: true,
        },
      });
    }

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
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ, kid: active.kid }));
    const body = base64UrlEncode(JSON.stringify(payload));
    const signingInput = `${header}.${body}`;
    const signature = sign('RSA-SHA256', Buffer.from(signingInput, 'utf8'), active.privateKeyPem);
    return `${signingInput}.${base64UrlEncode(signature)}`;
  }

  /**
   * Strict RFC 8725 / RFC 9068 token verification:
   * - Rejects non-RS256 (including alg=none, HS256 algorithm confusion)
   * - Rejects embedded jwk / jku / x5u header key-injection attacks
   * - Enforces expected `typ` (e.g. 'at+jwt' for API access tokens so ID tokens are rejected)
   * - Enforces iss, aud, exp, nbf
   */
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
      const decoded = decodeJwt<
        TPayload & { exp?: number; nbf?: number; iss?: string; aud?: string | string[] }
      >(token);
      const rawHeader = decoded.header as Record<string, unknown>;

      // Reject alg confusion & header key-injection
      if (decoded.header.alg !== 'RS256') return null;
      if ('jku' in rawHeader || 'x5u' in rawHeader || 'jwk' in rawHeader || 'x5c' in rawHeader) {
        return null;
      }
      if (options?.expectedTyp && decoded.header.typ !== options.expectedTyp) {
        return null;
      }

      const keys = await this.ensureKeysLoaded();
      const key = decoded.header.kid
        ? keys.find((k) => k.kid === decoded.header.kid)
        : undefined;
      if (!key) return null;
      if (!verifyRs256Signature(decoded, key.publicJwk)) return null;

      const now = Math.floor(Date.now() / 1000);
      const skew = options?.clockToleranceSeconds ?? 30;
      if (typeof decoded.payload.exp !== 'number' || decoded.payload.exp + skew < now) {
        return null;
      }
      if (typeof decoded.payload.nbf === 'number' && decoded.payload.nbf - skew > now) {
        return null;
      }
      if (options?.expectedIssuer && decoded.payload.iss !== options.expectedIssuer) {
        return null;
      }
      if (options?.expectedAudience) {
        const aud = decoded.payload.aud;
        const ok = Array.isArray(aud)
          ? aud.includes(options.expectedAudience)
          : aud === options.expectedAudience;
        if (!ok) return null;
      }

      return decoded.payload;
    } catch {
      return null;
    }
  }
}
