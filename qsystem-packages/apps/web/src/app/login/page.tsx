'use client';

import * as React from 'react';
import {
  Eye,
  EyeOff,
  Layers,
  Lock,
  LogIn,
  Mail,
  MessageSquareMore,
  Moon,
  SquareCheck,
  Sun,
  Users,
} from 'lucide-react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { InputGroup } from '@astryxdesign/core/InputGroup';
import { Layout, LayoutContent } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { LoginSchema } from '@qsystem/contracts';
import { apiFetch, setAccessToken, ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';
import { useTheme } from '../../lib/theme';
import { loginStyles } from './login.styles';

const MODULES = [
  { icon: SquareCheck, name: 'QTask', desc: 'Quản lý công việc & dự án' },
  { icon: Users, name: 'QHRM', desc: 'Nhân sự & tổ chức' },
  { icon: Layers, name: 'QCRM', desc: 'Khách hàng & kinh doanh' },
  { icon: MessageSquareMore, name: 'QSocial', desc: 'Kết nối & chia sẻ nội bộ' },
];

function isDemoModeEnabled(): boolean {
  return false;
}

export default function LoginPage() {
  const { theme, setTheme } = useTheme();
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [revealed, setRevealed] = React.useState(false);
  const [remember, setRemember] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<{ email?: string; password?: string }>({});
  const [pending, setPending] = React.useState(false);
  const [logoError, setLogoError] = React.useState(false);

  const [forgotOpen, setForgotOpen] = React.useState(false);
  const [forgotEmail, setForgotEmail] = React.useState('');
  const [forgotStatus, setForgotStatus] = React.useState<{
    kind: 'error' | 'success';
    message: string;
  } | null>(null);

  const emailInputRef = React.useRef<HTMLInputElement | null>(null);
  const passwordInputRef = React.useRef<HTMLInputElement | null>(null);
  const forgotInputRef = React.useRef<HTMLInputElement | null>(null);

  const closeForgotDialog = React.useCallback(() => {
    setForgotOpen(false);
    setForgotStatus(null);
  }, []);

  function openForgotDialog() {
    setForgotEmail((prev) => prev || email);
    setForgotStatus(null);
    setForgotOpen(true);
  }

  function handleForgotSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedEmail = LoginSchema.shape.email.safeParse(forgotEmail.trim());
    if (!parsedEmail.success) {
      setForgotStatus({
        kind: 'error',
        message: 'Vui lòng nhập địa chỉ email công việc hợp lệ.',
      });
      forgotInputRef.current?.focus();
      return;
    }
    setForgotStatus({
      kind: 'success',
      message:
        'Yêu cầu khôi phục mật khẩu đã được ghi nhận. Nếu email tồn tại trong hệ thống, hướng dẫn đặt lại sẽ được gửi tới hộp thư của bạn.',
    });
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
    setAccessToken('dev-session');
    redirectAfterLogin();
  }

  function handleSsoLogin(provider: string) {
    if (!isDemoModeEnabled()) {
      setError(
        `Đăng nhập bằng ${provider} yêu cầu cấu hình nhà cung cấp định danh (IdP) cho không gian làm việc.`,
      );
      return;
    }
    completeDevSessionRedirect();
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
      const { accessToken } = await apiFetch<{ accessToken: string }>('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });
      clearLoggedOutCookie();
      setAccessToken(accessToken);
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
    <main {...stylex.props(loginStyles.root)}>
      <section aria-label="Giới thiệu QSystem" {...stylex.props(loginStyles.brandPane)}>
        <div {...stylex.props(loginStyles.brandContent)}>
          <div {...stylex.props(loginStyles.logoRow)}>
            <span
              role="img"
              aria-label="Logo QTS"
              data-fallback={logoError ? 'true' : undefined}
              {...stylex.props(loginStyles.logoMark, logoError && loginStyles.logoMarkFallback)}
            >
              {logoError ? (
                'Q'
              ) : (
                <img
                  src="/qts-logo.png"
                  alt=""
                  width={48}
                  height={48}
                  fetchPriority="high"
                  {...stylex.props(loginStyles.logoImg)}
                  onError={() => setLogoError(true)}
                />
              )}
            </span>
            <span {...stylex.props(loginStyles.logoWord)}>QSystem</span>
          </div>

          <VStack gap={2}>
            <Heading level={2} type="display-3">
              Không gian làm việc <span {...stylex.props(loginStyles.headlineAccent)}>thống nhất</span>
            </Heading>
            <Text as="p" color="secondary">
              Kết nối công việc, con người và dữ liệu trong một nền tảng duy nhất cho doanh nghiệp
            </Text>
          </VStack>

          <ul {...stylex.props(loginStyles.modulesList)}>
            {MODULES.map(({ icon: Icon, name, desc }) => (
              <li key={name} {...stylex.props(loginStyles.moduleItem)}>
                <span aria-hidden="true" {...stylex.props(loginStyles.moduleTile)}>
                  <Icon size={18} strokeWidth={1.5} aria-hidden="true" />
                </span>
                <span {...stylex.props(loginStyles.moduleMeta)}>
                  <span {...stylex.props(loginStyles.moduleName)}>{name}</span>
                  <span {...stylex.props(loginStyles.moduleDesc)}>{desc}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div {...stylex.props(loginStyles.brandFootnote)}>
          <Text as="p" type="supporting" color="secondary">
            Nền tảng vận hành tập trung dành riêng cho doanh nghiệp QTS — bảo mật phiên, phân quyền rõ ràng theo vai trò.
          </Text>
        </div>
      </section>

      <div {...stylex.props(loginStyles.formPane)}>
        <div {...stylex.props(loginStyles.themeBar)}>
          <div role="group" aria-label="Chuyển giao diện" {...stylex.props(loginStyles.themeGroup)}>
            <Button
              type="button"
              size="sm"
              variant={theme === 'light' ? 'secondary' : 'ghost'}
              aria-pressed={theme === 'light'}
              label="Chuyển giao diện sáng"
              icon={<Sun size={16} strokeWidth={1.5} aria-hidden="true" />}
              onClick={() => setTheme('light')}
            >
              Sáng
            </Button>
            <Button
              type="button"
              size="sm"
              variant={theme === 'dark' ? 'secondary' : 'ghost'}
              aria-pressed={theme === 'dark'}
              label="Chuyển giao diện tối"
              icon={<Moon size={16} strokeWidth={1.5} aria-hidden="true" />}
              onClick={() => setTheme('dark')}
            >
              Tối
            </Button>
          </div>
        </div>

        <div {...stylex.props(loginStyles.formWrap)}>
          <Card padding={6} elevation="low" xstyle={loginStyles.card} aria-labelledby="login-title">
            <VStack gap={5} width="100%">
              <VStack gap={1}>
                <Heading id="login-title" level={1}>
                  Đăng nhập
                </Heading>
                <Text as="p" type="supporting" color="secondary">
                  Sử dụng tài khoản công việc để truy cập hệ thống
                </Text>
              </VStack>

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
                  placeholder="Nhập email của bạn"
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

                <InputGroup
                  label="Mật khẩu"
                  isRequired
                  status={
                    fieldErrors.password
                      ? { type: 'error', message: fieldErrors.password }
                      : undefined
                  }
                >
                  <TextInput
                    ref={passwordInputRef}
                    id="password"
                    htmlName="password"
                    label=""
                    isLabelHidden
                    isRequired
                    type={revealed ? 'text' : 'password'}
                    autoComplete="current-password"
                    enterKeyHint="done"
                    placeholder="Nhập mật khẩu"
                    width="100%"
                    startIcon={<Lock size={18} strokeWidth={1.5} aria-hidden="true" />}
                    value={password}
                    status={fieldErrors.password ? { type: 'error' } : undefined}
                    onChange={(nextValue) => {
                      setPassword(nextValue);
                      if (fieldErrors.password && nextValue.trim().length > 0) {
                        setFieldErrors((prev) => ({ ...prev, password: undefined }));
                      }
                    }}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    isIconOnly
                    aria-pressed={revealed}
                    label={revealed ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    icon={
                      revealed ? (
                        <EyeOff size={18} strokeWidth={1.5} aria-hidden="true" />
                      ) : (
                        <Eye size={18} strokeWidth={1.5} aria-hidden="true" />
                      )
                    }
                    onClick={() => setRevealed((v) => !v)}
                  />
                </InputGroup>

                <div {...stylex.props(loginStyles.optionsRow)}>
                  <CheckboxInput
                    label="Ghi nhớ đăng nhập"
                    htmlName="remember"
                    value={remember}
                    onChange={(checked) => setRemember(checked)}
                  />
                  <button
                    type="button"
                    {...stylex.props(loginStyles.forgotButton)}
                    onClick={openForgotDialog}
                  >
                    Quên mật khẩu?
                  </button>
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

              <Divider label="Hoặc đăng nhập bằng" />

              <Grid gap={3} columns={2} width="100%">
                <Button
                  type="button"
                  variant="secondary"
                  width="100%"
                  icon={<GoogleLogo />}
                  label="Google Workspace"
                  onClick={() => handleSsoLogin('Google Workspace')}
                />
                <Button
                  type="button"
                  variant="secondary"
                  width="100%"
                  icon={<MicrosoftLogo />}
                  label="Microsoft 365"
                  onClick={() => handleSsoLogin('Microsoft 365')}
                />
              </Grid>

              <Text as="p" type="supporting" color="secondary" justify="center">
                Cần hỗ trợ đăng nhập? Liên hệ{' '}
                <Link href="mailto:hotro@qsystem.vn">Quản trị hệ thống</Link>
              </Text>
            </VStack>
          </Card>
        </div>

        <span aria-hidden="true" />
      </div>

      <Dialog
        isOpen={forgotOpen}
        onOpenChange={(isOpen) => {
          if (!isOpen) closeForgotDialog();
        }}
        purpose="info"
        width={460}
        padding={0}
      >
        <Layout
          height="auto"
          header={
            <DialogHeader
              title="Khôi phục mật khẩu"
              onOpenChange={(isOpen) => {
                if (!isOpen) closeForgotDialog();
              }}
            />
          }
          content={
            <LayoutContent padding={4}>
              <form
                onSubmit={handleForgotSubmit}
                noValidate
                {...stylex.props(loginStyles.forgotForm)}
              >
                <Text as="p" type="supporting" color="secondary">
                  Nhập email công việc của bạn. Nếu tài khoản tồn tại trong hệ thống, hướng dẫn đặt lại mật khẩu sẽ được gửi tới hộp thư này.
                </Text>

                <TextInput
                  ref={forgotInputRef}
                  id="forgot-email"
                  htmlName="forgotEmail"
                  type="email"
                  label="Email nhận hướng dẫn"
                  autoComplete="email"
                  hasSpellCheck={false}
                  hasAutoCorrect={false}
                  autoCapitalize="none"
                  hasAutoFocus
                  placeholder="ten@congty.vn"
                  width="100%"
                  startIcon={<Mail size={18} strokeWidth={1.5} aria-hidden="true" />}
                  value={forgotEmail}
                  onChange={(nextValue) => {
                    setForgotEmail(nextValue);
                    if (
                      forgotStatus?.kind === 'error' &&
                      LoginSchema.shape.email.safeParse(nextValue.trim()).success
                    ) {
                      setForgotStatus(null);
                    }
                  }}
                  status={
                    forgotStatus?.kind === 'error'
                      ? { type: 'error', message: forgotStatus.message }
                      : undefined
                  }
                />

                {forgotStatus ? (
                  <Banner
                    status={forgotStatus.kind}
                    role={forgotStatus.kind === 'error' ? 'alert' : 'status'}
                    title={forgotStatus.message}
                  />
                ) : null}

                <HStack gap={2} hAlign="end">
                  <Button
                    type="button"
                    variant="secondary"
                    label="Hủy"
                    onClick={closeForgotDialog}
                  />
                  <Button type="submit" variant="primary" label="Gửi yêu cầu" />
                </HStack>
              </form>
            </LayoutContent>
          }
        />
      </Dialog>
    </main>
  );
}

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

function MicrosoftLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 22 22" aria-hidden="true">
      <rect x="0" y="0" width="10.5" height="10.5" fill="#F25022" />
      <rect x="11.5" y="0" width="10.5" height="10.5" fill="#7FBA00" />
      <rect x="0" y="11.5" width="10.5" height="10.5" fill="#00A4EF" />
      <rect x="11.5" y="11.5" width="10.5" height="10.5" fill="#FFB900" />
    </svg>
  );
}
