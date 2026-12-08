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
}

@Injectable()
export class JwksService {
  private cachedKeys: ActiveSigningKey[] = [];

  constructor(
    @Optional() @Inject(SsoPrismaService) private readonly prisma?: SsoPrismaService,
  ) {}

  private buildKeyFromPem(privateKeyPem: string, kid: string): ActiveSigningKey {
    const publicKey = createPublicKey(privateKeyPem);
    const exported = publicKey.export({ format: 'jwk' }) as { kty: 'RSA'; n: string; e: string };
    return {
      kid,
      privateKeyPem,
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

  private generateFreshKey(): ActiveSigningKey {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const kid = `qsystem-sso-${generateOpaqueToken(6)}`;
    return this.buildKeyFromPem(privateKeyPem, kid);
  }

  async ensureKeysLoaded(): Promise<ActiveSigningKey[]> {
    if (this.cachedKeys.length > 0) return this.cachedKeys;

    const envPem = process.env.SSO_SIGNING_PRIVATE_KEY_PEM?.trim();
    if (envPem) {
      const kid = process.env.SSO_SIGNING_KEY_ID?.trim() || 'qsystem-sso-env-k1';
      this.cachedKeys = [this.buildKeyFromPem(envPem.replace(/\\n/g, '\n'), kid)];
      return this.cachedKeys;
    }

    if (this.prisma && process.env.SSO_SKIP_DB_CONNECT !== 'true') {
      const dbKeys = await this.prisma.ssoSigningKey.findMany({
        where: { active: true },
        orderBy: { createdAt: 'desc' },
      });
      if (dbKeys.length > 0) {
        this.cachedKeys = dbKeys.map((k) => ({
          kid: k.kid,
          privateKeyPem: k.privateKeyPem,
          publicJwk: k.publicJwk as unknown as RsaJwk,
        }));
        return this.cachedKeys;
      }

      const fresh = this.generateFreshKey();
      await this.prisma.ssoSigningKey.create({
        data: {
          kid: fresh.kid,
          publicJwk: fresh.publicJwk as unknown as object,
          privateKeyPem: fresh.privateKeyPem,
          active: true,
        },
      });
      this.cachedKeys = [fresh];
      return this.cachedKeys;
    }

    this.cachedKeys = [this.generateFreshKey()];
    return this.cachedKeys;
  }

  async getJwks(): Promise<JwksDocument> {
    const keys = await this.ensureKeysLoaded();
    return {
      keys: keys.map((k) => k.publicJwk),
    };
  }

  async signJwt(payload: Record<string, unknown>, typ = 'JWT'): Promise<string> {
    const [active] = await this.ensureKeysLoaded();
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ, kid: active.kid }));
    const body = base64UrlEncode(JSON.stringify(payload));
    const signingInput = `${header}.${body}`;
    const signature = sign('RSA-SHA256', Buffer.from(signingInput, 'utf8'), active.privateKeyPem);
    return `${signingInput}.${base64UrlEncode(signature)}`;
  }

  async verifyToken<TPayload = Record<string, unknown>>(token: string): Promise<TPayload | null> {
    try {
      const decoded = decodeJwt<TPayload & { exp?: number }>(token);
      const keys = await this.ensureKeysLoaded();
      const key = decoded.header.kid
        ? keys.find((k) => k.kid === decoded.header.kid)
        : keys[0];
      if (!key) return null;
      if (!verifyRs256Signature(decoded, key.publicJwk)) return null;
      const now = Math.floor(Date.now() / 1000);
      if (typeof decoded.payload.exp === 'number' && decoded.payload.exp < now) {
        return null;
      }
      return decoded.payload;
    } catch {
      return null;
    }
  }
}
