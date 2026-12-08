const PRIVATE_IP_PATTERNS = [
  /^127\./,
  /^10\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^192\.168\./,
  /^0\./,
  /^::1$/,
  /^fc00:/i,
  /^fe80:/i,
];

/**
 * Validates an external metadata / JWKS URL to prevent SSRF (SSO-027).
 */
export function assertTrustedExternalUrl(rawUrl: string, allowInternal = false): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('URL không hợp lệ.');
  }

  if (parsed.protocol !== 'https:' && !(allowInternal && parsed.protocol === 'http:')) {
    throw new Error('Chỉ chấp nhận URL sử dụng giao thức HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URL không được chứa thông tin xác thực.');
  }

  if (!allowInternal) {
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      PRIVATE_IP_PATTERNS.some((re) => re.test(host))
    ) {
      throw new Error('URL đích thuộc mạng nội bộ không được phép (chống SSRF).');
    }
  }
  return parsed;
}

/**
 * Validates an OAuth redirect URI (prevents Open Redirect / javascript: / fragment injection — SSO-008).
 */
export function isValidRedirectUri(rawUri: string): boolean {
  try {
    const u = new URL(rawUri);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    if (u.hash) return false;
    if (u.username || u.password) return false;
    return true;
  } catch {
    return false;
  }
}
