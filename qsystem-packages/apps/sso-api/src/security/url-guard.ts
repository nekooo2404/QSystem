import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const PRIVATE_IP_PATTERNS = [
  /^127\./,
  /^10\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^192\.168\./,
  /^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./,
  /^0\./,
  /^::1$/,
  /^::$/,
  /^::ffff:127\./i,
  /^::ffff:10\./i,
  /^::ffff:169\.254\./i,
  /^::ffff:192\.168\./i,
  /^fc00:/i,
  /^fd[0-9a-f]{2}:/i,
  /^fe80:/i,
];

export function isPrivateOrReservedIp(ip: string): boolean {
  const cleaned = ip.trim().toLowerCase();
  return PRIVATE_IP_PATTERNS.some((re) => re.test(cleaned));
}

function getAllowedInternalHosts(): Set<string> {
  const raw = process.env.SSO_INTERNAL_BACKCHANNEL_HOSTS ?? 'api';
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * Synchronous URL check for external metadata / JWKS / backchannel / webhook URLs (SSO-027, P1.5).
 */
export function assertTrustedExternalUrl(rawUrl: string, allowInternal = false): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('URL không hợp lệ.');
  }

  const host = parsed.hostname.toLowerCase();
  const isAllowlistedInternal = allowInternal && getAllowedInternalHosts().has(host);

  if (parsed.protocol !== 'https:' && !(isAllowlistedInternal && parsed.protocol === 'http:')) {
    throw new Error('Chỉ chấp nhận URL sử dụng giao thức HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URL không được chứa thông tin xác thực.');
  }

  if (!isAllowlistedInternal) {
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      isPrivateOrReservedIp(host)
    ) {
      throw new Error('URL đích thuộc mạng nội bộ không được phép (chống SSRF).');
    }
  }
  return parsed;
}

/**
 * Full DNS-resolving SSRF guard for outbound HTTP calls (Back-Channel Logout & Webhooks — P1.5).
 * Prevents DNS rebinding and blocks any hostname resolving to loopback/private/link-local/metadata IPs.
 */
export async function assertSafeOutboundUrl(rawUrl: string, allowInternal = false): Promise<URL> {
  const parsed = assertTrustedExternalUrl(rawUrl, allowInternal);
  const host = parsed.hostname.toLowerCase();
  if (allowInternal && getAllowedInternalHosts().has(host)) {
    return parsed;
  }

  if (isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('IP đích thuộc mạng nội bộ không được phép (chống SSRF).');
    }
    return parsed;
  }

  const records = await lookup(host, { all: true });
  if (!records.length) {
    throw new Error('Không phân giải được tên miền đích.');
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('Tên miền đích phân giải sang IP nội bộ/metadata (chống DNS rebinding SSRF).');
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
