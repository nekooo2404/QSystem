import { NextResponse, type NextRequest } from 'next/server';

/** Routes that need a session; anything else (assets, /login) is untouched. */
const PROTECTED = ['/', '/tasks', '/workflow', '/projects', '/org', '/notifications', '/files', '/account', '/setting', '/crm', '/social', '/flow', '/supply', '/assets', '/finance'];

const JWT_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const OPAQUE_TOKEN_RE = /^[A-Za-z0-9_-]{24,512}$/;

function isDemoEnabled(): boolean {
  return false;
}

function isValidRefreshToken(token: string | undefined): boolean {
  if (!token) return false;
  if (token === 'dev-session') return isDemoEnabled();
  if (token.length >= 24 && JWT_RE.test(token)) return true;
  return OPAQUE_TOKEN_RE.test(token);
}

function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function buildCspHeader(nonce: string): string {
  const isDev = process.env.NODE_ENV === 'development';
  const apiUrl = process.env.QSYSTEM_API_URL?.trim();
  let apiOrigin = '';
  let apiWsOrigin = '';
  if (apiUrl) {
    try {
      const parsed = new URL(apiUrl);
      apiOrigin = ` ${parsed.origin}`;
      if (parsed.protocol === 'http:') {
        apiWsOrigin = ` ws://${parsed.host}`;
      } else if (parsed.protocol === 'https:') {
        apiWsOrigin = ` wss://${parsed.host}`;
      }
    } catch {
      apiOrigin = '';
      apiWsOrigin = '';
    }
  }
  const scriptSrc = `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''} 'report-sample'`;
  const imgSrc = isDev ? "img-src 'self' data: blob: https: http:" : "img-src 'self' data: blob: https:";
  const connectSrc = isDev
    ? `connect-src 'self'${apiOrigin}${apiWsOrigin} https: http: ws: wss:`
    : `connect-src 'self'${apiOrigin}${apiWsOrigin} https: wss:`;

  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    imgSrc,
    "font-src 'self' data:",
    connectSrc,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

function nextWithCsp(request: NextRequest, nonce: string, csp: string): NextResponse {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

function redirectToLogin(request: NextRequest, clearInvalidCookie: boolean, csp: string): NextResponse {
  const { pathname, search } = request.nextUrl;
  const url = request.nextUrl.clone();
  url.pathname = '/login';
  url.search = `?next=${encodeURIComponent(pathname + search)}`;
  const res = NextResponse.redirect(url);
  res.headers.set('Content-Security-Policy', csp);
  if (clearInvalidCookie) {
    res.cookies.delete('refresh_token');
    res.cookies.delete('access_token');
  }
  return res;
}

export function middleware(request: NextRequest) {
  const nonce = createNonce();
  const csp = buildCspHeader(nonce);
  const { pathname } = request.nextUrl;
  const needsAuth = PROTECTED.some((p) => (p === '/' ? pathname === '/' : pathname === p || pathname.startsWith(`${p}/`)));
  if (!needsAuth) return nextWithCsp(request, nonce, csp);

  const loggedOut = request.cookies.get('qsystem_logged_out')?.value === '1';
  if (loggedOut) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = '?logged_out=1';
    const res = NextResponse.redirect(url);
    res.headers.set('Content-Security-Policy', csp);
    if (request.cookies.has('refresh_token') || request.cookies.has('access_token')) {
      res.cookies.delete('refresh_token');
      res.cookies.delete('access_token');
    }
    return res;
  }

  const rawAccess = request.cookies.get('access_token')?.value;
  const rawRefresh = request.cookies.get('refresh_token')?.value;
  if (rawAccess !== undefined && isValidRefreshToken(rawAccess)) {
    return nextWithCsp(request, nonce, csp);
  }
  if (rawRefresh !== undefined) {
    return isValidRefreshToken(rawRefresh)
      ? nextWithCsp(request, nonce, csp)
      : redirectToLogin(request, true, csp);
  }
  if (rawAccess !== undefined) {
    return redirectToLogin(request, true, csp);
  }

  // In local development / demo, issue a dev session cookie unless `?auth=required` is requested.
  if (isDemoEnabled() && request.nextUrl.searchParams.get('auth') !== 'required') {
    const response = nextWithCsp(request, nonce, csp);
    response.cookies.set('refresh_token', 'dev-session', { path: '/', sameSite: 'lax' });
    return response;
  }

  return redirectToLogin(request, false, csp);
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:png|svg|ico|jpg|jpeg|webp)$).*)'],
};
