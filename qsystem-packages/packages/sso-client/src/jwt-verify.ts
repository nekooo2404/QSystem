import { createPublicKey, verify } from 'node:crypto';
import { base64UrlDecode } from './pkce';
import { SsoClientError, type RsaJwk } from './types';

export interface DecodedJwt<TPayload = Record<string, unknown>> {
  header: { alg?: string; kid?: string; typ?: string };
  payload: TPayload;
  signingInput: string;
  signature: Buffer;
}

export function decodeJwt<TPayload = Record<string, unknown>>(token: string): DecodedJwt<TPayload> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new SsoClientError('INVALID_TOKEN', 'Malformed JWT: expected 3 segments');
  }
  try {
    const header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8')) as {
      alg?: string;
      kid?: string;
      typ?: string;
    };
    const payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8')) as TPayload;
    const signature = base64UrlDecode(parts[2]);
    return {
      header,
      payload,
      signingInput: `${parts[0]}.${parts[1]}`,
      signature,
    };
  } catch {
    throw new SsoClientError('INVALID_TOKEN', 'Malformed JWT payload or header');
  }
}

export function verifyRs256Signature<TPayload = Record<string, unknown>>(
  decoded: DecodedJwt<TPayload>,
  jwk: RsaJwk,
): boolean {
  if (decoded.header.alg !== 'RS256') {
    return false;
  }
  const rawHeader = decoded.header as Record<string, unknown>;
  if ('jku' in rawHeader || 'x5u' in rawHeader || 'jwk' in rawHeader || 'x5c' in rawHeader) {
    return false;
  }
  const publicKey = createPublicKey({
    key: {
      kty: 'RSA',
      n: jwk.n,
      e: jwk.e,
    },
    format: 'jwk',
  });
  return verify(
    'RSA-SHA256',
    Buffer.from(decoded.signingInput, 'utf8'),
    publicKey,
    decoded.signature,
  );
}

export function assertJwtClaims(
  payload: Record<string, unknown>,
  options: {
    expectedIssuer: string;
    expectedAudience?: string;
    expectedNonce?: string;
    clockToleranceSeconds?: number;
    nowSeconds?: number;
  },
): void {
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const skew = options.clockToleranceSeconds ?? 60;

  if (payload.iss !== options.expectedIssuer) {
    throw new SsoClientError('INVALID_ISSUER', `Unexpected token issuer: ${String(payload.iss)}`);
  }

  if (options.expectedAudience) {
    const aud = payload.aud;
    const matches = Array.isArray(aud)
      ? aud.includes(options.expectedAudience)
      : aud === options.expectedAudience;
    if (!matches) {
      throw new SsoClientError('INVALID_AUDIENCE', 'Token audience does not match clientId');
    }
  }

  if (typeof payload.exp === 'number' && payload.exp + skew < now) {
    throw new SsoClientError('TOKEN_EXPIRED', 'Token has expired');
  }

  if (typeof payload.nbf === 'number' && payload.nbf - skew > now) {
    throw new SsoClientError('TOKEN_NOT_YET_VALID', 'Token is not valid yet');
  }

  if (options.expectedNonce && payload.nonce !== options.expectedNonce) {
    throw new SsoClientError('INVALID_NONCE', 'ID token nonce mismatch');
  }
}
