'use client';

import * as React from 'react';
import NextLink from 'next/link';
import {
  Lock,
  LogIn,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Heading } from '@astryxdesign/core/Heading';
import { Link } from '@astryxdesign/core/Link';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { LoginSchema } from '@qsystem/contracts';
import { AuthShell } from '../../components/auth/AuthShell';
import { PasswordInput } from '../../components/ui';
import { apiFetch, ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';
import { loginStyles } from './login.styles';

function isDemoModeEnabled(): boolean {
  return false;
}

function isSsoConfigured(): boolean {
  return process.env.NEXT_PUBLIC_SSO_ENABLED === 'true';
}

function mapSsoErrorMessage(code: string): string {
  switch (code) {
    case 'sso_session_expired':
    case 'state_mismatch':
    case 'invalid_sso_state':
      return 'Phiên đăng nhập SSO đã hết hạn hoặc bị gián đoạn (mở quá lâu hoặc mở nhiều tab). Vui lòng bấm Đăng nhập SSO để thử lại.';
    case 'user_disabled':
      return 'Tài khoản của bạn đã bị vô hiệu hóa trên hệ thống SSO. Vui lòng liên hệ Quản trị viên.';
    case 'user_not_granted':
      return 'Tài khoản SSO của bạn chưa được cấp quyền truy cập QSystem. Vui lòng liên hệ Quản trị viên.';
    case 'email_unverified':
      return 'Email của tài khoản SSO chưa được xác minh. Vui lòng xác minh email trước khi đăng nhập.';
    case 'refresh_failed':
      return 'Không thể khởi tạo phiên QSystem sau khi xác thực SSO. Vui lòng thử đăng nhập lại.';
    default:
      return 'Đăng nhập qua QSystem SSO tạm thời không thành công. Vui lòng thử lại hoặc dùng tài khoản khẩn cấp (nếu bạn là Quản trị viên).';
  }
}

export default function LoginPage() {
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [remember, setRemember] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<{ email?: string; password?: string }>({});
  const [pending, setPending] = React.useState(false);
  const [ssoProviders, setSsoProviders] = React.useState<
    Array<{ id: string; name: string; loginUrl?: string }>
  >([]);
  const [ssoEnforced, setSsoEnforced] = React.useState(false);
  const [emergencyMode, setEmergencyMode] = React.useState(false);

  const emailInputRef = React.useRef<HTMLInputElement | null>(null);
  const passwordInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ssoError = params.get('sso_error');
    const isEmergency = params.get('emergency') === '1' || params.get('local') === '1';
    const hasLoggedOutCookie = document.cookie
      .split(';')
      .some((entry) => entry.trim() === 'qsystem_logged_out=1');
    const isLoggedOut = params.get('logged_out') === '1' || hasLoggedOutCookie;
    setEmergencyMode(isEmergency);
    if (isLoggedOut && !ssoError) {
      setNotice('Bạn đã đăng xuất khỏi QSystem và hệ thống SSO.');
    }
    if (ssoError) {
      setError(mapSsoErrorMessage(ssoError));
    }

    let cancelled = false;
    apiFetch<{
      providers?: Array<{ id: string; name: string; loginUrl?: string }>;
      ssoEnforced?: boolean;
    }>('/api/auth/sso/providers')
      .then((res) => {
        if (cancelled) return;
        const list = res?.providers ?? [];
        const enforced = Boolean(res?.ssoEnforced && list.length > 0);
        setSsoProviders(list);
        setSsoEnforced(enforced);

        const isRecoverableTxError =
          ssoError === 'sso_session_expired' ||
          ssoError === 'state_mismatch' ||
          ssoError === 'invalid_sso_callback';

        let shouldAutoRetry = false;
        if (enforced && !isEmergency && !isLoggedOut && isRecoverableTxError) {
          try {
            const lastRetry = Number(window.sessionStorage.getItem('qsystem_sso_auto_retry') ?? '0');
            if (!lastRetry || Date.now() - lastRetry > 60_000) {
              window.sessionStorage.setItem('qsystem_sso_auto_retry', String(Date.now()));
              shouldAutoRetry = true;
            }
          } catch {
            shouldAutoRetry = false;
          }
        }

        if (enforced && !isEmergency && !isLoggedOut && (!ssoError || shouldAutoRetry)) {
          const next = params.get('next');
          const safeNext =
            next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\')
              ? next
              : '/?muc=tong-quan';
          const loginUrl = list[0].loginUrl || '/api/auth/sso/login';
          window.location.assign(
            `${loginUrl}?next=${encodeURIComponent(safeNext)}&origin=${encodeURIComponent(window.location.origin)}`,
          );
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, []);

  function startSsoLogin(loginUrl = '/api/auth/sso/login') {
    clearLoggedOutCookie();
    const next = new URLSearchParams(window.location.search).get('next');
    const safeNext =
      next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\')
        ? next
        : '/?muc=tong-quan';
    window.location.assign(
      `${loginUrl}?next=${encodeURIComponent(safeNext)}&origin=${encodeURIComponent(window.location.origin)}`,
    );
  }

  function clearLoggedOutCookie() {
    const secureFlag =
      typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `qsystem_logged_out=; path=/; max-age=0; SameSite=Lax${secureFlag}`;
  }

  function redirectAfterLogin() {
    const next = new URLSearchParams(window.location.search).get('next');
    // Only same-origin relative paths: an attacker-supplied absolute URL or
    // backslash-prefixed path would turn the login page into an open redirect.
    const safeNext =
      next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : '/';
    window.location.assign(safeNext);
  }

  function completeDevSessionRedirect() {
    if (!isDemoModeEnabled()) {
      setError('Không thể kết nối đến máy chủ xác thực. Vui lòng thử lại sau.');
      setPending(false);
      return;
    }
    clearLoggedOutCookie();
    const cookieParts = ['refresh_token=dev-session', 'path=/', 'SameSite=Lax'];
    if (typeof window !== 'undefined' && window.location.protocol === 'https:') {
      cookieParts.push('Secure');
    }
    if (remember) {
      cookieParts.push('max-age=604800');
    }
    document.cookie = cookieParts.join('; ');
    redirectAfterLogin();
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = LoginSchema.safeParse({ email, password, remember });
    if (!parsed.success) {
      const emailValid = LoginSchema.shape.email.safeParse(email).success;
      const passwordValid = password.trim().length > 0;
      setFieldErrors({
        email: emailValid ? undefined : 'Vui lòng nhập email công việc hợp lệ.',
        password: passwordValid ? undefined : 'Vui lòng nhập mật khẩu.',
      });
      setError('Vui lòng nhập email hợp lệ và mật khẩu.');
      if (!emailValid) {
        emailInputRef.current?.focus();
      } else {
        passwordInputRef.current?.focus();
      }
      return;
    }
    setFieldErrors({});
    setError(null);
    setPending(true);
    try {
      await apiFetch<{ authenticated?: boolean; accessToken?: string }>('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });
      clearLoggedOutCookie();
      redirectAfterLogin();
    } catch (err) {
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
        setError(humanizeApiError(err.code, err.status));
        setPending(false);
        return;
      }
      if (isDemoModeEnabled() && process.env.NODE_ENV !== 'test') {
        completeDevSessionRedirect();
        return;
      }
      setError(
        err instanceof ApiError
          ? humanizeApiError(err.code, err.status)
          : humanizeApiError('NETWORK', 0),
      );
      setPending(false);
    }
  }

  return (
    <>
      <AuthShell>
        <Card padding={6} elevation="low" xstyle={loginStyles.card} aria-labelledby="login-title">
            <VStack gap={5} width="100%">
              <VStack gap={3}>
                <span aria-hidden="true" {...stylex.props(loginStyles.authIconBadge)}>
                  <Lock size={18} strokeWidth={1.7} aria-hidden="true" />
                </span>
                <VStack gap={1}>
                  <Heading id="login-title" level={1}>
                    Chào mừng trở lại
                  </Heading>
                  <Text as="p" type="supporting" color="secondary">
                    Đăng nhập bằng tài khoản công việc để tiếp tục.
                  </Text>
                </VStack>
              </VStack>

              {ssoEnforced && !emergencyMode ? (
                <VStack gap={4} width="100%">
                  {notice ? <Banner status="info" role="status" title={notice} /> : null}
                  {error ? <Banner status="error" role="alert" title={error} /> : null}
                  <Button
                    type="button"
                    variant="primary"
                    size="lg"
                    width="100%"
                    icon={<ShieldCheck size={18} strokeWidth={1.5} aria-hidden="true" />}
                    label={`Đăng nhập bằng ${ssoProviders[0]?.name ?? 'QSystem SSO'}`}
                    onClick={() => startSsoLogin(ssoProviders[0]?.loginUrl || '/api/auth/sso/login')}
                  />
                  <Text as="p" type="supporting" color="secondary" justify="center">
                    Hệ thống sử dụng xác thực tập trung SSO kèm phiên ứng dụng độc lập.{' '}
                    <NextLink href="/login?emergency=1">Truy cập khẩn cấp (Quản trị viên)</NextLink>
                  </Text>
                </VStack>
              ) : (
                <>
                  {ssoEnforced && emergencyMode ? (
                    <Banner
                      status="warning"
                      role="status"
                      title="Chế độ truy cập khẩn cấp (Break-Glass): chỉ tài khoản quản trị dự phòng được phép đăng nhập trực tiếp khi SSO gặp sự cố."
                    />
                  ) : null}

                  <form onSubmit={handleSubmit} noValidate aria-labelledby="login-title" {...stylex.props(loginStyles.form)}>
                    <TextInput
                      ref={emailInputRef}
                      id="email"
                      htmlName="email"
                      type="email"
                      label="Email công việc"
                      isRequired
                      autoComplete="username"
                      hasSpellCheck={false}
                      hasAutoCorrect={false}
                      autoCapitalize="none"
                      enterKeyHint="next"
                      placeholder="ten@congty.vn"
                      width="100%"
                      startIcon={<Mail size={18} strokeWidth={1.5} aria-hidden="true" />}
                      value={email}
                      onChange={(nextValue) => {
                        setEmail(nextValue);
                        if (fieldErrors.email && LoginSchema.shape.email.safeParse(nextValue).success) {
                          setFieldErrors((prev) => ({ ...prev, email: undefined }));
                        }
                      }}
                      status={
                        fieldErrors.email ? { type: 'error', message: fieldErrors.email } : undefined
                      }
                    />

                    <PasswordInput
                      ref={passwordInputRef}
                      id="password"
                      htmlName="password"
                      label="Mật khẩu"
                      isRequired
                      autoComplete="current-password"
                      enterKeyHint="done"
                      placeholder="Nhập mật khẩu"
                      startIcon={<Lock size={18} strokeWidth={1.5} aria-hidden="true" />}
                      iconSize={18}
                      value={password}
                      status={
                        fieldErrors.password
                          ? { type: 'error', message: fieldErrors.password }
                          : undefined
                      }
                      onChange={(nextValue) => {
                        setPassword(nextValue);
                        if (fieldErrors.password && nextValue.trim().length > 0) {
                          setFieldErrors((prev) => ({ ...prev, password: undefined }));
                        }
                      }}
                    />

                    <div {...stylex.props(loginStyles.optionsRow)}>
                      <CheckboxInput
                        label="Ghi nhớ đăng nhập"
                        htmlName="remember"
                        value={remember}
                        onChange={(checked) => setRemember(checked)}
                      />
                      <NextLink
                        href={
                          email.trim()
                            ? `/forget-password?email=${encodeURIComponent(email.trim())}`
                            : '/forget-password'
                        }
                        {...stylex.props(loginStyles.forgotButton)}
                      >
                        Quên mật khẩu?
                      </NextLink>
                    </div>

                    {error ? <Banner status="error" role="alert" title={error} /> : null}

                    <Button
                      type="submit"
                      variant="primary"
                      size="lg"
                      width="100%"
                      isLoading={pending}
                      icon={<LogIn size={18} strokeWidth={1.5} aria-hidden="true" />}
                      label={pending ? 'Đang đăng nhập…' : 'Đăng nhập'}
                    />
                  </form>

                  {ssoProviders.length > 0 || isSsoConfigured() ? (
                    <VStack gap={2} width="100%">
                      {(ssoProviders.length > 0
                        ? ssoProviders
                        : [{ id: 'qsystem-sso', name: 'QSystem SSO', loginUrl: '/api/auth/sso/login' }]
                      ).map((provider) => (
                        <Button
                          key={provider.id}
                          type="button"
                          variant="secondary"
                          size="lg"
                          width="100%"
                          icon={<ShieldCheck size={18} strokeWidth={1.5} aria-hidden="true" />}
                          label={`Đăng nhập bằng ${provider.name}`}
                          onClick={() => startSsoLogin(provider.loginUrl || '/api/auth/sso/login')}
                        />
                      ))}
                    </VStack>
                  ) : null}
                </>
              )}

              <Text as="p" type="supporting" color="secondary" justify="center">
                Cần hỗ trợ đăng nhập? Liên hệ{' '}
                <Link href="mailto:hotro@qsystem.vn">Quản trị hệ thống</Link>
                {' · '}
                <Link
                  href={`${(process.env.NEXT_PUBLIC_SSO_PORTAL_URL || 'https://sso.qtsgroup.vn').replace(/\/+$/, '')}/trust`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Trạng thái &amp; Bảo mật QTS
                </Link>
              </Text>
            </VStack>
          </Card>
      </AuthShell>
    </>
  );
}
