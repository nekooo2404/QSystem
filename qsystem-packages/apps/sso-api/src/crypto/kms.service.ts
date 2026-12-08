import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Injectable } from '@nestjs/common';

const ENC_PREFIX = 'enc:v1:';

/**
 * Envelope Encryption / KMS Service (P0.2):
 * - Supports `SSO_KMS_PROVIDER=vault` (OpenBao / HashiCorp Vault Transit Engine)
 * - Default `local-kms`: AES-256-GCM using an external Master Key loaded from
 *   `SSO_MASTER_KEY_FILE` (Docker Secret) or `SSO_MASTER_KEY` (never stored in DB).
 * - Guarantees private signing keys and TOTP MFA secrets are NEVER stored plaintext in PostgreSQL.
 */
@Injectable()
export class SsoKmsService {
  private cachedKey?: Buffer;

  private getProvider(): 'local-kms' | 'vault' {
    return process.env.SSO_KMS_PROVIDER?.trim().toLowerCase() === 'vault' ? 'vault' : 'local-kms';
  }

  private resolveMasterKey(): Buffer {
    if (this.cachedKey) return this.cachedKey;

    let raw = process.env.SSO_MASTER_KEY?.trim();
    const keyFile = process.env.SSO_MASTER_KEY_FILE?.trim();
    if (!raw && keyFile) {
      raw = readFileSync(keyFile, 'utf8').trim();
    }

    if (!raw) {
      if (process.env.NODE_ENV === 'production' && process.env.SSO_SKIP_DB_CONNECT !== 'true') {
        throw new Error(
          'SECURITY ERROR: SSO_MASTER_KEY or SSO_MASTER_KEY_FILE is required in production to encrypt signing keys and MFA secrets.',
        );
      }
      // Dev/test deterministic fallback (never allowed in production)
      raw = 'qsystem-sso-dev-test-ephemeral-master-key-not-for-prod';
    }

    // Derive exact 32-byte AES-256 key via SHA-256
    this.cachedKey = createHash('sha256').update(raw, 'utf8').digest();
    return this.cachedKey;
  }

  isEncrypted(value: string | null | undefined): boolean {
    return Boolean(value && (value.startsWith(ENC_PREFIX) || value.startsWith('vault:v')));
  }

  async encrypt(plaintext: string, context = 'sso-secret'): Promise<string> {
    if (this.getProvider() === 'vault') {
      const vaultAddr = process.env.SSO_VAULT_ADDR?.trim().replace(/\/+$/, '');
      const vaultToken =
        process.env.SSO_VAULT_TOKEN?.trim() ||
        (process.env.SSO_VAULT_TOKEN_FILE ? readFileSync(process.env.SSO_VAULT_TOKEN_FILE, 'utf8').trim() : '');
      const keyName = process.env.SSO_VAULT_TRANSIT_KEY?.trim() || 'qsystem-sso';
      if (!vaultAddr || !vaultToken) {
        throw new Error('SSO_VAULT_ADDR and SSO_VAULT_TOKEN(_FILE) are required when SSO_KMS_PROVIDER=vault');
      }
      const res = await fetch(`${vaultAddr}/v1/transit/encrypt/${encodeURIComponent(keyName)}`, {
        method: 'POST',
        headers: { 'X-Vault-Token': vaultToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plaintext: Buffer.from(plaintext, 'utf8').toString('base64'),
          context: Buffer.from(context, 'utf8').toString('base64'),
        }),
      });
      if (!res.ok) throw new Error(`Vault Transit encrypt failed (${res.status})`);
      const json = (await res.json()) as { data?: { ciphertext?: string } };
      if (!json.data?.ciphertext) throw new Error('Vault Transit encrypt returned empty ciphertext');
      return json.data.ciphertext;
    }

    const key = this.resolveMasterKey();
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(context, 'utf8'));
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${ENC_PREFIX}${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
  }

  async decrypt(stored: string, context = 'sso-secret'): Promise<string> {
    if (stored.startsWith('vault:v')) {
      const vaultAddr = process.env.SSO_VAULT_ADDR?.trim().replace(/\/+$/, '');
      const vaultToken =
        process.env.SSO_VAULT_TOKEN?.trim() ||
        (process.env.SSO_VAULT_TOKEN_FILE ? readFileSync(process.env.SSO_VAULT_TOKEN_FILE, 'utf8').trim() : '');
      const keyName = process.env.SSO_VAULT_TRANSIT_KEY?.trim() || 'qsystem-sso';
      if (!vaultAddr || !vaultToken) {
        throw new Error('SSO_VAULT_ADDR and SSO_VAULT_TOKEN(_FILE) are required to decrypt Vault ciphertext');
      }
      const res = await fetch(`${vaultAddr}/v1/transit/decrypt/${encodeURIComponent(keyName)}`, {
        method: 'POST',
        headers: { 'X-Vault-Token': vaultToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ciphertext: stored,
          context: Buffer.from(context, 'utf8').toString('base64'),
        }),
      });
      if (!res.ok) throw new Error(`Vault Transit decrypt failed (${res.status})`);
      const json = (await res.json()) as { data?: { plaintext?: string } };
      if (!json.data?.plaintext) throw new Error('Vault Transit decrypt returned empty plaintext');
      return Buffer.from(json.data.plaintext, 'base64').toString('utf8');
    }

    if (!stored.startsWith(ENC_PREFIX)) {
      // Legacy migration compatibility: allow reading pre-encryption rows so migration is seamless
      return stored;
    }

    const rest = stored.slice(ENC_PREFIX.length);
    const parts = rest.split(':');
    if (parts.length !== 3) {
      throw new Error('Malformed encrypted payload');
    }
    const [ivB64, tagB64, ctB64] = parts;
    const key = this.resolveMasterKey();
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
    decipher.setAAD(Buffer.from(context, 'utf8'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(ctB64, 'base64url')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  }
}
