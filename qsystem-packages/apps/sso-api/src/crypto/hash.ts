import { createHash, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { base64UrlEncode } from '@qsystem/sso-client';

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function generateOpaqueToken(byteLength = 32): string {
  return base64UrlEncode(randomBytes(byteLength));
}

export async function hashSecret(plain: string): Promise<string> {
  return argon2.hash(plain, { type: argon2.argon2id });
}

export async function verifySecret(hash: string | null | undefined, plain: string): Promise<boolean> {
  if (!hash || !plain) return false;
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}
