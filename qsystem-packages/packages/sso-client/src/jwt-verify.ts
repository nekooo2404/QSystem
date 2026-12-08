import { createPublicKey, verify } from 'node:crypto';
import { decodeProtectedHeader, importJWK, jwtVerify, type JWK } from 'jose';
import { base64UrlDecode } from './pkce';
import { SsoClientError, type RsaJwk } from './types';

export interface DecodedJwt<TPayload = Record<string, unknown>> {
  header: { alg?: string; kid?: string; typ?: string };
  payload: TPayload;
  signingInput: string;
  signature: Buffer;
}

const FORBIDDEN_HEADER_KEYS = ['jku', 'x5u', 'jwk', 'x5c'] as const;

export function decodeJwt<TPayload = Record<string, unknown>>(token: string): DecodedJwt<TPayload> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new SsoClientError('INVALID_TOKEN', 'Malformed JWT: expected 3 segments');
  }
  try {
    const header = decodeProtectedHeader(token) as {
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
  if (FORBIDDEN_HEADER_KEYS.some((k) => k in rawHeader)) {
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

/**
 * Standard RS256 JWT verification powered by panva/jose (P1.12).
 * Rejects alg confusion (non-RS256) and header injection (jku/x5u/jwk/x5c).
 */
export async function verifyRs256JwtWithJose<TPayload = Record<string, unknown>>(
  token: string,
  jwk: RsaJwk,
  options: {
    expectedIssuer: string;
    expectedAudience?: string;
    expectedNonce?: string;
    clockToleranceSeconds?: number;
  },
): Promise<TPayload> {
  let header: Record<string, unknown>;
  try {
    header = decodeProtectedHeader(token) as Record<string, unknown>;
  } catch {
    throw new SsoClientError('INVALID_TOKEN', 'Malformed JWT header');
  }

  if (header.alg !== 'RS256') {
    throw new SsoClientError('INVALID_SIGNATURE', `Unsupported JWT alg: ${String(header.alg)}`);
  }
  if (FORBIDDEN_HEADER_KEYS.some((k) => k in header)) {
    throw new SsoClientError('INVALID_SIGNATURE', 'Forbidden JWT header parameter (jku/x5u/jwk/x5c)');
  }

  const keyLike = await importJWK(
    { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', use: 'sig', kid: jwk.kid } as JWK,
    'RS256',
  );

  let payload: Record<string, unknown>;
  try {
    const verified = await jwtVerify(token, keyLike, {
      algorithms: ['RS256'],
      issuer: options.expectedIssuer,
      audience: options.expectedAudience,
      clockTolerance: options.clockToleranceSeconds ?? 60,
    });
    payload = verified.payload as Record<string, unknown>;
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'ERR_JWT_EXPIRED') {
      throw new SsoClientError('TOKEN_EXPIRED', 'Token has expired');
    }
    if (code === 'ERR_JWT_CLAIM_VALIDATION_FAILED') {
      const claim = (err as { claim?: string })?.claim;
      if (claim === 'iss') throw new SsoClientError('INVALID_ISSUER', 'Unexpected token issuer');
      if (claim === 'aud') throw new SsoClientError('INVALID_AUDIENCE', 'Token audience does not match');
      if (claim === 'nbf') throw new SsoClientError('TOKEN_NOT_YET_VALID', 'Token is not valid yet');
    }
    throw new SsoClientError('INVALID_SIGNATURE', 'JWT RS256 verification failed');
  }

  if (options.expectedNonce && payload.nonce !== options.expectedNonce) {
    throw new SsoClientError('INVALID_NONCE', 'ID token nonce mismatch');
  }

  return payload as TPayload;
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
