'use client';

import * as React from 'react';
import NextLink from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Link } from '@astryxdesign/core/Link';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { ChangePasswordSchema } from '@qsystem/contracts';
import { PasswordInput } from '../ui/PasswordInput';
import { AuthShell } from './AuthShell';
import { authStyles } from './auth.styles';
import {
  clearVerifiedResetSession,
  readVerifiedResetSession,
} from './password-reset-flow';
import { loginStyles } from '../../app/login/login.styles';

const NEW_PASSWORD_ERROR_MESSAGE = 'Mật khẩu mới cần từ 8 đến 128 ký tự.';
const CONFIRM_REQUIRED_ERROR_MESSAGE = 'Vui lòng xác nhận lại mật khẩu mới.';
const CONFIRM_MISMATCH_ERROR_MESSAGE = 'Mật khẩu xác nhận chưa khớp với mật khẩu mới.';

function validateNewPassword(value: string): boolean {
  return ChangePasswordSchema.shape.newPassword.safeParse(value).success;
}

function getConfirmPasswordError(confirmValue: string, passwordValue: string): string | null {
  if (!confirmValue) return CONFIRM_REQUIRED_ERROR_MESSAGE;
  if (confirmValue !== passwordValue) return CONFIRM_MISMATCH_ERROR_MESSAGE;
  return null;
}

/**
 * Dedicated `/reset-password` workflow built on `AuthShell` and Astryx primitives.
 * Requires prior OTP verification on `/forget-password` before updating the password.
 */
