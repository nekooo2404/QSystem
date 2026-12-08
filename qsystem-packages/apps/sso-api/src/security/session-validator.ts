export interface ValidatableSession {
  id: string;
  revokedAt?: Date | null;
  expiresAt: Date;
  idleExpiresAt?: Date | null;
  securityStamp?: string | null;
}

export interface ValidatableUser {
  id: string;
  status: string;
  expiresAt?: Date | null;
  securityStamp?: string | null;
}

export interface SessionValidationResult {
  valid: boolean;
  reason?:
    | 'session_missing'
    | 'session_revoked'
    | 'session_absolute_expired'
    | 'session_idle_expired'
    | 'user_inactive'
    | 'user_expired'
    | 'security_stamp_mismatch';
}

/**
 * Single authoritative session + user validity check (P0.4):
 * Enforced consistently across resolveSession, Authorization Code Exchange,
 * Refresh Token Grant, UserInfo, and Token Introspection.
 */
export function validateActiveSession(
  session: ValidatableSession | null | undefined,
  user: ValidatableUser | null | undefined,
  now: Date = new Date(),
): SessionValidationResult {
  if (!session) return { valid: false, reason: 'session_missing' };
  if (session.revokedAt) return { valid: false, reason: 'session_revoked' };
  if (session.expiresAt <= now) return { valid: false, reason: 'session_absolute_expired' };
  if (session.idleExpiresAt && session.idleExpiresAt <= now) {
    return { valid: false, reason: 'session_idle_expired' };
  }
  if (!user || user.status !== 'ACTIVE') return { valid: false, reason: 'user_inactive' };
  if (user.expiresAt && user.expiresAt <= now) return { valid: false, reason: 'user_expired' };
  if (session.securityStamp && user.securityStamp && session.securityStamp !== user.securityStamp) {
    return { valid: false, reason: 'security_stamp_mismatch' };
  }
  return { valid: true };
}
