'use client';

import * as React from 'react';
import NextLink from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, KeyRound, Mail, RotateCcw, Send, ShieldCheck } from 'lucide-react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { Layout, LayoutContent } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { LoginSchema } from '@qsystem/contracts';
import { AuthShell } from './AuthShell';
import { authStyles } from './auth.styles';
import { OTP_TTL_MS, saveVerifiedResetSession } from './password-reset-flow';
import { loginStyles } from '../../app/login/login.styles';

const EMAIL_ERROR_MESSAGE =
  'Vui lòng nhập Gmail hoặc email công việc hợp lệ theo định dạng ten@gmail.com.';
const OTP_FORMAT_ERROR_MESSAGE = 'Vui lòng nhập đủ 6 chữ số OTP đã gửi tới email của bạn.';
const OTP_EXPIRED_ERROR_MESSAGE = 'Mã OTP đã hết hạn. Vui lòng nhấn Gửi lại mã OTP.';
const RESEND_COOLDOWN_SECONDS = 30;

function guardImeEnter(event: React.KeyboardEvent<HTMLFormElement>) {
  if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
    event.preventDefault();
  }
}

/**
 * Dedicated `/forget-password` workflow:
 * 1) Enter Gmail/work email & click "Gửi mã OTP" -> confirm dialog "Xác nhận gửi mã OTP"
 * 2) Enter 6-digit OTP received in mail -> verify and navigate to `/reset-password`
 */
