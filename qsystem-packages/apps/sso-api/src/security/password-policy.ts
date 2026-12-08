const COMMON_WEAK_PASSWORDS = new Set([
  '12345678',
  '123456789',
  '1234567890',
  'password',
  'password1',
  'password123',
  'qwerty123',
  'qwertyuiop',
  'admin123',
  'admin1234',
  'admin12345',
  'welcome123',
  'letmein123',
  'iloveyou123',
  'qsystem123',
]);

export interface PasswordValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * NIST SP 800-63B-4 aligned password check:
 * - Minimum 8 characters (recommended >= 10, or passphrase >= 14)
 * - Rejects common/breached passwords
 * - For passwords < 14 chars, requires at least 3 character classes (upper/lower/digit/symbol)
 */
export function validatePasswordStrength(password: string): PasswordValidationResult {
  if (!password || password.length < 8) {
    return { valid: false, reason: 'Mật khẩu phải có ít nhất 8 ký tự.' };
  }
  if (password.length > 128) {
    return { valid: false, reason: 'Mật khẩu không được vượt quá 128 ký tự.' };
  }
  if (COMMON_WEAK_PASSWORDS.has(password.toLowerCase().trim())) {
    return { valid: false, reason: 'Mật khẩu quá phổ biến hoặc đã bị lộ. Vui lòng chọn mật khẩu khác.' };
  }
  if (password.length >= 14) {
    return { valid: true };
  }
  const classes = [
    /[a-z]/.test(password),
    /[A-Z]/.test(password),
    /\d/.test(password),
    /[^A-Za-z0-9]/.test(password),
  ].filter(Boolean).length;
  if (classes < 3) {
    return {
      valid: false,
      reason: 'Mật khẩu dưới 14 ký tự phải chứa ít nhất 3 loại ký tự (chữ hoa, chữ thường, số, ký tự đặc biệt).',
    };
  }
  return { valid: true };
}