export function ResetPasswordView() {
  const searchParams = useSearchParams();
  const queryEmail = searchParams.get('email')?.trim() ?? '';
  const hasVerifiedQuery = searchParams.get('verified') === '1';
  const fromParam = searchParams.get('from');
  const fromSetting = fromParam === 'setting';
  const fromAccount = fromParam === 'account';
  const backHref = fromSetting ? '/setting?muc=bao-mat' : fromAccount ? '/account' : '/login';
  const backLabel = fromSetting ? 'Quay lại cài đặt' : fromAccount ? 'Quay lại tài khoản' : 'Quay lại đăng nhập';
  const forgetHref = fromSetting
    ? '/forget-password?from=setting'
    : fromAccount
      ? '/forget-password?from=account'
      : '/forget-password';

  const [verifiedEmail, setVerifiedEmail] = React.useState<string | null>(null);
  const [verificationChecked, setVerificationChecked] = React.useState(false);

  const [newPassword, setNewPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [hasInteractedNew, setHasInteractedNew] = React.useState(false);
  const [hasInteractedConfirm, setHasInteractedConfirm] = React.useState(false);
  const [newPasswordError, setNewPasswordError] = React.useState<string | null>(null);
  const [confirmPasswordError, setConfirmPasswordError] = React.useState<string | null>(null);
  const [submitted, setSubmitted] = React.useState(false);

  const newPasswordRef = React.useRef<HTMLInputElement | null>(null);
  const confirmPasswordRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    const session = readVerifiedResetSession();
    if (session && (!queryEmail || session.email.toLowerCase() === queryEmail.toLowerCase())) {
      setVerifiedEmail(session.email);
    } else if (hasVerifiedQuery && queryEmail) {
      setVerifiedEmail(queryEmail);
    } else {
      setVerifiedEmail(null);
    }
    setVerificationChecked(true);
  }, [queryEmail, hasVerifiedQuery]);

  function handleNewPasswordBlur() {
    if (!hasInteractedNew) return;
    if (!validateNewPassword(newPassword)) {
      setNewPasswordError(NEW_PASSWORD_ERROR_MESSAGE);
    }
  }

  function handleConfirmPasswordBlur() {
    if (!hasInteractedConfirm) return;
    const error = getConfirmPasswordError(confirmPassword, newPassword);
    if (error) {
      setConfirmPasswordError(error);
    }
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validPassword = validateNewPassword(newPassword);
    const confirmError = getConfirmPasswordError(confirmPassword, newPassword);

    if (!validPassword || confirmError) {
      setHasInteractedNew(true);
      setHasInteractedConfirm(true);
      setNewPasswordError(validPassword ? null : NEW_PASSWORD_ERROR_MESSAGE);
      setConfirmPasswordError(confirmError);
      if (!validPassword) {
        newPasswordRef.current?.focus();
      } else {
        confirmPasswordRef.current?.focus();
      }
      return;
    }

    setNewPasswordError(null);
    setConfirmPasswordError(null);
    clearVerifiedResetSession();
    setSubmitted(true);
  }

  const isOtpVerified = Boolean(verifiedEmail);

  const supportingText = submitted
    ? 'Mật khẩu mới của bạn đã được cập nhật.'
    : !verificationChecked
      ? 'Đang kiểm tra trạng thái xác thực OTP...'
      : isOtpVerified
        ? `Xác thực OTP thành công cho ${verifiedEmail}. Tạo mật khẩu mới bên dưới.`
        : 'Bạn cần nhập Gmail và xác thực mã OTP trước khi đặt lại mật khẩu.';

  const successDescription = verifiedEmail
    ? `Mật khẩu cho tài khoản ${verifiedEmail} đã được đặt lại. Hãy sử dụng mật khẩu mới ở lần đăng nhập tiếp theo.`
    : 'Mật khẩu mới đã được áp dụng. Hãy sử dụng mật khẩu mới ở lần đăng nhập tiếp theo.';

  return (
    <AuthShell>
      <Card
        padding={6}
        elevation="low"
        xstyle={loginStyles.card}
        aria-labelledby="reset-password-title"
      >
        <VStack gap={5} width="100%">
          <NextLink href={backHref} {...stylex.props(authStyles.backLink)}>
            <ArrowLeft size={16} strokeWidth={1.5} aria-hidden="true" />
            <span>{backLabel}</span>
          </NextLink>

          <VStack gap={3}>
            <span aria-hidden="true" {...stylex.props(loginStyles.authIconBadge)}>
              <KeyRound size={18} strokeWidth={1.7} aria-hidden="true" />
            </span>
            <VStack gap={1}>
              <Heading id="reset-password-title" level={1}>
                Đặt lại mật khẩu
              </Heading>
              <Text as="p" type="supporting" color="secondary">
                {supportingText}
              </Text>
            </VStack>
          </VStack>

          <ol aria-label="Tiến trình khôi phục mật khẩu" {...stylex.props(authStyles.stepper)}>
            <li
              {...stylex.props(
                authStyles.stepPill,
                isOtpVerified && authStyles.stepPillDone,
              )}
            >
              1. Email
            </li>
            <li
              {...stylex.props(
                authStyles.stepPill,
                isOtpVerified && authStyles.stepPillDone,
              )}
            >
              2. Xác minh
            </li>
            <li
              aria-current="step"
              {...stylex.props(authStyles.stepPill, authStyles.stepPillActive)}
            >
              3. Mật khẩu
            </li>
          </ol>

          {!verificationChecked ? null : submitted ? (
            <VStack gap={4} width="100%">
              <Banner
                status="success"
                role="status"
                title="Đặt lại mật khẩu thành công"
                description={successDescription}
              />

              <div {...stylex.props(authStyles.tipsCard)}>
                <Text size="sm" weight="semibold">
                  Khuyến nghị bảo mật
                </Text>
                <ul {...stylex.props(authStyles.tipsList)}>
                  <li>Dùng mật khẩu riêng cho QSystem, không trùng với tài khoản cá nhân khác.</li>
                  <li>Đăng xuất khỏi các thiết bị dùng chung sau khi hoàn tất phiên làm việc.</li>
                  <li>
                    Cần hỗ trợ thêm? Liên hệ{' '}
                    <Link href="mailto:hotro@qsystem.vn">hotro@qsystem.vn</Link>.
                  </li>
                </ul>
              </div>

              <div {...stylex.props(authStyles.sentActions)}>
                <Button
                  as={NextLink}
                  href={backHref}
                  variant="primary"
                  size="lg"
                  width="100%"
                  icon={<ArrowLeft size={18} strokeWidth={1.5} aria-hidden="true" />}
                  label={backLabel}
                />
              </div>
            </VStack>
          ) : !isOtpVerified ? (
            <VStack gap={4} width="100%">
              <Banner
                status="warning"
                role="status"
                title="Chưa xác thực mã OTP"
                description="Vui lòng nhập địa chỉ Gmail / email công việc và xác nhận mã OTP được gửi về hộp thư trước khi đổi mật khẩu."
              />

              <Button
                as={NextLink}
                href={forgetHref}
                variant="primary"
                size="lg"
                width="100%"
                icon={<KeyRound size={18} strokeWidth={1.5} aria-hidden="true" />}
                label="Nhập email & nhận mã OTP"
              />
            </VStack>
          ) : (
            <form
              method="POST"
              onSubmit={handleSubmit}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
                  event.preventDefault();
                }
              }}
              noValidate
              aria-labelledby="reset-password-title"
              {...stylex.props(loginStyles.form)}
            >
              <PasswordInput
                ref={newPasswordRef}
                id="reset-new-password"
                htmlName="new-password"
                label="Mật khẩu mới"
                description="Tối thiểu 8 ký tự (tối đa 128 ký tự)"
                isRequired
                autoComplete="new-password"
                enterKeyHint="next"
                hasAutoFocus
                placeholder="Nhập mật khẩu mới"
                startIcon={<Lock size={18} strokeWidth={1.5} aria-hidden="true" />}
                iconSize={18}
                revealLabel="Hiện mật khẩu mới"
                hideLabel="Ẩn mật khẩu mới"
                value={newPassword}
                onBlur={handleNewPasswordBlur}
                onChange={(nextValue) => {
                  setNewPassword(nextValue);
                  if (!hasInteractedNew) setHasInteractedNew(true);
                  if (newPasswordError && validateNewPassword(nextValue)) {
                    setNewPasswordError(null);
                  }
                  if (confirmPasswordError && confirmPassword === nextValue && nextValue.length > 0) {
                    setConfirmPasswordError(null);
                  }
                }}
                status={newPasswordError ? { type: 'error', message: newPasswordError } : undefined}
              />

              <PasswordInput
                ref={confirmPasswordRef}
                id="reset-confirm-password"
                htmlName="confirm-password"
                label="Xác nhận mật khẩu mới"
                description="Nhập lại đúng mật khẩu mới vừa tạo"
                isRequired
                autoComplete="new-password"
                enterKeyHint="done"
                placeholder="Nhập lại mật khẩu mới"
                startIcon={<Lock size={18} strokeWidth={1.5} aria-hidden="true" />}
                iconSize={18}
                revealLabel="Hiện mật khẩu xác nhận"
                hideLabel="Ẩn mật khẩu xác nhận"
                value={confirmPassword}
                onBlur={handleConfirmPasswordBlur}
                onChange={(nextValue) => {
                  setConfirmPassword(nextValue);
                  if (!hasInteractedConfirm) setHasInteractedConfirm(true);
                  if (confirmPasswordError && !getConfirmPasswordError(nextValue, newPassword)) {
                    setConfirmPasswordError(null);
                  }
                }}
                status={
                  confirmPasswordError
                    ? { type: 'error', message: confirmPasswordError }
                    : undefined
                }
              />

              <Button
                type="submit"
                variant="primary"
                size="lg"
                width="100%"
                icon={<ShieldCheck size={18} strokeWidth={1.5} aria-hidden="true" />}
                label="Cập nhật mật khẩu"
              />
            </form>
          )}

          <Text as="p" type="supporting" color="secondary" justify="center">
            {isOtpVerified ? (
              <>
                Cần gửi lại mã xác thực?{' '}
                <Link as={NextLink} href={forgetHref}>
                  Quay lại nhập OTP
                </Link>
              </>
            ) : (
              <>
                Cần hỗ trợ khẩn cấp? Liên hệ{' '}
                <Link href="mailto:hotro@qsystem.vn">Quản trị hệ thống</Link>
              </>
            )}
          </Text>
        </VStack>
      </Card>
    </AuthShell>
  );
}
