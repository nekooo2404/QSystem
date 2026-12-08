import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { PkcePair } from './types';

export function base64UrlEncode(input: Buffer | Uint8Array | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : Buffer.from(input);
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  const padded = pad === 0 ? normalized : normalized + '='.repeat(4 - pad);
  return Buffer.from(padded, 'base64');
}

export function computeS256Challenge(codeVerifier: string): string {
  return base64UrlEncode(createHash('sha256').update(codeVerifier, 'utf8').digest());
}

export function generatePkcePair(): PkcePair {
  const codeVerifier = base64UrlEncode(randomBytes(32));
  return {
    codeVerifier,
    codeChallenge: computeS256Challenge(codeVerifier),
    codeChallengeMethod: 'S256',
    state: base64UrlEncode(randomBytes(24)),
    nonce: base64UrlEncode(randomBytes(24)),
  };
}

export function verifyPkceS256(codeVerifier: string, expectedChallenge: string): boolean {
  if (!codeVerifier || !expectedChallenge) return false;
  const computed = Buffer.from(computeS256Challenge(codeVerifier), 'utf8');
  const expected = Buffer.from(expectedChallenge, 'utf8');
  return computed.length === expected.length && timingSafeEqual(computed, expected);
}
