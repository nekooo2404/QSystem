import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ResetPasswordView } from '../../components/auth/ResetPasswordView';

export const metadata: Metadata = {
  title: 'Đặt lại mật khẩu',
};

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetPasswordView />
    </Suspense>
  );
}
