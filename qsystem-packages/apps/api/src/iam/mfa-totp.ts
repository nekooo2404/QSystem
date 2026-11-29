import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(encoded: string): Buffer {
  const cleaned = encoded.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** Generate a 160-bit RFC 6238 TOTP secret encoded in Base32. */
export function generateTotpSecret(byteLength = 20): string {
  return base32Encode(randomBytes(byteLength));
}

/**
 * Compute RFC 6238 / RFC 4226 6-digit TOTP code using HMAC-SHA1.
 */
export function generateTotpCode(
  base32Secret: string,
  options?: { timestampMs?: number; stepSeconds?: number; digits?: number },
): string {
  const stepSeconds = options?.stepSeconds ?? 30;
  const digits = options?.digits ?? 6;
  const counter = Math.floor((options?.timestampMs ?? Date.now()) / 1000 / stepSeconds);

  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);

  const key = base32Decode(base32Secret);
  const hmac = createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  return String(binary % 10 ** digits).padStart(digits, '0');
}

/**
 * Constant-time TOTP verification across `±window` time steps (default ±1 = 90s tolerance).
 */
export function verifyTotpCode(
  base32Secret: string,
  suppliedCode: string,
  options?: { timestampMs?: number; stepSeconds?: number; window?: number; digits?: number },
): boolean {
  const digits = options?.digits ?? 6;
  const normalized = suppliedCode.trim();
  if (!new RegExp(`^\\d{${digits}}$`).test(normalized)) {
    return false;
  }

  const stepSeconds = options?.stepSeconds ?? 30;
  const window = options?.window ?? 1;
  const baseTs = options?.timestampMs ?? Date.now();
  const suppliedBuf = Buffer.from(normalized, 'utf8');

  for (let delta = -window; delta <= window; delta++) {
    const candidate = generateTotpCode(base32Secret, {
      timestampMs: baseTs + delta * stepSeconds * 1000,
      stepSeconds,
      digits,
    });
    const candidateBuf = Buffer.from(candidate, 'utf8');
    if (suppliedBuf.length === candidateBuf.length && timingSafeEqual(suppliedBuf, candidateBuf)) {
      return true;
    }
  }
  return false;
}

export function buildOtpAuthUri(params: {
  issuer: string;
  accountName: string;
  secret: string;
  digits?: number;
  period?: number;
}): string {
  const label = `${encodeURIComponent(params.issuer)}:${encodeURIComponent(params.accountName)}`;
  const qs = new URLSearchParams({
    secret: params.secret,
    issuer: params.issuer,
    algorithm: 'SHA1',
    digits: String(params.digits ?? 6),
    period: String(params.period ?? 30),
  });
  return `otpauth://totp/${label}?${qs.toString()}`;
}

export interface RecoveryCodeBundle {
  plaintextCodes: string[];
  hashedCodes: string[];
}

export function hashRecoveryCode(code: string): string {
  const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return createHash('sha256').update(normalized, 'utf8').digest('hex');
}

/** Generate single-use backup recovery codes (`XXXX-XXXX`) and their SHA-256 hashes. */
export function generateRecoveryCodes(count = 8): RecoveryCodeBundle {
  const plaintextCodes: string[] = [];
  const hashedCodes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = randomBytes(4).toString('hex').toUpperCase();
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
    plaintextCodes.push(formatted);
    hashedCodes.push(hashRecoveryCode(formatted));
  }
  return { plaintextCodes, hashedCodes };
}

/**
 * Consume a single-use recovery code in constant time.
 * Returns `{ matched: true, remainingHashes }` on match; original list otherwise.
 */
export function consumeRecoveryCode(
  storedHashes: readonly string[],
  suppliedCode: string,
): { matched: boolean; remainingHashes: string[] } {
  const suppliedHash = Buffer.from(hashRecoveryCode(suppliedCode), 'utf8');
  let matchIndex = -1;
  for (let i = 0; i < storedHashes.length; i++) {
    const candidate = Buffer.from(storedHashes[i], 'utf8');
    if (candidate.length === suppliedHash.length && timingSafeEqual(candidate, suppliedHash)) {
      matchIndex = i;
    }
  }
  if (matchIndex === -1) {
    return { matched: false, remainingHashes: [...storedHashes] };
  }
  return {
    matched: true,
    remainingHashes: storedHashes.filter((_, idx) => idx !== matchIndex),
  };
}