export function ForgetPasswordView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialEmail = searchParams.get('email') ?? '';
  const fromParam = searchParams.get('from');
  const fromSetting = fromParam === 'setting';
  const fromAccount = fromParam === 'account';
  const backHref = fromSetting ? '/setting?muc=bao-mat' : fromAccount ? '/account' : '/login';
  const backLabel = fromSetting ? 'Quay lại cài đặt' : fromAccount ? 'Quay lại tài khoản' : 'Quay lại đăng nhập';

  const [step, setStep] = React.useState<'email' | 'otp'>('email');
  const [email, setEmail] = React.useState(initialEmail);
  const [hasInteractedEmail, setHasInteractedEmail] = React.useState(false);
  const [emailError, setEmailError] = React.useState<string | null>(null);

  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [targetEmail, setTargetEmail] = React.useState('');
  const [otpSentAt, setOtpSentAt] = React.useState<number | null>(null);
  const [resendCooldown, setResendCooldown] = React.useState(0);

  const [otp, setOtp] = React.useState('');
  const [hasInteractedOtp, setHasInteractedOtp] = React.useState(false);
  const [otpError, setOtpError] = React.useState<string | null>(null);

  const emailInputRef = React.useRef<HTMLInputElement | null>(null);
  const otpInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  function validateEmail(value: string): boolean {
    return LoginSchema.shape.email.safeParse(value.trim()).success;
  }

  function issueOtp(recipient: string) {
    setTargetEmail(recipient);
    setOtpSentAt(Date.now());
    setResendCooldown(RESEND_COOLDOWN_SECONDS);
    setOtp('');
    setHasInteractedOtp(false);
    setOtpError(null);
    setStep('otp');
    requestAnimationFrame(() => {
      otpInputRef.current?.focus();
    });
  }

  function handleEmailBlur() {
    if (!hasInteractedEmail) return;
    if (!validateEmail(email)) {
      setEmailError(EMAIL_ERROR_MESSAGE);
    }
  }

  function handleEmailSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = email.trim();
    if (!validateEmail(trimmed)) {
      setHasInteractedEmail(true);
      setEmailError(EMAIL_ERROR_MESSAGE);
      emailInputRef.current?.focus();
      return;
    }
    setEmailError(null);
    setTargetEmail(trimmed);
    setConfirmOpen(true);
  }

  function handleConfirmSendOtp() {
    const recipient = (targetEmail || email).trim();
    setConfirmOpen(false);
    issueOtp(recipient);
  }

  function handleOtpBlur() {
    if (!hasInteractedOtp) return;
    if (!/^\d{6}$/.test(otp)) {
      setOtpError(OTP_FORMAT_ERROR_MESSAGE);
    }
  }

  function handleOtpSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!/^\d{6}$/.test(otp)) {
      setHasInteractedOtp(true);
      setOtpError(OTP_FORMAT_ERROR_MESSAGE);
      otpInputRef.current?.focus();
      return;
    }
    if (!otpSentAt || Date.now() - otpSentAt > OTP_TTL_MS) {
      setHasInteractedOtp(true);
      setOtpError(OTP_EXPIRED_ERROR_MESSAGE);
      otpInputRef.current?.focus();
      return;
    }

    setOtpError(null);
    saveVerifiedResetSession(targetEmail);
    const nextParams = new URLSearchParams({
      email: targetEmail,
      verified: '1',
    });
    if (fromSetting) {
      nextParams.set('from', 'setting');
    } else if (fromAccount) {
      nextParams.set('from', 'account');
    }
    router.push(`/reset-password?${nextParams.toString()}`);
  }

  function handleChangeEmail() {
    setStep('email');
    setOtp('');
    setOtpError(null);
    setHasInteractedOtp(false);
    setOtpSentAt(null);
    setResendCooldown(0);
    requestAnimationFrame(() => {
      emailInputRef.current?.focus();
    });
  }

  const headingTitle = step === 'otp' ? 'Nhập mã OTP' : 'Quên mật khẩu';
  const supportingText =
    step === 'otp'
      ? `Nhập mã OTP gồm 6 chữ số đã được gửi tới hộp thư ${targetEmail}.`
      : 'Nhập Gmail hoặc email công việc của bạn để nhận mã OTP đặt lại mật khẩu.';

  return (
    <>
      <AuthShell>
        <Card
          padding={6}
          elevation="low"
          xstyle={loginStyles.card}
          aria-labelledby="forget-password-title"
        >
          <VStack gap={5} width="100%">
            <NextLink href={backHref} {...stylex.props(authStyles.backLink)}>
              <ArrowLeft size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>{backLabel}</span>
            </NextLink>

            <VStack gap={3}>
              <span aria-hidden="true" {...stylex.props(loginStyles.authIconBadge)}>
                {step === 'otp' ? (
                  <KeyRound size={18} strokeWidth={1.7} aria-hidden="true" />
                ) : (
                  <Mail size={18} strokeWidth={1.7} aria-hidden="true" />
                )}
              </span>
              <VStack gap={1}>
                <Heading id="forget-password-title" level={1}>
                  {headingTitle}
                </Heading>
                <Text as="p" type="supporting" color="secondary">
                  {supportingText}
                </Text>
              </VStack>
            </VStack>

            <ol aria-label="Tiến trình khôi phục mật khẩu" {...stylex.props(authStyles.stepper)}>
              <li
                aria-current={step === 'email' ? 'step' : undefined}
                {...stylex.props(
                  authStyles.stepPill,
                  step === 'email' ? authStyles.stepPillActive : authStyles.stepPillDone,
                )}
              >
                1. Email
              </li>
              <li
                aria-current={step === 'otp' ? 'step' : undefined}
                {...stylex.props(
                  authStyles.stepPill,
                  step === 'otp' && authStyles.stepPillActive,
                )}
              >
                2. Xác minh
              </li>
              <li {...stylex.props(authStyles.stepPill)}>3. Mật khẩu</li>
            </ol>

            {step === 'otp' ? (
              <VStack gap={4} width="100%">
                <Banner
                  status="info"
                  role="status"
                  title={`Đã gửi mã OTP tới ${targetEmail}`}
                  description="Vui lòng kiểm tra hộp thư đến hoặc thư rác / Spam để lấy mã xác thực gồm 6 chữ số (hiệu lực trong 5 phút)."
                />

                <form
                  method="POST"
                  onSubmit={handleOtpSubmit}
                  onKeyDown={guardImeEnter}
                  noValidate
                  aria-labelledby="forget-password-title"
                  {...stylex.props(loginStyles.form)}
                >
                  <TextInput
                    ref={otpInputRef}
                    id="forget-otp"
                    htmlName="otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    hasSpellCheck={false}
                    hasAutoCorrect={false}
                    autoCapitalize="none"
                    enterKeyHint="done"
                    hasAutoFocus
                    isRequired
                    label="Mã OTP (6 chữ số)"
                    description="Kiểm tra email và nhập đủ 6 chữ số xác thực"
                    placeholder="000000"
                    width="100%"
                    controlXstyle={authStyles.otpInput}
                    startIcon={<KeyRound size={18} strokeWidth={1.5} aria-hidden="true" />}
                    value={otp}
                    onBlur={handleOtpBlur}
                    onChange={(nextValue) => {
                      const digits = nextValue.replace(/\D/g, '').slice(0, 6);
                      setOtp(digits);
                      if (!hasInteractedOtp) setHasInteractedOtp(true);
                      if (otpError && /^\d{6}$/.test(digits)) {
                        setOtpError(null);
                      }
                    }}
                    status={otpError ? { type: 'error', message: otpError } : undefined}
                  />

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    width="100%"
                    icon={<ShieldCheck size={18} strokeWidth={1.5} aria-hidden="true" />}
                    label="Xác nhận mã OTP"
                  />
                </form>

                <div {...stylex.props(authStyles.sentActions)}>
                  <Button
                    type="button"
                    variant="secondary"
                    width="100%"
                    isDisabled={resendCooldown > 0}
                    icon={<RotateCcw size={16} strokeWidth={1.5} aria-hidden="true" />}
                    label={
                      resendCooldown > 0
                        ? `Gửi lại mã OTP (${resendCooldown}s)`
                        : 'Gửi lại mã OTP'
                    }
                    onClick={() => issueOtp(targetEmail)}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    width="100%"
                    label="Đổi địa chỉ email khác"
                    onClick={handleChangeEmail}
                  />
                </div>
              </VStack>
            ) : (
              <form
                method="POST"
                onSubmit={handleEmailSubmit}
                onKeyDown={guardImeEnter}
                noValidate
                aria-labelledby="forget-password-title"
                {...stylex.props(loginStyles.form)}
              >
                <TextInput
                  ref={emailInputRef}
                  id="forget-email"
                  htmlName="email"
                  type="email"
                  label="Gmail / Email công việc"
                  description="Định dạng: ten@gmail.com hoặc email công việc"
                  isRequired
                  autoComplete="email"
                  hasSpellCheck={false}
                  hasAutoCorrect={false}
                  autoCapitalize="none"
                  enterKeyHint="done"
                  hasAutoFocus
                  placeholder="ten@gmail.com"
                  width="100%"
                  startIcon={<Mail size={18} strokeWidth={1.5} aria-hidden="true" />}
                  value={email}
                  onBlur={handleEmailBlur}
                  onChange={(nextValue) => {
                    setEmail(nextValue);
                    if (!hasInteractedEmail) setHasInteractedEmail(true);
                    if (emailError && validateEmail(nextValue)) {
                      setEmailError(null);
                    }
                  }}
                  status={emailError ? { type: 'error', message: emailError } : undefined}
                />

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  width="100%"
                  icon={<Send size={18} strokeWidth={1.5} aria-hidden="true" />}
                  label="Gửi mã OTP"
                />
              </form>
            )}

            <Text as="p" type="supporting" color="secondary" justify="center">
              Cần hỗ trợ khẩn cấp? Liên hệ{' '}
              <Link href="mailto:hotro@qsystem.vn">Quản trị hệ thống</Link>
            </Text>
          </VStack>
        </Card>
      </AuthShell>

      <Dialog
        isOpen={confirmOpen}
        onOpenChange={(isOpen) => {
          if (!isOpen) setConfirmOpen(false);
        }}
        purpose="info"
        width={440}
        padding={4}
      >
        <Layout
          header={
            <DialogHeader
              title="Xác nhận gửi mã OTP"
              onOpenChange={(isOpen) => {
                if (!isOpen) setConfirmOpen(false);
              }}
            />
          }
          content={
            <LayoutContent padding={4}>
              <div {...stylex.props(authStyles.confirmBody)}>
                <Text as="p" type="supporting" color="secondary">
                  Hệ thống sẽ gửi mã OTP gồm 6 chữ số tới hộp thư bên dưới để xác minh tài khoản trước khi đổi mật khẩu:
                </Text>

                <div {...stylex.props(authStyles.confirmEmailBox)}>
                  <Text as="p" weight="semibold">
                    {targetEmail}
                  </Text>
                </div>

                <div {...stylex.props(authStyles.confirmActions)}>
                  <Button
                    type="button"
                    variant="secondary"
                    label="Hủy"
                    onClick={() => setConfirmOpen(false)}
                  />
                  <Button
                    type="button"
                    variant="primary"
                    icon={<Send size={16} strokeWidth={1.5} aria-hidden="true" />}
                    label="Xác nhận gửi mã OTP"
                    onClick={handleConfirmSendOtp}
                  />
                </div>
              </div>
            </LayoutContent>
          }
        />
      </Dialog>
    </>
  );
}
