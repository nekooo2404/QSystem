const VERIFIED_RESET_KEY = 'qsystem:password-reset:verified:v1';
const VERIFIED_TTL_MS = 15 * 60 * 1000;
export const OTP_TTL_MS = 5 * 60 * 1000;

export interface VerifiedResetSession {
  email: string;
  verifiedAt: number;
}

export function saveVerifiedResetSession(email: string): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: VerifiedResetSession = {
      email: email.trim(),
      verifiedAt: Date.now(),
    };
    window.sessionStorage.setItem(VERIFIED_RESET_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage failures in restricted browsing modes.
  }
}

export function readVerifiedResetSession(): VerifiedResetSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(VERIFIED_RESET_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VerifiedResetSession>;
    if (
      !parsed ||
      typeof parsed.email !== 'string' ||
      !parsed.email.trim() ||
      typeof parsed.verifiedAt !== 'number' ||
      Date.now() - parsed.verifiedAt > VERIFIED_TTL_MS
    ) {
      window.sessionStorage.removeItem(VERIFIED_RESET_KEY);
      return null;
    }
    return { email: parsed.email.trim(), verifiedAt: parsed.verifiedAt };
  } catch {
    return null;
  }
}

export function clearVerifiedResetSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(VERIFIED_RESET_KEY);
  } catch {
    // Ignore storage failures.
  }
}
